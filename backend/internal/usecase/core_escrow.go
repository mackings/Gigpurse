package usecase

import (
	"context"
	"errors"
	"fmt"
	"log"
	"math"
	"net/http"
	"net/url"
	"strings"
	"time"

	"gigpurse/internal/domain"
	"gigpurse/internal/paypetal"
)

// Client-funded TrustCore escrow, step by step as PayPetal's guide has it
// (https://paypetal.readme.io/docs/getting-started):
//
//  1. register the client and the talent as customers      fundCore
//  2. resolve and link both bank accounts                  confirmAndLink
//  3. create the agreement; the client pays at paymentUrl  fundCore
//  4. confirm it: the transaction says SUCCESS, then the
//     agreement exists and is ONGOING                      finalizeCore
//  5. release (or refund) it                               beginCore, moveCore
//  6. wait for PayPetal to say COMPLETED, releasing again
//     if the bank transfer FAILED                          moveCore, settleCore
//
// Money can't go to both sides, or to one side twice, because:
//   - an agreement's Intent (release or refund) is set once and never
//     changed, and only by whoever first moves its milestone out of "funded"
//     or "disputed";
//   - moveCore asks PayPetal what state the agreement is in before every
//     action, including after a timeout, and PayPetal itself refuses a second
//     transfer while one is in flight or done;
//   - an agreement that doesn't match our record is never moved.
//
// Nothing is recorded as paid until PayPetal says COMPLETED. If PayPetal says
// the money went the other way (say, someone used its dashboard), that's what
// gets recorded.

// Why a payment can't be confirmed, other than not having arrived yet.
// Exported so handlers can tell the client which it is.
var (
	ErrPaymentFailed   = errors.New("this payment didn't go through")
	ErrPaymentRefunded = errors.New("this payment is being returned to you")
	ErrPaymentHeld     = errors.New("we received something unexpected for this payment and are checking it — please contact support, and don't pay again")
)

const coreStepTimeout = 90 * time.Second

// coreRef is a milestone's TrustCore reference. Letters and digits only, and
// short: PayPetal's checkout adds "MCH-" and rejects anything over 35
// characters. The prefix keeps it apart from TrustVault's "ms…".
func coreRef(milestoneID string) string { return "tc" + alnum(milestoneID) }

func alnum(s string) string {
	return strings.Map(func(r rune) rune {
		if (r >= 'a' && r <= 'z') || (r >= 'A' && r <= 'Z') || (r >= '0' && r <= '9') {
			return r
		}
		return -1
	}, s)
}

func toKobo(naira float64) float64 { return math.Round(naira*100) / 100 }

func movingStatus(intent string) string {
	if intent == domain.IntentRefund {
		return "refunding"
	}
	return "releasing"
}

// saveCore applies change to the stored agreement, starting again if someone
// else saved it meanwhile. change returns false to leave it alone. Reports
// whether this call saved it.
func (u *milestoneUsecase) saveCore(ctx context.Context, reference string, change func(a *domain.EscrowAgreement) bool) (*domain.EscrowAgreement, bool, error) {
	for range 5 {
		a, err := u.escrowRepo.GetByReference(ctx, reference)
		if err != nil {
			return nil, false, err
		}
		if !change(a) {
			return a, false, nil
		}
		saved, err := u.escrowRepo.UpdateIfUnchanged(ctx, a)
		if err != nil {
			return nil, false, err
		}
		if saved {
			return a, true, nil
		}
	}
	return nil, false, errors.New("this payment is being updated — try again in a moment")
}

// fundCore is steps 1 to 3: it returns the checkout the client pays at.
func (u *milestoneUsecase) fundCore(ctx context.Context, contract *domain.Contract, m *domain.Milestone, client, talent *domain.User) (string, string, error) {
	talentAccountProblem := func() (string, string, error) {
		u.notify(ctx, talent.ID, "Add your bank account to get paid",
			fmt.Sprintf("A milestone payment for '%s' is waiting on you to add a working bank account.", m.Title), contract.ID)
		return "", "", ErrPayoutAccountRequired
	}
	errClientAccount := errors.New("add a working bank account on the Wallet page before paying — it's where a refund would be sent")
	if talent.PayoutAccount == nil {
		return talentAccountProblem()
	}
	if client.PayoutAccount == nil {
		return "", "", errClientAccount
	}

	// Step 1.
	clientID, err := u.ensureCustomer(ctx, client)
	if err != nil {
		return "", "", fmt.Errorf("failed to register client with payment provider: %w", err)
	}
	talentID, err := u.ensureCustomer(ctx, talent)
	if err != nil {
		return "", "", fmt.Errorf("failed to register talent with payment provider: %w", err)
	}
	if clientID == talentID {
		return "", "", errors.New("the client and the talent can't be the same person on PayPetal — use a different email and phone number for each")
	}

	// Step 2. Done before any money can be paid in: without the talent's
	// account it can't be released, without the client's it can't be refunded.
	if err := u.confirmAndLink(ctx, talent, talentID); err != nil {
		if isAccountProblem(err) {
			return talentAccountProblem()
		}
		return "", "", fmt.Errorf("failed to set up the talent's bank account: %w", err)
	}
	if err := u.confirmAndLink(ctx, client, clientID); err != nil {
		if isAccountProblem(err) {
			return "", "", errClientAccount
		}
		return "", "", fmt.Errorf("failed to set up your bank account: %w", err)
	}

	// Step 3. Release always sends the whole amount to the talent, so only
	// their share is escrowed; GigPurse's cut is the merchant charge. A
	// dispute settlement (DisputeID set) has no fee.
	amount, fee := toKobo(TalentTakeHome(m.Amount)), toKobo(PlatformFee(m.Amount))
	if m.DisputeID != "" {
		amount, fee = toKobo(m.Amount), 0
	}
	reference := coreRef(m.ID)

	// Our record is saved first, so a payment can never arrive with nothing
	// to match it. Its ID is the reference, so there's only ever one. When a
	// checkout is reopened it keeps its amounts, because PayPetal does too.
	a, err := u.escrowRepo.GetByReference(ctx, reference)
	if err != nil {
		a = &domain.EscrowAgreement{
			ID: reference, ReferenceID: reference, ScopeType: "milestone", ScopeID: m.ID, ContractID: contract.ID,
			InitiatorCustomerID: clientID, CounterpartyCustomerID: talentID,
			InitiatorUserID: contract.ClientID, CounterpartyUserID: contract.MusicianID,
			AmountNaira: amount, PlatformFeeNaira: fee,
			Provider: domain.ProviderCore, Status: "PENDING", PayoutStatus: "NONE", RefundStatus: "NONE",
		}
		if len(m.Stages) > 0 && m.DisputeID == "" {
			a.Stages = escrowStages(m.Stages, amount)
		}
		if err := u.escrowRepo.Create(ctx, a); err != nil {
			return "", "", fmt.Errorf("failed to record the payment: %w", err)
		}
	} else if a.Status != "PENDING" {
		return "", "", errors.New("this milestone is already paid — refresh the page")
	} else if a.InitiatorCustomerID != clientID || a.CounterpartyCustomerID != talentID {
		a, _, err = u.saveCore(ctx, reference, func(a *domain.EscrowAgreement) bool {
			a.InitiatorCustomerID, a.CounterpartyCustomerID = clientID, talentID
			return a.Status == "PENDING"
		})
		if err != nil {
			return "", "", fmt.Errorf("failed to record the payment: %w", err)
		}
	}

	in := paypetal.CreateTrustCoreInput{
		ReferenceID: reference, PayerID: clientID, PayeeID: talentID,
		Amount:      paypetal.FormatAmount(a.AmountNaira),
		Description: fmt.Sprintf("GigPurse milestone: %s", m.Title),
		// PayPetal appends "?status=…" to this without checking for an
		// existing "?", so the reference has to be in the path.
		RedirectURL: u.frontendBaseURL + "/contracts/pending/" + url.PathEscape(reference),
		Metadata:    map[string]string{"milestoneId": m.ID, "contractId": contract.ID},
	}
	if a.PlatformFeeNaira > 0 {
		in.MerchantCharge = paypetal.FormatAmount(a.PlatformFeeNaira)
	}
	for _, s := range a.Stages {
		in.Milestones = append(in.Milestones, paypetal.TrustCoreMilestoneInput{Amount: paypetal.FormatAmount(s.Amount), Description: s.Title})
	}
	checkout, err := u.client.CreateTrustCore(ctx, in)
	if outcomeUnknown(err) {
		// Resending the same reference returns the original if it got through.
		checkout, err = u.client.CreateTrustCore(ctx, in)
	}
	if paypetal.IsCode(err, "agreement_exists") {
		if _, err := u.FinalizeFund(ctx, reference); err == nil {
			return "", "", errors.New("this milestone is already paid — refresh the page")
		}
		return "", "", errors.New("PayPetal already has a payment for this milestone that we can't confirm yet — please contact support, and don't pay again")
	}
	if err != nil {
		return "", "", fmt.Errorf("failed to start payment: %w", err)
	}
	if checkout.PaymentURL == "" || checkout.Reference != reference || !sameAmount(checkout.Amount, a.AmountNaira) ||
		(checkout.MerchantCharge != nil && !sameAmount(*checkout.MerchantCharge, a.PlatformFeeNaira)) {
		log.Printf("trustcore %s: checkout doesn't match our record: %+v", reference, checkout)
		return "", "", errors.New("PayPetal's checkout doesn't match this milestone — please contact support")
	}

	// Saved before the client gets the link, so the milestone stays on this
	// checkout, and one cancelled meanwhile can't be paid.
	m.EscrowReference, m.EscrowProvider = reference, domain.ProviderCore
	saved, err := u.milestoneRepo.UpdateIfStatus(ctx, m, "accepted")
	if err != nil {
		return "", "", err
	}
	if !saved {
		return "", "", errors.New("this milestone just changed — refresh the page")
	}
	return checkout.PaymentURL, reference, nil
}

// finalizeCore is step 4. A client-funded agreement doesn't exist until it's
// paid, so the transaction is checked first. Safe to call repeatedly and
// concurrently, and picks up where it left off after a crash.
func (u *milestoneUsecase) finalizeCore(ctx context.Context, a *domain.EscrowAgreement, m *domain.Milestone) (*domain.Milestone, error) {
	reference := a.ReferenceID
	if a.Status != "PENDING" {
		if a.Intent == domain.IntentRefund {
			return nil, ErrPaymentRefunded
		}
		// Finishes a hire whose confirmation was cut short. ConfirmHire does
		// nothing a second time.
		if m.Status == "funded" {
			u.hireConfirmed(ctx, m)
		}
		return m, nil
	}

	status, err := u.client.GetTransaction(ctx, reference)
	if err != nil {
		return nil, fmt.Errorf("payment not yet confirmed: %w", err)
	}
	if status != a.PaymentStatus {
		if _, _, err := u.saveCore(ctx, reference, func(a *domain.EscrowAgreement) bool {
			changed := a.PaymentStatus != status
			a.PaymentStatus = status
			return changed
		}); err != nil {
			return nil, err
		}
	}
	switch status {
	case "SUCCESS":
	case "FAIL", "CANCEL":
		return nil, ErrPaymentFailed
	case "REFUND":
		return nil, fmt.Errorf("%w: PayPetal returned the money to you", ErrPaymentFailed)
	default:
		return nil, fmt.Errorf("payment not yet confirmed (status: %s)", status)
	}

	tc, err := u.client.GetTrustCore(ctx, reference)
	if errors.Is(err, paypetal.ErrNotFound) {
		u.noteCore(ctx, reference, "PayPetal has the client's payment but hasn't opened the agreement yet.")
		return nil, errors.New("payment received — waiting for PayPetal to confirm it")
	}
	if err != nil {
		return nil, fmt.Errorf("failed to confirm payment: %w", err)
	}
	problem := coreMismatch(a, tc)
	if problem == "" && (tc.Status != "ONGOING" || tc.PayoutStatus != "NONE" || tc.RefundStatus != "NONE") {
		problem = fmt.Sprintf("PayPetal shows this new payment as %s (payout %s, refund %s).", tc.Status, tc.PayoutStatus, tc.RefundStatus)
	}
	if problem != "" {
		u.holdCore(ctx, reference, problem)
		return nil, ErrPaymentHeld
	}

	// PayPetal may have taken its fee out of the talent's share. What it
	// escrowed is what can be released or refunded, so that's recorded from
	// here on. The client still paid the full amount.
	fee := max(feeTaken(a.AmountNaira, tc), 0)
	if err := u.walletRepo.AddTransactionOnce(ctx, &domain.Transaction{
		ID: reference + ":escrow_hold", UserID: a.InitiatorUserID, Type: "escrow_hold", Amount: a.RefundTotal(),
		Description: fmt.Sprintf("Escrow funded: %s", m.Title), Reference: reference,
	}); err != nil {
		return nil, fmt.Errorf("failed to record the payment: %w", err)
	}
	m, intent, err := u.placePayment(ctx, a, m, toKobo(a.AmountNaira-fee))
	if err != nil {
		return nil, err
	}
	a, won, err := u.saveCore(ctx, reference, func(a *domain.EscrowAgreement) bool {
		if a.Status != "PENDING" {
			return false
		}
		a.Status, a.Held, a.MoveError = "ONGOING", false, ""
		if fee > 0 {
			a.AmountNaira, a.PayPetalFeeNaira = toKobo(a.AmountNaira-fee), fee
		}
		if a.Intent == "" {
			a.Intent = intent
		}
		return true
	})
	if err != nil {
		return nil, fmt.Errorf("failed to record the payment: %w", err)
	}
	if won {
		switch a.Intent {
		case domain.IntentRefund:
			u.notify(ctx, a.InitiatorUserID, "Your payment is being refunded",
				fmt.Sprintf("'%s' was cancelled or already paid for, so your %s is going back to your bank account.", m.Title, formatNaira(a.RefundTotal())), a.ContractID)
		default:
			if !u.hireConfirmed(ctx, m) {
				u.notify(ctx, a.CounterpartyUserID, "Escrow funded",
					fmt.Sprintf("Escrow funded for milestone '%s' (%s).", m.Title, formatNaira(m.Amount)), a.ContractID)
			}
		}
	}
	if a.Intent != "" {
		u.moveCore(ctx, reference)
	}
	if a.Intent == domain.IntentRefund {
		return nil, ErrPaymentRefunded
	}
	return m, nil
}

// placePayment applies a confirmed payment to its milestone, and returns
// where the money should go next, if anywhere:
//   - normally the milestone becomes "funded" and the money stays put;
//   - a dispute settlement goes straight to the talent;
//   - money for a milestone that was cancelled, or is already paid for by
//     another payment, goes back to the client.
func (u *milestoneUsecase) placePayment(ctx context.Context, a *domain.EscrowAgreement, m *domain.Milestone, escrowed float64) (*domain.Milestone, string, error) {
	for range 5 {
		ours := m.EscrowReference == a.ReferenceID
		switch {
		case m.Status == "accepted":
			next, intent := *m, ""
			next.EscrowReference, next.EscrowProvider, next.Status, next.EscrowAmount = a.ReferenceID, domain.ProviderCore, "funded", escrowed
			if m.DisputeID != "" {
				next.Status, intent = "releasing", domain.IntentRelease
			}
			if won, err := u.milestoneRepo.UpdateIfStatus(ctx, &next, "accepted"); err != nil || won {
				return &next, intent, err
			}
		case !ours:
			return m, domain.IntentRefund, nil
		case m.Status == "cancelled" || m.Status == "rejected":
			if won, err := u.milestoneRepo.CompareAndSwapStatus(ctx, m.ID, m.Status, "refunding"); err != nil || won {
				m.Status = "refunding"
				return m, domain.IntentRefund, err
			}
		case m.Status == "releasing":
			return m, domain.IntentRelease, nil
		case m.Status == "refunding":
			return m, domain.IntentRefund, nil
		default:
			return m, "", nil // already applied before a crash
		}
		fresh, err := u.milestoneRepo.GetByID(ctx, m.ID)
		if err != nil {
			return nil, "", err
		}
		m = fresh
	}
	return nil, "", errors.New("this milestone is being updated — try again in a moment")
}

// payerAgreementFor loads a payment and its milestone, and checks the caller
// is the client who paid it.
func (u *milestoneUsecase) payerAgreementFor(ctx context.Context, userID, reference string) (*domain.EscrowAgreement, *domain.Milestone, error) {
	a, err := u.escrowRepo.GetByReference(ctx, reference)
	if err != nil {
		return nil, nil, errors.New("payment not found")
	}
	if a.InitiatorUserID != userID {
		return nil, nil, errors.New("unauthorized: only the client who paid can do this")
	}
	m, err := u.milestoneRepo.GetByID(ctx, a.ScopeID)
	if err != nil {
		return nil, nil, fmt.Errorf("milestone not found: %w", err)
	}
	return a, m, nil
}

// coreActionable rejects anything but money the client may currently act on.
func coreActionable(a *domain.EscrowAgreement, m *domain.Milestone) error {
	switch {
	case a.Settled || a.Intent != "" || m.Status == "releasing" || m.Status == "refunding":
		return errors.New("this payment has already been released or refunded")
	case m.Status == "disputed":
		return errors.New("this payment is under dispute — a moderator has to settle it")
	case m.Status != "funded" || m.EscrowReference != a.ReferenceID:
		return fmt.Errorf("this milestone is %s", m.Status)
	case a.Status != "ONGOING" || a.Held:
		return errors.New("this payment is still being confirmed — try again in a moment")
	}
	return nil
}

// clientMoveCore is step 5 on the client's say-so: they have to enter the
// code GigPurse emailed them for exactly this.
func (u *milestoneUsecase) clientMoveCore(ctx context.Context, a *domain.EscrowAgreement, m *domain.Milestone, intent, code string) (*domain.Milestone, error) {
	if err := coreActionable(a, m); err != nil {
		return nil, err
	}
	if err := u.useCode(ctx, codeID(a.ReferenceID, intent), code); err != nil {
		return nil, err
	}
	if err := u.beginCore(ctx, a, m, "funded", intent); err != nil {
		return nil, err
	}
	u.moveCore(ctx, a.ReferenceID)
	return u.milestoneRepo.GetByID(ctx, m.ID)
}

func (u *milestoneUsecase) RuleCore(ctx context.Context, milestoneID string, toTalent bool) error {
	m, err := u.milestoneRepo.GetByID(ctx, milestoneID)
	if err != nil {
		return err
	}
	a, err := u.escrowRepo.GetByReference(ctx, m.EscrowReference)
	if err != nil {
		return err
	}
	if !a.IsCore() {
		return errors.New("this payment isn't in TrustCore")
	}
	intent := domain.IntentRefund
	if toTalent {
		intent = domain.IntentRelease
	}
	if err := u.beginCore(ctx, a, m, "disputed", intent); err != nil {
		return err
	}
	u.moveCore(ctx, a.ReferenceID)
	return nil
}

// beginCore commits the money to one destination. Whoever moves the milestone
// out of from wins, so a release, a refund and a dispute can't all happen.
// From here the system sees it through: nobody has to press anything again.
func (u *milestoneUsecase) beginCore(ctx context.Context, a *domain.EscrowAgreement, m *domain.Milestone, from, intent string) error {
	if fresh, err := u.escrowRepo.GetByReference(ctx, a.ReferenceID); err == nil {
		a = fresh
	}
	if intent == domain.IntentRefund && a.StagesReleased() {
		return errors.New("part of this payment has already been released to the talent, so PayPetal can't refund the rest — it can only be released")
	}
	for i, s := range a.Stages {
		if s.Status == "PROCESSING" || (s.Status == "PENDING" && i < a.StagesWanted) {
			return fmt.Errorf("'%s' is on its way to the talent's bank — try again once it arrives", s.Title)
		}
	}
	won, err := u.milestoneRepo.CompareAndSwapStatus(ctx, m.ID, from, movingStatus(intent))
	if err != nil {
		return err
	}
	if !won {
		return errors.New("this payment just changed — refresh the page")
	}
	if _, _, err := u.setIntent(ctx, a.ReferenceID, intent); err != nil {
		// The save may still have gone through, so check before undoing it. If
		// we can't tell, leave it: ReconcileCore finishes what was confirmed.
		stored, readErr := u.escrowRepo.GetByReference(ctx, a.ReferenceID)
		if readErr == nil && stored.Intent != intent {
			_, _ = u.milestoneRepo.CompareAndSwapStatus(ctx, m.ID, movingStatus(intent), from)
			return fmt.Errorf("couldn't record that, so nothing has moved: %w", err)
		}
	}
	// Only the call that moved the milestone gets here, so this is sent once.
	// The matching "completed" message comes from settleCore when the bank
	// transfer lands.
	if intent == domain.IntentRelease {
		u.notify(ctx, a.CounterpartyUserID, "Payout started",
			fmt.Sprintf("%s for '%s' is on its way to your bank account. We'll tell you when it arrives.", formatNaira(a.AmountNaira), m.Title), a.ContractID)
	} else {
		u.notify(ctx, a.InitiatorUserID, "Refund started",
			fmt.Sprintf("%s for '%s' is on its way back to your bank account. We'll tell you when it arrives.", formatNaira(a.RefundTotal()), m.Title), a.ContractID)
	}
	return nil
}

func (u *milestoneUsecase) setIntent(ctx context.Context, reference, intent string) (*domain.EscrowAgreement, bool, error) {
	a, saved, err := u.saveCore(ctx, reference, func(a *domain.EscrowAgreement) bool {
		if a.Intent != "" || a.Settled || a.Status != "ONGOING" {
			return false
		}
		a.Intent = intent
		return true
	})
	if err == nil && a.Intent != intent {
		err = errors.New("this payment can't be moved right now")
	}
	return a, saved, err
}

func (u *milestoneUsecase) SyncCore(ctx context.Context, reference string) {
	u.moveCore(ctx, reference)
}

func (u *milestoneUsecase) ReconcileCore(ctx context.Context) {
	if !u.corePass.TryLock() {
		return
	}
	defer u.corePass.Unlock()

	// A crash between beginCore's two writes leaves the milestone saying
	// where the money goes but not the agreement.
	for _, intent := range []string{domain.IntentRelease, domain.IntentRefund} {
		ms, err := u.milestoneRepo.ListByStatus(ctx, movingStatus(intent))
		if err != nil {
			log.Printf("trustcore: listing %s milestones: %v", movingStatus(intent), err)
			continue
		}
		for _, m := range ms {
			if a, err := u.escrowRepo.GetByReference(ctx, m.EscrowReference); err == nil && a.IsCore() && a.Intent == "" && a.Status == "ONGOING" {
				_, _, _ = u.setIntent(ctx, a.ReferenceID, intent)
			}
		}
	}

	moving, err := u.escrowRepo.ListMoving(ctx)
	if err != nil {
		log.Printf("trustcore: listing payments on the move: %v", err)
		return
	}
	for _, a := range moving {
		if u.corePolls.due(a.ReferenceID, a.UpdatedAt) {
			stepCtx, cancel := context.WithTimeout(ctx, coreStepTimeout)
			u.moveCore(stepCtx, a.ReferenceID)
			cancel()
		}
	}
}

// moveCore is steps 5 and 6: it asks PayPetal where the agreement is, records
// it if it's finished, and otherwise takes the next step if one is due.
func (u *milestoneUsecase) moveCore(ctx context.Context, reference string) {
	if _, busy := u.coreBusy.LoadOrStore(reference, true); busy {
		return
	}
	defer u.coreBusy.Delete(reference)

	a, err := u.escrowRepo.GetByReference(ctx, reference)
	if err != nil || !a.IsCore() || a.Settled || a.Status != "ONGOING" {
		return
	}
	tc, err := u.client.GetTrustCore(ctx, reference)
	if err != nil {
		log.Printf("trustcore %s: checking: %v", reference, err)
		if errors.Is(err, paypetal.ErrNotFound) {
			u.noteCore(ctx, reference, "PayPetal can't find this agreement any more.")
		}
		return
	}
	if problem := coreMismatch(a, tc); problem != "" {
		u.holdCore(ctx, reference, problem)
		return
	}
	a, _, err = u.saveCore(ctx, reference, func(a *domain.EscrowAgreement) bool {
		changed := a.Held || a.PayoutStatus != tc.PayoutStatus || a.RefundStatus != tc.RefundStatus
		if a.Held {
			a.Held, a.MoveError = false, ""
		}
		a.PayoutStatus, a.RefundStatus = tc.PayoutStatus, tc.RefundStatus
		return changed
	})
	if err != nil {
		log.Printf("trustcore %s: saving status: %v", reference, err)
		return
	}

	if len(a.Stages) > 0 && a.Intent == "" {
		// Records each stage that has arrived (and settles once they all
		// have)...
		u.moveStages(ctx, a, tc.PayoutStatus)
		// ...or, when the last one went out as "everything still held",
		// settles once PayPetal says that arrived.
		if tc.PayoutStatus == "COMPLETED" {
			if fresh, err := u.escrowRepo.GetByReference(ctx, reference); err == nil {
				u.settleCore(ctx, fresh, domain.IntentRelease)
			}
		}
		return
	}
	switch {
	case tc.PayoutStatus == "COMPLETED":
		u.settleCore(ctx, a, domain.IntentRelease)
		return
	case tc.RefundStatus == "COMPLETED":
		u.settleCore(ctx, a, domain.IntentRefund)
		return
	case a.Intent == "" || inFlight(tc.PayoutStatus) || inFlight(tc.RefundStatus):
		return // nothing asked for, or already on its way
	}

	// If something overwrote the milestone's status, put it back in step.
	if m, err := u.milestoneRepo.GetByID(ctx, a.ScopeID); err == nil && m.EscrowReference == reference && m.Status == "funded" {
		_, _ = u.milestoneRepo.CompareAndSwapStatus(ctx, m.ID, "funded", movingStatus(a.Intent))
	}

	payeeID, customerID, status := a.CounterpartyUserID, a.CounterpartyCustomerID, tc.PayoutStatus
	if a.Intent == domain.IntentRefund {
		payeeID, customerID, status = a.InitiatorUserID, a.InitiatorCustomerID, tc.RefundStatus
	}
	payee, err := u.userRepo.GetByID(ctx, payeeID)
	if err != nil {
		return
	}
	if !ready(a.MoveRetryAt) && !(a.MoveWaiting == "account" && payee.PayoutAccount != nil && !payee.PayoutAccount.LinkedAt.Equal(a.MoveAccountSeen)) {
		return
	}
	switch status {
	case "NONE":
	case "FAILED", "REFUNDED":
		if a.MoveRetryAt == nil {
			// Newly failed (starting a transfer clears the wait).
			u.delayCore(ctx, a, payee, "", fmt.Sprintf("The bank transfer didn't go through (%d so far). GigPurse is trying again automatically.", a.MoveFailures+1), nil)
			return
		}
	default:
		u.noteCore(ctx, reference, fmt.Sprintf("PayPetal reports a status GigPurse doesn't know: %q.", status))
		return
	}

	// Release and refund both go to the payee's linked account, so make sure
	// it's the one they have on GigPurse now.
	if err := u.confirmAndLink(ctx, payee, customerID); err != nil {
		if !isAccountProblem(err) {
			u.delayCore(ctx, a, payee, "", fmt.Sprintf("Couldn't set up %s's bank account: %s. GigPurse is trying again automatically.", payee.Name, apiMessage(err)), err)
			return
		}
		if a.MoveWaiting != "account" {
			u.notify(ctx, payeeID, "Update your bank account",
				"We couldn't send your money because your bank account needs updating. Add it again on the Wallet page and it goes out automatically.", a.ContractID)
		}
		u.delayCore(ctx, a, payee, "account", fmt.Sprintf("%s's bank account needs updating. It's sent as soon as they do.", payee.Name), err)
		return
	}

	if a.Intent == domain.IntentRelease {
		err = u.client.CompleteTrustCore(ctx, reference)
	} else {
		err = u.client.RefundTrustCore(ctx, reference)
	}
	switch {
	case err == nil, paypetal.IsCode(err, "payout_in_progress"), paypetal.IsCode(err, "refund_in_progress"):
		log.Printf("trustcore %s: %s started", reference, a.Intent)
		_, _, _ = u.saveCore(ctx, reference, func(a *domain.EscrowAgreement) bool {
			a.MoveError, a.MoveWaiting, a.MoveRetryAt = "", "", nil
			return true
		})
	case outcomeUnknown(err):
		u.delayCore(ctx, a, payee, "", "PayPetal didn't answer clearly. GigPurse checks what happened before trying again.", err)
	default:
		u.delayCore(ctx, a, payee, "", fmt.Sprintf("PayPetal didn't start the %s: %s. GigPurse is checking again automatically.", a.Intent, apiMessage(err)), err)
	}
}

// settleCore records that the money has arrived. Everything before the last
// step can safely run twice, so a crash part-way is finished on the next pass;
// only the call that marks it settled tells anyone.
func (u *milestoneUsecase) settleCore(ctx context.Context, a *domain.EscrowAgreement, outcome string) {
	reference, final := a.ReferenceID, "released"
	m, err := u.milestoneRepo.GetByID(ctx, a.ScopeID)
	if err != nil {
		log.Printf("trustcore %s: settling: %v", reference, err)
		return
	}
	entries := []*domain.Transaction{
		{ID: reference + ":escrow_release", UserID: a.InitiatorUserID, Type: "escrow_release", Amount: a.AmountNaira, Description: "Payment released: " + m.Title},
		{ID: reference + ":payment_received", UserID: a.CounterpartyUserID, Type: "payment_received", Amount: a.AmountNaira, Description: "Payment received: " + m.Title},
	}
	if len(a.Stages) > 0 {
		// Each stage is recorded on its own, with the same IDs as when it
		// arrived by itself, so nothing is counted twice.
		entries = nil
		for i := range a.Stages {
			entries = append(entries, stageEntries(a, m, i)...)
		}
	}
	if outcome == domain.IntentRefund {
		final = "refunded"
		entries = []*domain.Transaction{
			{ID: reference + ":refund", UserID: a.InitiatorUserID, Type: "refund", Amount: a.RefundTotal(), Description: "Refund: " + m.Title},
		}
	}
	for _, tx := range entries {
		tx.Reference = reference
		if err := u.walletRepo.AddTransactionOnce(ctx, tx); err != nil {
			log.Printf("trustcore %s: recording %s: %v", reference, tx.Type, err)
			return
		}
	}
	if m.EscrowReference == reference { // not a duplicate payment being returned
		for _, from := range []string{"releasing", "refunding", "funded", "disputed"} {
			won, err := u.milestoneRepo.CompareAndSwapStatus(ctx, m.ID, from, final)
			if err != nil {
				log.Printf("trustcore %s: marking milestone %s: %v", reference, final, err)
				return
			}
			if won {
				break
			}
		}
	}
	_, won, err := u.saveCore(ctx, reference, func(a *domain.EscrowAgreement) bool {
		if a.Settled {
			return false
		}
		a.Settled, a.Status = true, "COMPLETED"
		a.MoveError, a.MoveWaiting, a.MoveRetryAt = "", "", nil
		return true
	})
	if err != nil || !won {
		if err != nil {
			log.Printf("trustcore %s: settling: %v", reference, err)
		}
		return
	}
	log.Printf("trustcore %s: %s", reference, final)
	if outcome == domain.IntentRelease && len(a.Stages) > 0 {
		u.notify(ctx, a.CounterpartyUserID, "All stages paid",
			fmt.Sprintf("Every stage of '%s' has now been paid to your bank account, %s in all.", m.Title, formatNaira(a.AmountNaira)), a.ContractID)
		u.notify(ctx, a.InitiatorUserID, "Payment complete",
			fmt.Sprintf("Every stage of '%s' has been paid to the talent.", m.Title), a.ContractID)
		return
	}
	if outcome == domain.IntentRelease {
		u.notify(ctx, a.CounterpartyUserID, "Payout completed",
			fmt.Sprintf("%s for '%s' has arrived in your bank account.", formatNaira(a.AmountNaira), m.Title), a.ContractID)
		u.notify(ctx, a.InitiatorUserID, "Payment complete",
			fmt.Sprintf("The talent has been paid for '%s'.", m.Title), a.ContractID)
		return
	}
	u.notify(ctx, a.InitiatorUserID, "Refund completed",
		fmt.Sprintf("Your refund of %s for '%s' has arrived in your bank account.", formatNaira(a.RefundTotal()), m.Title), a.ContractID)
	if m.EscrowReference == reference {
		u.notify(ctx, a.CounterpartyUserID, "Milestone payment refunded",
			fmt.Sprintf("The payment for '%s' was returned to the client.", m.Title), a.ContractID)
	}
}

func (u *milestoneUsecase) CreateSettlement(ctx context.Context, contractID, disputeID string, amount float64) error {
	contract, err := u.contractRepo.GetByID(ctx, contractID)
	if err != nil {
		return err
	}
	// A fixed ID, so ruling again after a failure can't create a second one.
	id := "d" + alnum(disputeID)
	if existing, err := u.milestoneRepo.GetByID(ctx, id); err == nil {
		if existing.Amount == amount || existing.Status != "accepted" || existing.EscrowReference != "" {
			return nil
		}
		existing.Amount = amount
		_, err := u.milestoneRepo.UpdateIfStatus(ctx, existing, "accepted")
		return err
	}
	others, err := u.milestoneRepo.ListByContract(ctx, contractID)
	if err != nil {
		return err
	}
	if err := u.milestoneRepo.Create(ctx, &domain.Milestone{
		ID: id, ContractID: contractID, Title: "Dispute settlement", Amount: amount, Status: "accepted",
		ProposedBy: contract.ClientID, DisputeID: disputeID, Order: len(others),
	}); err != nil {
		return err
	}
	u.notify(ctx, contract.ClientID, "Payment required",
		fmt.Sprintf("A moderator ruled that the talent gets %s. Your original payment is being refunded in full, so pay this from the contract. You can't start new gigs until you do.", formatNaira(amount)), contractID)
	u.notify(ctx, contract.MusicianID, "Dispute ruled",
		fmt.Sprintf("A moderator awarded you %s. It's sent to your bank as soon as the client pays it.", formatNaira(amount)), contractID)
	return nil
}

func (u *milestoneUsecase) CoreAttention(ctx context.Context) ([]*domain.EscrowAttention, error) {
	stuck, err := u.escrowRepo.ListNeedingAttention(ctx)
	if err != nil {
		return nil, err
	}
	out := []*domain.EscrowAttention{}
	for _, a := range stuck {
		item := &domain.EscrowAttention{
			ReferenceID: a.ReferenceID, ContractID: a.ContractID, Intent: a.Intent, Amount: a.AmountNaira,
			Error: a.MoveError, Held: a.Held, RetryAt: a.MoveRetryAt,
		}
		if a.Intent == domain.IntentRefund {
			item.Amount = a.RefundTotal()
		}
		if m, err := u.milestoneRepo.GetByID(ctx, a.ScopeID); err == nil {
			item.Title = m.Title
		}
		out = append(out, item)
	}
	return out, nil
}

// maxPayPetalFee is the most PayPetal's own fee may take out of an escrowed
// amount. It charged 1.5% on live (₦2.70 of ₦180, 4 Dec 2026); anything more
// than this is treated as a mismatch.
const maxPayPetalFee = 0.02

// feeTaken is how much PayPetal took out of the escrowed amount for its own
// fee, or -1 if the difference isn't that: it only does so when the business
// absorbs its fees (feePayer MERCHANT), and only by a small share.
func feeTaken(expected float64, tc *paypetal.TrustCore) float64 {
	diff := toKobo(expected - tc.Amount)
	switch {
	case sameAmount(tc.Amount, expected):
		return 0
	case tc.FeePayer == "MERCHANT" && diff > 0 && diff <= toKobo(expected*maxPayPetalFee)+settlementEpsilon:
		return diff
	}
	return -1
}

// coreMismatch says how PayPetal's agreement differs from our record, or "".
// Once a payment is confirmed our record holds what PayPetal escrowed, so
// from then on the amounts must match exactly.
func coreMismatch(a *domain.EscrowAgreement, tc *paypetal.TrustCore) string {
	expected := a.AmountNaira
	if (a.Status == "PENDING" && feeTaken(a.AmountNaira, tc) > 0) || a.StagesReleased() {
		// PayPetal may count paid-out stages out of what it reports holding.
		expected = tc.Amount
	}
	switch {
	case !sameAmount(tc.Amount, expected) || !sameAmount(tc.MerchantCharge, a.PlatformFeeNaira):
		return fmt.Sprintf("PayPetal has %s plus a %s fee, not %s plus %s. Check %s in the PayPetal dashboard.",
			formatNaira(tc.Amount), formatNaira(tc.MerchantCharge), formatNaira(a.AmountNaira), formatNaira(a.PlatformFeeNaira), a.ReferenceID)
	case tc.CustomerID != a.CounterpartyCustomerID || tc.PayerID != a.InitiatorCustomerID:
		return fmt.Sprintf("PayPetal has a different client or talent. Check %s in the PayPetal dashboard.", a.ReferenceID)
	}
	return ""
}

func sameAmount(a, b float64) bool { return math.Abs(a-b) < settlementEpsilon/2 }

// outcomeUnknown reports whether a call may have gone through even though it
// returned an error: no answer at all, or a server error.
func outcomeUnknown(err error) bool {
	var apiErr *paypetal.APIError
	return err != nil && (!errors.As(err, &apiErr) || apiErr.HTTPStatus >= http.StatusInternalServerError)
}

// delayCore records why the money hasn't moved and when to try next: after
// the usual gap, or longer if PayPetal asked us to wait.
func (u *milestoneUsecase) delayCore(ctx context.Context, a *domain.EscrowAgreement, payee *domain.User, waiting, msg string, cause error) {
	log.Printf("trustcore %s: %s (%v)", a.ReferenceID, msg, cause)
	var wait time.Duration
	var apiErr *paypetal.APIError
	if errors.As(cause, &apiErr) {
		wait = apiErr.RetryAfter
	}
	_, _, _ = u.saveCore(ctx, a.ReferenceID, func(a *domain.EscrowAgreement) bool {
		a.MoveFailures++
		at := time.Now().Add(max(retryGap(a.MoveFailures), wait))
		a.MoveError, a.MoveWaiting, a.MoveRetryAt, a.MoveAccountSeen = msg, waiting, &at, time.Time{}
		if payee.PayoutAccount != nil {
			a.MoveAccountSeen = payee.PayoutAccount.LinkedAt
		}
		return true
	})
}

func (u *milestoneUsecase) holdCore(ctx context.Context, reference, problem string) {
	if _, saved, _ := u.saveCore(ctx, reference, func(a *domain.EscrowAgreement) bool {
		changed := !a.Held || a.MoveError != problem
		a.Held, a.MoveError = true, problem
		return changed
	}); saved {
		log.Printf("trustcore %s: HELD: %s", reference, problem)
	}
}

func (u *milestoneUsecase) noteCore(ctx context.Context, reference, msg string) {
	_, _, _ = u.saveCore(ctx, reference, func(a *domain.EscrowAgreement) bool {
		changed := a.MoveError != msg
		a.MoveError = msg
		return changed
	})
}

// retryGaps is the wait after each failure in a row; the last one repeats
// for as long as it takes.
var retryGaps = []time.Duration{time.Minute, 5 * time.Minute, 15 * time.Minute, 30 * time.Minute, time.Hour, 3 * time.Hour}

func retryGap(failures int) time.Duration {
	if failures < 1 {
		failures = 1
	}
	if failures > len(retryGaps) {
		failures = len(retryGaps)
	}
	return retryGaps[failures-1]
}

func ready(at *time.Time) bool { return at == nil || !time.Now().Before(*at) }

func inFlight(status string) bool { return status == "PENDING" || status == "PROCESSING" }

func apiMessage(err error) string {
	var apiErr *paypetal.APIError
	if errors.As(err, &apiErr) && apiErr.Message != "" {
		return apiErr.Message
	}
	return err.Error()
}
