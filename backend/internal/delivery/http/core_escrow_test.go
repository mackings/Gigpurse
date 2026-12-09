package http_test

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"strings"
	"sync"
	"testing"
	"time"

	"gigpurse/internal/domain"
	"gigpurse/internal/paypetal"
)

const coreCode = testEscrowCode

var errTimeout = errors.New("paypetal: request failed: timeout")

// newCoreFixture is a client and a talent with a contract between them.
func newCoreFixture(t *testing.T) *escrowFixture {
	t.Helper()
	return newEscrowFixture(t)
}

func (f *escrowFixture) body(id string, extra ...any) map[string]any {
	b := map[string]any{"contract_id": f.contractID, "milestone_id": id}
	for i := 0; i+1 < len(extra); i += 2 {
		b[extra[i].(string)] = extra[i+1]
	}
	return b
}

func (f *escrowFixture) sendCode(id string) {
	f.post("/milestones/release/code", f.clientTok, f.body(id), http.StatusOK, nil)
}

func (f *escrowFixture) wallet(tok string) (w domain.WalletSummary) {
	f.get("/wallet", tok, http.StatusOK, &w)
	return
}

func (f *escrowFixture) customerOf(userID string) string {
	u, _ := f.app.userRepo.GetByID(context.Background(), userID)
	return u.PayPetalCustomerID
}

// retryGapFor mirrors the engine's schedule: 1m, 5m, 15m, 30m, 1h, then 3h.
func retryGapFor(failures int) time.Duration {
	gaps := []time.Duration{time.Minute, 5 * time.Minute, 15 * time.Minute, 30 * time.Minute, time.Hour, 3 * time.Hour}
	if failures > len(gaps) {
		failures = len(gaps)
	}
	return gaps[failures-1]
}

func (f *escrowFixture) webhook(reference string) {
	f.post("/webhooks/paypetal", "", map[string]any{"event": "trustcore.x", "reference": reference}, http.StatusOK, nil)
}

func (f *escrowFixture) finalize(reference string, want int) {
	f.post("/milestones/fund/finalize", f.clientTok, map[string]any{"reference": reference}, want, nil)
}

func (f *escrowFixture) coreFunded(amount float64) (id, reference string) {
	f.t.Helper()
	id = f.acceptedMilestone(amount)
	reference = f.startFunding(id)
	f.app.paypetal.PayCore(reference)
	f.webhook(reference)
	if m := f.milestone(id); m.Status != "funded" || m.EscrowProvider != "trustcore" {
		f.t.Fatalf("expected a funded trustcore milestone, got %q/%q", m.Status, m.EscrowProvider)
	}
	return id, reference
}

func (f *escrowFixture) releaseCore(id string) {
	f.t.Helper()
	f.sendCode(id)
	f.post("/milestones/release", f.clientTok, f.body(id, "code", coreCode), http.StatusOK, nil)
}

func (f *escrowFixture) reconcile() { f.app.milestones.ReconcileCore(context.Background()) }

func (f *escrowFixture) agreement(reference string) *domain.EscrowAgreement {
	f.t.Helper()
	a, err := f.app.escrowRepo.GetByReference(context.Background(), reference)
	if err != nil {
		f.t.Fatal(err)
	}
	return a
}

// due brings an agreement's next try forward to now.
func (f *escrowFixture) due(reference string) {
	f.t.Helper()
	a := f.agreement(reference)
	if a.MoveRetryAt == nil {
		f.t.Fatalf("%s has no retry scheduled: %+v", reference, a)
	}
	past := time.Now().Add(-time.Second)
	a.MoveRetryAt = &past
	if ok, err := f.app.escrowRepo.UpdateIfUnchanged(context.Background(), a); err != nil || !ok {
		f.t.Fatal("couldn't bring the retry forward", err)
	}
}

func (f *escrowFixture) entries(token, kind, reference string) (n int, total float64) {
	var txs []domain.Transaction
	f.get("/wallet/transactions", token, http.StatusOK, &txs)
	for _, tx := range txs {
		if tx.Type == kind && tx.Reference == reference {
			n, total = n+1, total+tx.Amount
		}
	}
	return
}

func (f *escrowFixture) status(id, want string) {
	f.t.Helper()
	if got := f.milestone(id).Status; got != want {
		f.t.Fatalf("expected milestone %q, got %q", want, got)
	}
}

func (f *escrowFixture) attention() (out []domain.EscrowAttention) {
	f.get("/admin/escrow/attention", f.admTok, http.StatusOK, &out)
	return
}

// Every step in PayPetal's TrustCore guide, in order.
func TestCore_EveryStep(t *testing.T) {
	f := newCoreFixture(t)
	pp := f.app.paypetal
	id := f.acceptedMilestone(500)
	ref := f.startFunding(id)

	// Steps 1-2: both are customers, each with their bank account linked.
	client, talent := f.customerOf(f.clientID), f.customerOf(f.musicianID)
	if client == "" || talent == "" || client == talent {
		t.Fatalf("expected two separate customers, got %q and %q", client, talent)
	}
	for _, c := range []string{client, talent} {
		if got := pp.LinkedAccount(c); got != "000/0123456789" {
			t.Fatalf("expected %s's account linked before payment, got %q", c, got)
		}
	}
	// Step 3: the talent's share is escrowed and GigPurse's fee is on top.
	in := pp.LastCore
	if in.ReferenceID != ref || in.PayerID != client || in.PayeeID != talent || in.Amount != "450.00" || in.MerchantCharge != "75.00" ||
		in.Metadata["milestoneId"] != id || !strings.HasSuffix(in.RedirectURL, "/contracts/pending/"+ref) {
		t.Fatalf("unexpected agreement request: %+v", in)
	}
	if !strings.HasPrefix(ref, "tc") || strings.ContainsAny(ref, ":_-") {
		t.Fatalf("reference should be letters and digits only, got %q", ref)
	}

	// Step 4: no agreement until it's paid, and nothing counts before then.
	f.webhook(ref)
	f.finalize(ref, http.StatusBadRequest)
	f.status(id, "accepted")
	pp.PayCore(ref)
	for range 3 {
		f.webhook(ref)
		f.finalize(ref, http.StatusOK)
	}
	f.status(id, "funded")
	if n, total := f.entries(f.clientTok, "escrow_hold", ref); n != 1 || total != 525 {
		t.Fatalf("expected one ₦525 payment, got %d totalling %v", n, total)
	}

	// Step 5: only the client, only with their code.
	f.post("/milestones/release", f.clientTok, f.body(id), http.StatusConflict, nil)
	f.post("/milestones/release", f.clientTok, f.body(id, "code", coreCode), http.StatusBadRequest, nil) // none sent yet
	f.post("/milestones/release/code", f.musicianTok, f.body(id), http.StatusBadRequest, nil)
	f.sendCode(id)
	f.post("/milestones/release", f.musicianTok, f.body(id, "code", coreCode), http.StatusBadRequest, nil)
	f.post("/milestones/release", f.clientTok, f.body(id, "code", "000000"), http.StatusBadRequest, nil)
	f.post("/wallet/escrow/refund", f.clientTok, map[string]any{"reference_id": ref, "code": coreCode}, http.StatusBadRequest, nil) // a release code can't refund
	if pp.Completes+pp.Refunds != 0 {
		t.Fatal("nothing may move without the right code")
	}
	f.post("/milestones/release", f.clientTok, f.body(id, "code", coreCode), http.StatusOK, nil)
	f.post("/milestones/release", f.clientTok, f.body(id, "code", coreCode), http.StatusBadRequest, nil)
	if left, _ := f.app.codes.Get(context.Background(), ref+":release"); left != nil {
		t.Fatal("a used code must be gone, not just blocked by the milestone's status")
	}

	// Step 6: on its way isn't paid.
	for _, payout := range []string{"PENDING", "PROCESSING"} {
		pp.SettleTransfer(ref, payout)
		f.webhook(ref)
		f.reconcile()
		f.status(id, "releasing")
	}
	if w := f.wallet(f.musicianTok); w.TotalEarned != 0 || pp.Completes != 1 {
		t.Fatalf("not earned until it arrives, and sent once: earned %v, sent %d times", w.TotalEarned, pp.Completes)
	}
	if f.notified(f.musicianTok, "Payout started") != 1 || f.notified(f.musicianTok, "Payout completed") != 0 {
		t.Fatal("the talent should be told once that the payout has started, and not yet that it's arrived")
	}
	f.post("/contracts/complete", f.clientTok, map[string]any{"contract_id": f.contractID}, http.StatusConflict, nil)
	var holdings []domain.EscrowHolding
	f.get("/wallet/escrow", f.clientTok, http.StatusOK, &holdings)
	if len(holdings) != 1 || holdings[0].Moving != "release" {
		t.Fatalf("expected the money shown as on its way, got %+v", holdings)
	}

	pp.SettleTransfer(ref, "COMPLETED")
	for range 3 {
		f.webhook(ref)
		f.reconcile()
	}
	f.status(id, "released")
	if f.notified(f.musicianTok, "Payout started") != 1 || f.notified(f.musicianTok, "Payout completed") != 1 {
		t.Fatal("the talent should be told once when the payout arrives")
	}
	if n, total := f.entries(f.musicianTok, "payment_received", ref); n != 1 || total != 450 {
		t.Fatalf("expected ₦450 received once, got %d totalling %v", n, total)
	}
	if a := f.agreement(ref); !a.Settled || a.PayoutStatus != "COMPLETED" || pp.Completes != 1 || pp.Refunds != 0 {
		t.Fatalf("expected it settled after one transfer, got %+v", a)
	}
	if w := f.wallet(f.clientTok); w.TotalSpent != 525 {
		t.Fatalf("expected the client to have spent 525, got %v", w.TotalSpent)
	}
	f.post("/contracts/complete", f.clientTok, map[string]any{"contract_id": f.contractID}, http.StatusOK, nil)
	holdings = nil
	f.get("/wallet/escrow", f.clientTok, http.StatusOK, &holdings)
	if len(holdings) != 0 {
		t.Fatalf("money that's arrived isn't in escrow any more, got %+v", holdings)
	}
}

func TestCore_UnsuccessfulPayments(t *testing.T) {
	f := newCoreFixture(t)
	pp := f.app.paypetal
	id := f.acceptedMilestone(500)
	ref := f.startFunding(id)
	for _, status := range []string{"FAIL", "CANCEL", "REFUND"} {
		pp.SetTransaction(ref, status)
		f.webhook(ref)
		f.finalize(ref, http.StatusPaymentRequired)
		f.status(id, "accepted")
	}

	// Paid, but the agreement isn't there yet: wait, and tell the admins.
	pp.SetTransaction(ref, "SUCCESS")
	f.finalize(ref, http.StatusBadRequest)
	f.status(id, "accepted")
	if got := f.attention(); len(got) != 1 || got[0].ReferenceID != ref {
		t.Fatalf("expected it flagged for admins, got %+v", got)
	}
	f.get("/admin/escrow/attention", f.clientTok, http.StatusForbidden, nil)
	pp.PayCore(ref)
	f.finalize(ref, http.StatusOK)
	f.status(id, "funded")
	if got := f.attention(); len(got) != 0 {
		t.Fatalf("expected the flag cleared, got %+v", got)
	}
}

func TestCore_CheckoutIsOnlyCreatedOnce(t *testing.T) {
	f := newCoreFixture(t)
	pp := f.app.paypetal
	id := f.acceptedMilestone(500)

	// The answer is lost: the same reference is sent again.
	pp.CreateErr = errTimeout
	ref := f.startFunding(id)
	if pp.Creates != 2 {
		t.Fatalf("expected the same request sent again after a timeout, got %d", pp.Creates)
	}
	if again := f.startFunding(id); again != ref {
		t.Fatalf("reopening must use the same checkout, got %q and %q", ref, again)
	}
	var mine []*domain.EscrowAgreement
	mine, _ = f.app.escrowRepo.ListByInitiator(context.Background(), f.clientID)
	if len(mine) != 1 {
		t.Fatalf("expected one record, got %d", len(mine))
	}

	// Paid in another tab: asking to pay again confirms it instead.
	pp.PayCore(ref)
	f.post("/milestones/fund", f.clientTok, f.body(id), http.StatusBadRequest, nil)
	f.status(id, "funded")
}

func TestCore_FailedTransfersRetryUntilPaid(t *testing.T) {
	for _, refund := range []bool{false, true} {
		f := newCoreFixture(t)
		pp := f.app.paypetal
		id, ref := f.coreFunded(500)
		settle, count, moving, final := pp.SettleTransfer, &pp.Completes, "releasing", "released"
		if refund {
			settle, count, moving, final = pp.SettleRefund, &pp.Refunds, "refunding", "refunded"
			f.post("/wallet/escrow/code", f.clientTok, map[string]any{"reference_id": ref}, http.StatusOK, nil)
			f.post("/milestones/release", f.clientTok, f.body(id, "code", coreCode), http.StatusBadRequest, nil) // a refund code can't release
			f.post("/wallet/escrow/refund", f.clientTok, map[string]any{"reference_id": ref, "code": coreCode}, http.StatusOK, nil)
		} else {
			f.releaseCore(id)
		}
		for i := 1; i <= 8; i++ {
			settle(ref, "FAILED")
			f.webhook(ref)
			f.reconcile()
			a := f.agreement(ref)
			if *count != i || a.MoveRetryAt == nil || a.MoveError == "" {
				t.Fatalf("failure %d: expected a retry scheduled, not sent at once: sent %d, %+v", i, *count, a)
			}
			if gap := time.Until(*a.MoveRetryAt); gap > retryGapFor(i) || gap < retryGapFor(i)-time.Minute {
				t.Fatalf("failure %d: retry in %v, want about %v", i, gap, retryGapFor(i))
			}
			f.status(id, moving)
			f.due(ref)
			f.reconcile()
			if *count != i+1 {
				t.Fatalf("failure %d: expected it sent again, got %d", i, *count)
			}
		}
		settle(ref, "COMPLETED")
		f.reconcile()
		f.reconcile()
		f.status(id, final)
		if len(f.attention()) != 0 {
			t.Fatal("nothing should need attention once it's paid")
		}
		n, total := f.entries(f.musicianTok, "payment_received", ref)
		rn, rtotal := f.entries(f.clientTok, "refund", ref)
		if refund && (n != 0 || rn != 1 || rtotal != 525) {
			t.Fatalf("expected one ₦525 refund, got %d/%v (and %d received)", rn, rtotal, n)
		}
		if !refund && (n != 1 || total != 450 || rn != 0) {
			t.Fatalf("expected ₦450 received once, got %d/%v (and %d refunds)", n, total, rn)
		}
	}
}

// After an unclear answer PayPetal is asked what happened before anything is
// sent again.
func TestCore_UnclearAnswersAreCheckedFirst(t *testing.T) {
	for _, cause := range []error{errTimeout, &paypetal.APIError{HTTPStatus: 500, Message: "Internal error"}} {
		for _, started := range []bool{true, false} {
			f := newCoreFixture(t)
			pp := f.app.paypetal
			id, ref := f.coreFunded(500)
			pp.FailNextMove(cause, started)
			f.releaseCore(id)
			f.status(id, "releasing")
			f.reconcile()
			f.due(ref)
			f.reconcile()
			if pp.Completes != 1 {
				t.Fatalf("started=%v: expected exactly one transfer, got %d", started, pp.Completes)
			}
			pp.SettleTransfer(ref, "COMPLETED")
			f.reconcile()
			f.status(id, "released")
		}
	}
}

func TestCore_WaitsAsLongAsPayPetalAsks(t *testing.T) {
	f := newCoreFixture(t)
	id, ref := f.coreFunded(500)
	f.app.paypetal.FailNextMove(&paypetal.APIError{HTTPStatus: 429, Code: "rate_limited", RetryAfter: 10 * time.Minute}, false)
	f.releaseCore(id)
	if a := f.agreement(ref); a.MoveRetryAt == nil || time.Until(*a.MoveRetryAt) < 9*time.Minute {
		t.Fatalf("expected to wait the 10 minutes PayPetal asked for, got %v", a.MoveRetryAt)
	}
}

func TestCore_BankAccounts(t *testing.T) {
	f := newCoreFixture(t)
	pp := f.app.paypetal

	// The bank gives a different name from the one that was confirmed.
	id := f.acceptedMilestone(500)
	pp.AccountHolder = "Somebody Else"
	f.post("/milestones/fund", f.clientTok, f.body(id), http.StatusConflict, nil)
	pp.AccountHolder = "TEST  account holder" // same name, different spacing and case
	ref := f.startFunding(id)
	pp.PayCore(ref)
	f.webhook(ref)

	// It stops working after payment: wait, ask the talent once, and send as
	// soon as they fix it.
	pp.RejectAccount = "0123456789"
	f.releaseCore(id)
	f.reconcile()
	f.reconcile()
	f.status(id, "releasing")
	if a := f.agreement(ref); pp.Completes != 0 || a.MoveWaiting != "account" {
		t.Fatalf("expected it waiting on the talent's account, got %d sent, %+v", pp.Completes, a)
	}
	var notes []domain.Notification
	f.get("/notifications", f.musicianTok, http.StatusOK, &notes)
	asked := 0
	for _, n := range notes {
		if n.Title == "Update your bank account" {
			asked++
		}
	}
	if asked != 1 {
		t.Fatalf("expected the talent asked once, got %d", asked)
	}
	f.post("/payout-account", f.musicianTok, map[string]any{"bank_code": "000", "bank_name": "Fake Test Bank", "account_number": "0222222222"}, http.StatusOK, nil)
	f.reconcile()
	if pp.Completes != 1 || pp.LinkedAccount(f.customerOf(f.musicianID)) != "000/0222222222" {
		t.Fatalf("expected it sent to the new account straight away, got %d sent", pp.Completes)
	}
}

func TestCore_NeverMovesAnAgreementThatDoesNotMatch(t *testing.T) {
	for name, change := range map[string]func(*paypetal.TrustCore){
		"amount": func(t *paypetal.TrustCore) { t.Amount = 45 },
		"fee":    func(t *paypetal.TrustCore) { t.MerchantCharge = 0 },
		"talent": func(t *paypetal.TrustCore) { t.CustomerID = "cust_other" },
		"client": func(t *paypetal.TrustCore) { t.PayerID = "cust_other" },
	} {
		t.Run(name, func(t *testing.T) {
			f := newCoreFixture(t)
			pp := f.app.paypetal

			// When it's paid...
			id := f.acceptedMilestone(500)
			ref := f.startFunding(id)
			pp.PayCore(ref)
			var right paypetal.TrustCore
			pp.ChangeCore(ref, func(tc *paypetal.TrustCore) { right = *tc; change(tc) })
			f.webhook(ref)
			f.finalize(ref, http.StatusConflict)
			f.status(id, "accepted")
			if got := f.attention(); len(got) != 1 || !got[0].Held {
				t.Fatalf("expected it held for an admin, got %+v", got)
			}
			pp.ChangeCore(ref, func(tc *paypetal.TrustCore) { *tc = right })
			f.finalize(ref, http.StatusOK) // clears by itself once it matches
			f.status(id, "funded")

			// ...and when it's released.
			pp.ChangeCore(ref, change)
			f.releaseCore(id)
			f.reconcile()
			f.reconcile()
			if got := f.attention(); pp.Completes != 0 || len(got) != 1 || !got[0].Held {
				t.Fatalf("expected it held and not sent, got %d sent, %+v", pp.Completes, got)
			}
			pp.ChangeCore(ref, func(tc *paypetal.TrustCore) { *tc = right })
			f.reconcile()
			if pp.Completes != 1 {
				t.Fatalf("expected it sent once it matched, got %d", pp.Completes)
			}
		})
	}
}

// A release, a refund and a dispute at the same moment: only one can win.
func TestCore_OnlyOneOutcomeCanWin(t *testing.T) {
	for range 3 {
		f := newCoreFixture(t)
		pp := f.app.paypetal
		id, ref := f.coreFunded(500)
		f.sendCode(id)
		f.post("/wallet/escrow/code", f.clientTok, map[string]any{"reference_id": ref}, http.StatusOK, nil)
		ctx := context.Background()
		var wg sync.WaitGroup
		run := func(fn func()) { wg.Add(1); go func() { defer wg.Done(); fn() }() }
		for range 4 {
			run(func() { _, _ = f.app.milestones.Release(ctx, f.contractID, id, f.clientID, coreCode) })
			run(func() { _ = f.app.milestones.RequestRefund(ctx, f.clientID, ref, coreCode) })
			run(func() { _ = f.app.milestones.MarkDisputed(ctx, id, "dispute") })
			run(func() { f.app.milestones.ReconcileCore(ctx) })
			run(func() { _ = f.app.milestones.RequestRelease(ctx, f.contractID, id, f.musicianID) })
		}
		wg.Wait()
		f.reconcile()
		m, a := f.milestone(id), f.agreement(ref)
		want := map[string][3]any{
			"releasing": {"release", 1, 0}, "refunding": {"refund", 0, 1}, "disputed": {"", 0, 0},
		}[m.Status]
		if want != [3]any{a.Intent, pp.Completes, pp.Refunds} {
			t.Fatalf("milestone %q with intent %q, %d releases and %d refunds", m.Status, a.Intent, pp.Completes, pp.Refunds)
		}
	}
}

func TestCore_Disputes(t *testing.T) {
	for _, tc := range []struct {
		name          string
		award         float64
		moving, final string
		settlement    float64
	}{
		{"talent wins", 450, "releasing", "released", 0},
		{"client wins", 0, "refunding", "refunded", 0},
		{"split", 200, "refunding", "refunded", 200},
	} {
		t.Run(tc.name, func(t *testing.T) {
			f := newCoreFixture(t)
			pp := f.app.paypetal
			id, ref := f.coreFunded(500)
			f.sendCode(id)
			var d domain.Dispute
			f.post("/disputes", f.musicianTok, map[string]any{"contract_id": f.contractID, "reason": "Unpaid"}, http.StatusCreated, &d)
			// Locked, even with a code sent before the dispute.
			f.post("/milestones/release", f.clientTok, f.body(id, "code", coreCode), http.StatusBadRequest, nil)
			f.post("/wallet/escrow/code", f.clientTok, map[string]any{"reference_id": ref}, http.StatusBadRequest, nil)
			f.post("/disputes/join", f.admTok, map[string]any{"dispute_id": d.ID}, http.StatusOK, nil)
			resolve := map[string]any{"dispute_id": d.ID, "resolution": "x", "talent_amount": tc.award}
			f.post("/admin/disputes/resolve", f.admTok, resolve, http.StatusOK, nil)
			f.post("/admin/disputes/resolve", f.admTok, resolve, http.StatusBadRequest, nil)

			// The ruling moves the money: the client can't hold it up.
			f.status(id, tc.moving)
			if tc.moving == "releasing" {
				pp.SettleTransfer(ref, "COMPLETED")
			} else {
				pp.SettleRefund(ref, "COMPLETED")
			}
			f.webhook(ref)
			f.status(id, tc.final)
			if pp.Completes+pp.Refunds != 1 {
				t.Fatalf("expected one movement, got %d releases and %d refunds", pp.Completes, pp.Refunds)
			}

			var settlement *domain.Milestone
			all, _ := f.app.milestoneRepo.ListByContract(context.Background(), f.contractID)
			for _, m := range all {
				if m.Title == "Dispute settlement" {
					settlement = m
				}
			}
			newJob := map[string]any{"title": "t", "description": "d", "instrument": "Guitar", "genre": "x", "location": "L", "budget": 100,
				"experience_level": "intermediate", "duration": "less_than_1_week", "project_type": "one_time"}
			if tc.settlement == 0 {
				if settlement != nil {
					t.Fatalf("unexpected settlement: %+v", settlement)
				}
				return
			}
			if settlement == nil || settlement.Amount != tc.settlement || settlement.Status != "accepted" {
				t.Fatalf("expected the client to owe %v, got %+v", tc.settlement, settlement)
			}
			// They can't get out of it, or start anything new until it's paid.
			f.post("/milestones/cancel", f.clientTok, f.body(settlement.ID), http.StatusBadRequest, nil)
			f.post("/contracts/end", f.clientTok, map[string]any{"contract_id": f.contractID}, http.StatusOK, nil)
			f.status(settlement.ID, "accepted")
			f.post("/jobs", f.clientTok, newJob, http.StatusConflict, nil)

			// Paying it sends it straight to the talent, with no fee.
			sref := f.startFunding(settlement.ID)
			if pp.LastCore.Amount != "200.00" || pp.LastCore.MerchantCharge != "" {
				t.Fatalf("a settlement has no fee, got %+v", pp.LastCore)
			}
			pp.PayCore(sref)
			f.webhook(sref)
			f.status(settlement.ID, "releasing")
			pp.SettleTransfer(sref, "COMPLETED")
			f.webhook(sref)
			f.status(settlement.ID, "released")
			if w := f.wallet(f.musicianTok); w.TotalEarned != 200 {
				t.Fatalf("expected the talent's 200, got %v", w.TotalEarned)
			}
			f.post("/jobs", f.clientTok, newJob, http.StatusCreated, nil)
		})
	}
}

// Several payments: whole ones go to the talent first, so as little as
// possible has to be paid again.
func TestCore_DisputeOverSeveralPayments(t *testing.T) {
	f := newCoreFixture(t)
	pp := f.app.paypetal
	f.coreFunded(500) // 450 each to the talent
	f.coreFunded(500)
	var d domain.Dispute
	f.post("/disputes", f.clientTok, map[string]any{"contract_id": f.contractID, "reason": "x"}, http.StatusCreated, &d)
	f.post("/disputes/join", f.admTok, map[string]any{"dispute_id": d.ID}, http.StatusOK, nil)
	f.post("/admin/disputes/resolve", f.admTok, map[string]any{"dispute_id": d.ID, "resolution": "x", "talent_amount": 550}, http.StatusOK, nil)
	var owed float64
	all, _ := f.app.milestoneRepo.ListByContract(context.Background(), f.contractID)
	for _, m := range all {
		if m.Title == "Dispute settlement" {
			owed += m.Amount
		}
	}
	if pp.Completes != 1 || pp.Refunds != 1 || owed != 100 {
		t.Fatalf("expected one released, one refunded and 100 owed, got %d, %d and %v", pp.Completes, pp.Refunds, owed)
	}
}

func TestCore_PaymentAfterCancellingIsRefunded(t *testing.T) {
	f := newCoreFixture(t)
	pp := f.app.paypetal
	id := f.acceptedMilestone(500)
	ref := f.startFunding(id)
	f.post("/milestones/cancel", f.musicianTok, f.body(id), http.StatusOK, nil)
	pp.PayCore(ref)
	f.webhook(ref)
	f.finalize(ref, http.StatusConflict)
	f.status(id, "refunding")
	if pp.Refunds != 1 || pp.Completes != 0 {
		t.Fatalf("expected it refunded automatically, got %d refunds and %d releases", pp.Refunds, pp.Completes)
	}
	pp.SettleRefund(ref, "COMPLETED")
	f.reconcile()
	f.status(id, "refunded")
	if w := f.wallet(f.clientTok); w.TotalSpent != 0 {
		t.Fatalf("expected nothing spent in the end, got %v", w.TotalSpent)
	}
}

func TestCore_RecoversFromCrashes(t *testing.T) {
	ctx := context.Background()
	f := newCoreFixture(t)
	pp := f.app.paypetal

	// After the milestone was marked funded, before the payment was.
	id := f.acceptedMilestone(500)
	ref := f.startFunding(id)
	pp.PayCore(ref)
	if ok, _ := f.app.milestoneRepo.CompareAndSwapStatus(ctx, id, "accepted", "funded"); !ok {
		t.Fatal("setup failed")
	}
	f.webhook(ref)
	if n, _ := f.entries(f.clientTok, "escrow_hold", ref); n != 1 || f.agreement(ref).Status != "ONGOING" {
		t.Fatalf("expected it finished once, got %d entries, %+v", n, f.agreement(ref))
	}

	// After the milestone was marked releasing, before the decision was saved.
	if ok, _ := f.app.milestoneRepo.CompareAndSwapStatus(ctx, id, "funded", "releasing"); !ok {
		t.Fatal("setup failed")
	}
	f.reconcile()
	if pp.Completes != 1 || f.agreement(ref).Intent != "release" {
		t.Fatalf("expected the confirmed release carried out, got %d", pp.Completes)
	}

	// After the talent's earnings were recorded, before it was settled.
	pp.SettleTransfer(ref, "COMPLETED")
	_ = f.app.store.walletRepo.AddTransactionOnce(ctx, &domain.Transaction{ID: ref + ":payment_received", UserID: f.musicianID, Type: "payment_received", Amount: 450, Reference: ref})
	f.reconcile()
	f.status(id, "released")
	if w := f.wallet(f.musicianTok); w.TotalEarned != 450 {
		t.Fatalf("expected 450 earned once, got %v", w.TotalEarned)
	}
}

// If someone moves the money in PayPetal's dashboard, that's what's recorded.
func TestCore_RecordsWhatPayPetalSays(t *testing.T) {
	f := newCoreFixture(t)
	pp := f.app.paypetal
	id, ref := f.coreFunded(500)
	pp.SettleRefund(ref, "COMPLETED")
	f.webhook(ref)
	f.status(id, "refunded")
	if n, total := f.entries(f.clientTok, "refund", ref); n != 1 || total != 525 || pp.Completes != 0 {
		t.Fatalf("expected the refund recorded and nothing sent, got %d/%v, %d sent", n, total, pp.Completes)
	}

	// A status that isn't in the docs: do nothing, and flag it.
	id2, ref2 := f.coreFunded(500)
	pp.SettleTransfer(ref2, "SOMETHING_NEW")
	f.releaseCore(id2)
	f.reconcile()
	if got := f.attention(); pp.Completes != 0 || len(got) != 1 {
		t.Fatalf("expected nothing sent and one flagged, got %d sent, %+v", pp.Completes, got)
	}
}

func TestCore_CodesCannotBeGuessedOrReused(t *testing.T) {
	ctx := context.Background()
	f := newCoreFixture(t)
	id, ref := f.coreFunded(500)
	codeID := ref + ":release"
	f.sendCode(id)

	stored, _ := f.app.codes.Get(ctx, codeID)
	if stored == nil || strings.Contains(stored.Hash, coreCode) {
		t.Fatal("only a hash of the code may be stored")
	}

	// 20 guesses at once still only get 5 tries, and then the right code
	// doesn't work either.
	var wg sync.WaitGroup
	for range 20 {
		wg.Add(1)
		go func() {
			defer wg.Done()
			_, _ = f.app.milestones.Release(ctx, f.contractID, id, f.clientID, "111111")
		}()
	}
	wg.Wait()
	if stored, _ = f.app.codes.Get(ctx, codeID); stored.Attempts != 5 {
		t.Fatalf("expected 5 tries counted, got %d", stored.Attempts)
	}
	f.post("/milestones/release", f.clientTok, f.body(id, "code", coreCode), http.StatusBadRequest, nil)
	f.post("/milestones/release/code", f.clientTok, f.body(id), http.StatusBadRequest, nil) // not straight away

	// A minute later they can have a new one, but not once it has expired.
	stored.SentAt = time.Now().Add(-2 * time.Minute)
	_ = f.app.codes.Put(ctx, stored)
	f.sendCode(id)
	fresh, _ := f.app.codes.Get(ctx, codeID)
	f.sendCode(id) // asking again at once keeps the one just sent
	if same, _ := f.app.codes.Get(ctx, codeID); same.Hash != fresh.Hash || fresh.Attempts != 0 {
		t.Fatal("expected one new code")
	}
	expired := *fresh
	expired.ExpiresAt = time.Now().Add(-time.Second)
	_ = f.app.codes.Put(ctx, &expired)
	f.post("/milestones/release", f.clientTok, f.body(id, "code", coreCode), http.StatusBadRequest, nil)
	f.status(id, "funded")

	// A code for one payment doesn't work on another.
	_ = f.app.codes.Put(ctx, fresh)
	other, _ := f.coreFunded(300)
	f.post("/milestones/release", f.clientTok, f.body(other, "code", coreCode), http.StatusBadRequest, nil)
	f.post("/milestones/release", f.clientTok, f.body(id, "code", coreCode), http.StatusOK, nil)
}

func TestWebhook_MustBeSigned(t *testing.T) {
	f := newCoreFixture(t)
	id := f.acceptedMilestone(500)
	ref := f.startFunding(id)
	f.app.paypetal.PayCore(ref)
	body, _ := json.Marshal(map[string]any{"event": "trustcore.payment.paid", "reference": ref})
	send := func(body []byte, signature string) int {
		req, _ := http.NewRequest(http.MethodPost, f.baseURL+"/webhooks/paypetal", bytes.NewReader(body))
		if signature != "" {
			req.Header.Set("X-PayPetal-Signature", signature)
		}
		resp, err := f.http.Do(req)
		if err != nil {
			t.Fatal(err)
		}
		resp.Body.Close()
		return resp.StatusCode
	}
	for name, signature := range map[string]string{"missing": "", "not hex": "zz", "wrong key": sign("other", body), "empty key": sign("", body)} {
		if got := send(body, signature); got != http.StatusUnauthorized {
			t.Fatalf("%s signature: got %d", name, got)
		}
	}
	// The exact bytes are signed: even a space changes it.
	if got := send(append([]byte(" "), body...), sign(testWebhookSecret, body)); got != http.StatusUnauthorized {
		t.Fatalf("changed body: got %d", got)
	}
	f.status(id, "accepted")
	if got := send(body, sign(testWebhookSecret, body)); got != http.StatusOK {
		t.Fatalf("signed: got %d", got)
	}
	f.status(id, "funded")
	if got := send([]byte("not json"), sign(testWebhookSecret, []byte("not json"))); got != http.StatusOK {
		t.Fatalf("signed but unusable: got %d", got)
	}
}

// Once it's decided where the money goes, nothing can change it, even if the
// milestone's status is put back.
func TestCore_ADecisionIsFinal(t *testing.T) {
	ctx := context.Background()
	f := newCoreFixture(t)
	pp := f.app.paypetal
	id, ref := f.coreFunded(500)
	pp.FailNextMove(errTimeout, false) // decided, but PayPetal hasn't started it
	f.post("/wallet/escrow/code", f.clientTok, map[string]any{"reference_id": ref}, http.StatusOK, nil)
	f.post("/wallet/escrow/refund", f.clientTok, map[string]any{"reference_id": ref, "code": coreCode}, http.StatusOK, nil)
	if ok, _ := f.app.milestoneRepo.CompareAndSwapStatus(ctx, id, "refunding", "disputed"); !ok {
		t.Fatal("setup failed")
	}
	if err := f.app.milestones.RuleCore(ctx, id, true); err == nil {
		t.Fatal("a ruling must not overturn a refund already under way")
	}
	if a := f.agreement(ref); a.Intent != "refund" || pp.Completes != 0 {
		t.Fatalf("expected it still a refund and nothing released, got %q and %d released", a.Intent, pp.Completes)
	}
}

// staleMilestones runs meanwhile straight after the next read, so the caller
// is left holding an out-of-date milestone.
type staleMilestones struct {
	domain.MilestoneRepository
	meanwhile func()
}

func (r *staleMilestones) GetByID(ctx context.Context, id string) (*domain.Milestone, error) {
	m, err := r.MilestoneRepository.GetByID(ctx, id)
	if fn := r.meanwhile; fn != nil {
		r.meanwhile = nil
		fn()
	}
	return m, err
}

func TestCore_AskingForReleaseCannotUndoOne(t *testing.T) {
	ctx := context.Background()
	f := newCoreFixture(t)
	id, _ := f.coreFunded(500)
	store := f.app.store
	stale := &staleMilestones{MilestoneRepository: store.milestoneRepo}
	store.milestoneRepo = stale
	stale.meanwhile = func() { _, _ = stale.MilestoneRepository.CompareAndSwapStatus(ctx, id, "funded", "releasing") }
	if err := newTestAppSharing(store).milestones.RequestRelease(ctx, f.contractID, id, f.musicianID); err == nil {
		t.Fatal("expected it refused, because the release had just started")
	}
	f.status(id, "releasing")
}

// With feePayer MERCHANT PayPetal takes its fee out of the escrowed amount
// (₦2.70 of ₦180 on live). That's accepted, and paid out as escrowed, but
// nothing else is.
func TestCore_PayPetalsFeeFromTheEscrow(t *testing.T) {
	for _, tc := range []struct {
		name, feePayer string
		escrowed       float64
		ok             bool
	}{
		{"1.5% fee, business pays", "MERCHANT", 443.25, true},
		{"2% fee, business pays", "MERCHANT", 441, true},
		{"more than a fee", "MERCHANT", 440, false},
		{"fee meant to be on the client", "CUSTOMER", 443.25, false},
		{"more than was paid", "MERCHANT", 451, false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			f := newCoreFixture(t)
			pp := f.app.paypetal
			id := f.acceptedMilestone(500)
			ref := f.startFunding(id)
			pp.PayCore(ref)
			pp.ChangeCore(ref, func(c *paypetal.TrustCore) { c.Amount, c.FeePayer = tc.escrowed, tc.feePayer })
			f.webhook(ref)
			if !tc.ok {
				f.status(id, "accepted")
				if got := f.attention(); len(got) != 1 || !got[0].Held {
					t.Fatalf("expected it held, got %+v", got)
				}
				return
			}
			f.status(id, "funded")
			if a := f.agreement(ref); a.AmountNaira != tc.escrowed || a.PayPetalFeeNaira != toKobo(450-tc.escrowed) {
				t.Fatalf("expected what PayPetal escrowed recorded, got %+v", a)
			}
			if n, paid := f.entries(f.clientTok, "escrow_hold", ref); n != 1 || paid != 525 {
				t.Fatalf("the client still paid 525, got %v", paid)
			}
			f.releaseCore(id)
			f.reconcile() // the amounts now match exactly, so nothing is held
			if pp.Completes != 1 || len(f.attention()) != 0 {
				t.Fatalf("expected it released, got %d releases and %+v", pp.Completes, f.attention())
			}
			pp.SettleTransfer(ref, "COMPLETED")
			f.reconcile()
			f.status(id, "released")
			if w := f.wallet(f.musicianTok); w.TotalEarned != tc.escrowed {
				t.Fatalf("expected %v earned, got %v", tc.escrowed, w.TotalEarned)
			}
		})
	}
}

func toKobo(n float64) float64 { return float64(int64(n*100+0.5)) / 100 }

// Completing a contract moves no money, so it's blocked while any is held or
// on its way.
func TestCompleteContract_BlockedWhileMoneyHeld(t *testing.T) {
	f := newCoreFixture(t)
	pp := f.app.paypetal
	complete := map[string]any{"contract_id": f.contractID}
	f.acceptedMilestone(300) // agreed but unpaid: doesn't block
	id, ref := f.coreFunded(500)
	f.post("/contracts/complete", f.clientTok, complete, http.StatusConflict, nil)

	var d domain.Dispute
	f.post("/disputes", f.musicianTok, map[string]any{"contract_id": f.contractID, "reason": "x"}, http.StatusCreated, &d)
	f.post("/contracts/complete", f.clientTok, complete, http.StatusConflict, nil) // disputed
	f.post("/disputes/join", f.admTok, map[string]any{"dispute_id": d.ID}, http.StatusOK, nil)
	f.post("/admin/disputes/resolve", f.admTok, map[string]any{"dispute_id": d.ID, "resolution": "x", "talent_amount": 450}, http.StatusOK, nil)
	f.status(id, "releasing")
	f.post("/contracts/complete", f.clientTok, complete, http.StatusConflict, nil) // on its way
	pp.SettleTransfer(ref, "COMPLETED")
	f.webhook(ref)
	f.status(id, "released")
	f.post("/contracts/complete", f.clientTok, complete, http.StatusOK, nil)
}

// Payments from the retired systems (TrustVault, and TrustCore before it had a
// provider) are history: nothing can be paid, released or refunded through
// them, and they aren't shown as money held.
func TestCore_RetiredPaymentsAreInert(t *testing.T) {
	for _, provider := range []string{"trustvault", ""} {
		f := newCoreFixture(t)
		id, ref := f.coreFunded(500)
		// Codes asked for while it was still a TrustCore payment.
		f.sendCode(id)
		f.post("/wallet/escrow/code", f.clientTok, map[string]any{"reference_id": ref}, http.StatusOK, nil)
		a := f.agreement(ref)
		a.Provider = provider
		if ok, err := f.app.escrowRepo.UpdateIfUnchanged(context.Background(), a); err != nil || !ok {
			t.Fatal("setup failed", err)
		}
		f.post("/milestones/release/code", f.clientTok, f.body(id), http.StatusBadRequest, nil)
		f.post("/milestones/release", f.clientTok, f.body(id, "code", coreCode), http.StatusBadRequest, nil)
		f.post("/wallet/escrow/code", f.clientTok, map[string]any{"reference_id": ref}, http.StatusBadRequest, nil)
		f.post("/wallet/escrow/refund", f.clientTok, map[string]any{"reference_id": ref, "code": coreCode}, http.StatusBadRequest, nil)
		f.finalize(ref, http.StatusBadRequest)
		f.webhook(ref)
		f.reconcile()
		var holdings []domain.EscrowHolding
		f.get("/wallet/escrow", f.clientTok, http.StatusOK, &holdings)
		if len(holdings) != 0 || f.app.paypetal.Completes+f.app.paypetal.Refunds != 0 {
			t.Fatalf("%q: expected nothing to happen, got %+v", provider, holdings)
		}
	}
}

// Admins see each payment's split and where it is.
func TestCore_AdminPaymentsList(t *testing.T) {
	f := newCoreFixture(t)
	id, ref := f.coreFunded(500)
	unpaid := f.startFunding(f.acceptedMilestone(200))
	_, refunded := f.coreFunded(300)
	f.post("/wallet/escrow/code", f.clientTok, map[string]any{"reference_id": refunded}, http.StatusOK, nil)
	f.post("/wallet/escrow/refund", f.clientTok, map[string]any{"reference_id": refunded, "code": coreCode}, http.StatusOK, nil)
	f.app.paypetal.SettleRefund(refunded, "COMPLETED")
	f.webhook(refunded)
	f.releaseCore(id)
	var list []domain.EscrowPayment
	f.get("/admin/escrow/payments", f.clientTok, http.StatusForbidden, nil)
	f.get("/admin/escrow/payments", f.admTok, http.StatusOK, &list)
	stages := map[string]domain.EscrowPayment{}
	for _, p := range list {
		stages[p.ReferenceID] = p
	}
	if p := stages[ref]; p.Stage != "releasing" || p.ClientPaid != 525 || p.TalentAmount != 450 || p.GigPurseFee != 75 || p.Title != "Set" || p.ClientName == "" || p.TalentName == "" {
		t.Fatalf("unexpected entry: %+v", p)
	}
	if p := stages[unpaid]; p.Stage != "awaiting_payment" || p.ClientPaid != 210 {
		t.Fatalf("unexpected entry: %+v", p)
	}
	if p := stages[refunded]; p.Stage != "refunded" {
		t.Fatalf("expected the refund shown as refunded, got %+v", p)
	}
	if m := f.milestone(id); m.EscrowAmount != 450 {
		t.Fatalf("expected the milestone to show 450 held for the talent, got %v", m.EscrowAmount)
	}
}
