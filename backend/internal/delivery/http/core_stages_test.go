package http_test

import (
	"net/http"
	"testing"

	"gigpurse/internal/domain"
	"gigpurse/internal/paypetal"
)

// A payment split into stages: agreed and paid once, released a stage at a
// time, each stage straight to the talent's bank.

func (f *escrowFixture) setStages(id string, want int, stages ...any) {
	f.t.Helper()
	var list []map[string]any
	for i := 0; i+1 < len(stages); i += 2 {
		list = append(list, map[string]any{"title": stages[i], "amount": stages[i+1]})
	}
	f.post("/milestones/stages", f.clientTok, f.body(id, "stages", list), want, nil)
}

func (f *escrowFixture) releaseStage(id string, want int) {
	f.t.Helper()
	f.post("/milestones/stages/code", f.clientTok, f.body(id), http.StatusOK, nil)
	f.post("/milestones/stages/release", f.clientTok, f.body(id, "code", coreCode), want, nil)
}

func (f *escrowFixture) stages(id string) []domain.PaymentStage {
	return f.milestone(id).Stages
}

func TestStages_PaidOnceReleasedInParts(t *testing.T) {
	f := newCoreFixture(t)
	pp := f.app.paypetal
	id := f.acceptedMilestone(500)

	// Only the client, adding up to the agreed price, at least two stages.
	f.post("/milestones/stages", f.musicianTok, f.body(id, "stages", []map[string]any{{"title": "A", "amount": 200}, {"title": "B", "amount": 300}}), http.StatusForbidden, nil)
	f.setStages(id, http.StatusBadRequest, "Deposit", 200, "Balance", 200)
	f.setStages(id, http.StatusBadRequest, "Everything", 500)
	f.setStages(id, http.StatusBadRequest, "", 200, "Balance", 300)
	f.setStages(id, http.StatusOK, "Deposit", 200, "Balance", 300)
	if s := f.stages(id); len(s) != 2 || s[0].Title != "Deposit" || s[1].Amount != 300 || s[0].Paid != 180 {
		t.Fatalf("stages not saved as agreed: %+v", s)
	}
	if f.notified(f.musicianTok, "Payment split into stages") != 1 {
		t.Fatal("the talent should be told the payment is split")
	}

	// One checkout; PayPetal holds each stage's share, adding up exactly.
	ref := f.startFunding(id)
	in := pp.LastCore
	if in.Amount != "450.00" || len(in.Milestones) != 2 || in.Milestones[0].Amount != "180.00" || in.Milestones[1].Amount != "270.00" || in.Milestones[0].Description != "Deposit" {
		t.Fatalf("unexpected checkout: %+v", in)
	}
	// Fixed once the checkout exists.
	f.setStages(id, http.StatusBadRequest, "A", 250, "B", 250)
	pp.PayCore(ref)
	f.finalize(ref, http.StatusOK)
	f.status(id, "funded")

	// Stage 1 goes out; the whole payment stays funded.
	f.post("/milestones/stages/release", f.clientTok, f.body(id, "code", coreCode), http.StatusBadRequest, nil) // no code yet
	f.releaseStage(id, http.StatusOK)
	if pp.StageStatus(ref, 1) != "PROCESSING" || pp.StageStatus(ref, 2) != "PENDING" || pp.Completes != 0 {
		t.Fatal("only the first stage should be sent")
	}
	f.status(id, "funded")
	if s := f.stages(id); s[0].Status != "releasing" || s[1].Status != "held" {
		t.Fatalf("expected stage 1 on its way, got %+v", s)
	}
	if f.notified(f.musicianTok, "Payout started") != 1 {
		t.Fatal("the talent should hear stage 1 is on its way")
	}
	// The next stage waits for this one to arrive, and nothing can be refunded now.
	f.post("/milestones/stages/code", f.clientTok, f.body(id), http.StatusBadRequest, nil)
	f.post("/wallet/escrow/code", f.clientTok, map[string]any{"reference_id": ref}, http.StatusOK, nil)
	f.post("/wallet/escrow/refund", f.clientTok, map[string]any{"reference_id": ref, "code": coreCode}, http.StatusBadRequest, nil)
	if pp.Refunds != 0 {
		t.Fatal("a part-released payment must not be refunded")
	}

	// Stage 1 arrives: recorded once, told once.
	pp.SettleStage(ref, 1, "COMPLETED")
	for range 3 {
		f.webhook(ref)
		f.reconcile()
	}
	if n, total := f.entries(f.musicianTok, "payment_received", ref); n != 1 || total != 180 {
		t.Fatalf("expected ₦180 received once, got %d totalling %v", n, total)
	}
	if f.notified(f.musicianTok, "Payout completed") != 1 {
		t.Fatal("the talent should hear stage 1 arrived, once")
	}
	// Paid out in part: the rest can't be refunded, only released.
	f.post("/wallet/escrow/code", f.clientTok, map[string]any{"reference_id": ref}, http.StatusOK, nil)
	f.post("/wallet/escrow/refund", f.clientTok, map[string]any{"reference_id": ref, "code": coreCode}, http.StatusBadRequest, nil)
	f.status(id, "funded")
	if pp.Refunds != 0 {
		t.Fatal("a part-paid payment must not be refunded")
	}
	var holdings []domain.EscrowHolding
	f.get("/wallet/escrow", f.clientTok, http.StatusOK, &holdings)
	if len(holdings) != 1 || holdings[0].Amount != 270 || holdings[0].Refundable {
		t.Fatalf("the wallet should show ₦270 still held and no refund, got %+v", holdings)
	}

	// Stage 2's transfer fails, and is retried on its own.
	f.releaseStage(id, http.StatusOK)
	pp.SettleStage(ref, 2, "FAILED")
	f.webhook(ref)
	if got := pp.StageReleases; got != 3 {
		t.Fatalf("a failed stage should be sent again, got %d releases", got)
	}
	pp.SettleStage(ref, 2, "COMPLETED")
	for range 3 {
		f.webhook(ref)
		f.reconcile()
	}
	f.status(id, "released")
	if n, total := f.entries(f.musicianTok, "payment_received", ref); n != 2 || total != 450 {
		t.Fatalf("expected ₦450 received over two stages, got %d totalling %v", n, total)
	}
	if n, total := f.entries(f.clientTok, "escrow_release", ref); n != 2 || total != 450 {
		t.Fatalf("expected ₦450 released over two stages, got %d totalling %v", n, total)
	}
	if f.notified(f.musicianTok, "Payout started") != 2 || f.notified(f.musicianTok, "Payout completed") != 2 || f.notified(f.musicianTok, "All stages paid") != 1 {
		t.Fatal("expected each stage started and completed once, then one 'all paid'")
	}
	if s := f.stages(id); s[0].Status != "released" || s[1].Status != "released" {
		t.Fatalf("both stages should show released, got %+v", s)
	}
	if pp.Completes != 0 {
		t.Fatal("stages are released one by one, never the whole agreement at once")
	}
	f.post("/milestones/stages/code", f.clientTok, f.body(id), http.StatusBadRequest, nil)
	f.post("/contracts/complete", f.clientTok, map[string]any{"contract_id": f.contractID}, http.StatusOK, nil)
}

func TestStages_UntouchedStagesCanStillBeRefundedOrReleasedWhole(t *testing.T) {
	f := newCoreFixture(t)
	pp := f.app.paypetal

	// Nothing released yet: an ordinary refund still works.
	id := f.acceptedMilestone(500)
	f.setStages(id, http.StatusOK, "Deposit", 100, "Balance", 400)
	ref := f.startFunding(id)
	pp.PayCore(ref)
	f.finalize(ref, http.StatusOK)
	f.post("/wallet/escrow/code", f.clientTok, map[string]any{"reference_id": ref}, http.StatusOK, nil)
	f.post("/wallet/escrow/refund", f.clientTok, map[string]any{"reference_id": ref, "code": coreCode}, http.StatusOK, nil)
	f.status(id, "refunding")

	// Releasing the whole of a staged payment pays every stage, counted once.
	id2 := f.acceptedMilestone(300)
	f.setStages(id2, http.StatusOK, "Rehearsal", 100, "Show", 200)
	ref2 := f.startFunding(id2)
	pp.PayCore(ref2)
	f.finalize(ref2, http.StatusOK)
	f.releaseCore(id2)
	pp.SettleTransfer(ref2, "COMPLETED")
	for range 3 {
		f.webhook(ref2)
		f.reconcile()
	}
	f.status(id2, "released")
	if n, total := f.entries(f.musicianTok, "payment_received", ref2); n != 2 || total != 270 {
		t.Fatalf("expected the two stages recorded, ₦270 in all, got %d totalling %v", n, total)
	}
	// A whole payment can't be released stage by stage.
	plain, _ := f.fundedMilestone(200)
	f.post("/milestones/stages/code", f.clientTok, f.body(plain), http.StatusBadRequest, nil)
}

// Live, PayPetal took its fee out of the escrow (feePayer MERCHANT) after the
// stages were fixed, so the last stage was more than what was left and PayPetal
// refused it ("Unable to debit TrustCore wallet"). The rest goes as one payout.
func TestStages_LastStageGetsWhatsLeftWhenPayPetalTookItsFee(t *testing.T) {
	f := newCoreFixture(t)
	pp := f.app.paypetal
	id := f.acceptedMilestone(500)
	f.setStages(id, http.StatusOK, "Deposit", 200, "Balance", 300)
	ref := f.startFunding(id)
	pp.PayCore(ref)
	pp.ChangeCore(ref, func(c *paypetal.TrustCore) { c.Amount, c.FeePayer = 443.25, "MERCHANT" })
	f.webhook(ref)
	f.status(id, "funded")
	if s := f.stages(id); s[0].Paid != 180 || s[1].Paid != 263.25 {
		t.Fatalf("the last stage should show what's left, got %+v", s)
	}

	f.releaseStage(id, http.StatusOK)
	pp.SettleStage(ref, 1, "COMPLETED")
	f.webhook(ref)

	f.releaseStage(id, http.StatusOK)
	if pp.Completes != 1 {
		t.Fatalf("the short last stage should go as 'everything still held', got %d completes", pp.Completes)
	}
	f.webhook(ref)
	f.reconcile()
	if pp.Completes != 1 {
		t.Fatal("it must not be sent twice while on its way")
	}
	if s := f.stages(id); s[1].Status != "releasing" {
		t.Fatalf("stage 2 should show on its way, got %+v", s)
	}
	pp.SettleTransfer(ref, "COMPLETED")
	for range 3 {
		f.webhook(ref)
		f.reconcile()
	}
	f.status(id, "released")
	if n, total := f.entries(f.musicianTok, "payment_received", ref); n != 2 || total != 443.25 {
		t.Fatalf("expected ₦443.25 over two stages, got %d totalling %v", n, total)
	}
	if f.notified(f.musicianTok, "Payout started") != 2 || f.notified(f.musicianTok, "All stages paid") != 1 {
		t.Fatal("expected each stage started once and one 'all paid'")
	}
	if got := f.attention(); len(got) != 0 {
		t.Fatalf("nothing should be left for an admin, got %+v", got)
	}
}
