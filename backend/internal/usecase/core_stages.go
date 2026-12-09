package usecase

import (
	"context"
	"errors"
	"fmt"
	"log"
	"math"
	"strings"

	"gigpurse/internal/domain"
	"gigpurse/internal/paypetal"
)

// Staged payments: the client splits a payment into stages before paying,
// pays once, and releases the stages one at a time, in order. PayPetal holds
// them as milestones of one TrustCore agreement.
//
// The client's say-so is recorded first (StagesWanted: how many stages they've
// released so far), then moveStages makes PayPetal match it, retrying a stage
// whose bank transfer fails, the same way a whole payment's release is seen
// through. Once anything has been paid out PayPetal won't refund the rest, so
// neither does GigPurse: what's left can only be released to the talent.

// intentStage is the code a client enters to release the next stage.
const intentStage = "stage"

const maxStages = 10

var errStagesFixed = errors.New("the checkout for this payment has already been opened, so its stages can't change now")

// SetStages splits an agreed, unpaid payment into stages, or with none, back
// into one payment. Only the client, and only before a checkout is opened,
// because PayPetal fixes the stages when the agreement is created.
func (u *milestoneUsecase) SetStages(ctx context.Context, contractID, milestoneID, userID string, stages []domain.PaymentStage) (*domain.Milestone, error) {
	contract, m, _, err := u.loadForTransition(ctx, contractID, milestoneID, userID)
	if err != nil {
		return nil, err
	}
	switch {
	case userID != contract.ClientID:
		return nil, errors.New("unauthorized: only the client can split a payment into stages")
	case m.DisputeID != "":
		return nil, errors.New("a dispute settlement is paid all at once")
	case m.Status != "accepted":
		return nil, fmt.Errorf("only a payment that's agreed and not yet paid can be split (this one is %s)", m.Status)
	case m.EscrowReference != "":
		return nil, errStagesFixed
	}
	if _, err := u.escrowRepo.GetByReference(ctx, coreRef(m.ID)); err == nil {
		return nil, errStagesFixed
	}
	clean, err := cleanStages(stages, m.Amount)
	if err != nil {
		return nil, err
	}
	m.Stages = clean
	saved, err := u.milestoneRepo.UpdateIfStatus(ctx, m, "accepted")
	if err != nil {
		return nil, err
	}
	if !saved {
		return nil, errors.New("this payment just changed — refresh the page")
	}
	if len(clean) > 0 {
		parts := make([]string, len(clean))
		for i, s := range clean {
			parts[i] = fmt.Sprintf("%s %s", s.Title, formatNaira(s.Amount))
		}
		u.notify(ctx, contract.MusicianID, "Payment split into stages",
			fmt.Sprintf("The client will pay '%s' into escrow once, then release it in %d stages: %s.", m.Title, len(clean), strings.Join(parts, ", ")), contractID)
	}
	return m, nil
}

func cleanStages(in []domain.PaymentStage, total float64) ([]domain.PaymentStage, error) {
	if len(in) == 0 {
		return nil, nil
	}
	if len(in) == 1 {
		return nil, errors.New("split it into at least 2 stages, or keep it as one payment")
	}
	if len(in) > maxStages {
		return nil, fmt.Errorf("a payment can have at most %d stages", maxStages)
	}
	out := make([]domain.PaymentStage, len(in))
	sum := 0.0
	for i, s := range in {
		title := strings.Join(strings.Fields(s.Title), " ")
		switch {
		case title == "":
			return nil, fmt.Errorf("stage %d needs a name", i+1)
		case len([]rune(title)) > 80:
			return nil, fmt.Errorf("stage %d's name is too long", i+1)
		case s.Amount < 1 || math.IsNaN(s.Amount) || math.IsInf(s.Amount, 0):
			return nil, fmt.Errorf("stage %d needs an amount of at least ₦1", i+1)
		}
		amount := toKobo(s.Amount)
		out[i] = domain.PaymentStage{Title: title, Amount: amount}
		sum += amount
	}
	if math.Abs(toKobo(sum)-toKobo(total)) >= 0.005 {
		return nil, fmt.Errorf("the stages add up to %s, but the agreed price is %s", formatNaira(sum), formatNaira(total))
	}
	return out, nil
}

// escrowStages is what PayPetal holds for each stage: the talent's share of
// it. The last takes whatever rounding left, so they add up exactly to the
// escrowed amount, as PayPetal requires.
func escrowStages(stages []domain.PaymentStage, escrowed float64) []domain.EscrowStage {
	out := make([]domain.EscrowStage, len(stages))
	sum := 0.0
	for i, s := range stages {
		share := toKobo(TalentTakeHome(s.Amount))
		if i == len(stages)-1 {
			share = toKobo(escrowed - sum)
		}
		sum += share
		out[i] = domain.EscrowStage{Title: s.Title, Amount: share, Status: "PENDING"}
	}
	return out
}

// stageAmount is what the talent gets for stage i. The last stage gets what's
// left: if PayPetal took its fee out of the escrow, that's less than the
// amount the stage was created with, and PayPetal can't send the full stage.
func stageAmount(a *domain.EscrowAgreement, i int) float64 {
	if i < len(a.Stages)-1 {
		return a.Stages[i].Amount
	}
	left := a.AmountNaira
	for j := 0; j < i; j++ {
		left -= a.Stages[j].Amount
	}
	return toKobo(left)
}

// lastStageShort reports whether stage i is the last one and PayPetal holds
// less than its full amount, so it has to be sent with "complete" (everything
// still held) instead of releasing the stage itself.
func lastStageShort(a *domain.EscrowAgreement, i int) bool {
	return i == len(a.Stages)-1 && stageAmount(a, i) < a.Stages[i].Amount-0.005
}

// nextStage is the first stage not yet paid out.
func nextStage(a *domain.EscrowAgreement) (int, error) {
	for i, s := range a.Stages {
		switch {
		case s.Status == "COMPLETED":
			continue
		case i < a.StagesWanted:
			return 0, fmt.Errorf("'%s' is still on its way to the talent's bank — release the next stage once it arrives", s.Title)
		}
		return i, nil
	}
	return 0, errors.New("every stage of this payment has been released")
}

// unreleased is what's still held for the talent: everything, less any stages
// already paid out.
func unreleased(a *domain.EscrowAgreement) float64 {
	left := a.AmountNaira
	for _, s := range a.Stages {
		if s.Status == "COMPLETED" {
			left -= s.Amount
		}
	}
	return toKobo(left)
}

// SendStageReleaseCode emails the client a code for the next stage.
func (u *milestoneUsecase) SendStageReleaseCode(ctx context.Context, contractID, milestoneID, userID string) error {
	_, m, _, err := u.loadForTransition(ctx, contractID, milestoneID, userID)
	if err != nil {
		return err
	}
	if m.EscrowReference == "" {
		return fmt.Errorf("this milestone is %s", m.Status)
	}
	return u.requestCode(ctx, userID, m.EscrowReference, intentStage)
}

// stageCodeAction is what a stage code does, for the email.
func stageCodeAction(a *domain.EscrowAgreement) (string, error) {
	if len(a.Stages) == 0 {
		return "", errors.New("this payment isn't split into stages")
	}
	i, err := nextStage(a)
	if err != nil {
		return "", err
	}
	return fmt.Sprintf("release %s to the talent for stage %d of %d, '%s'", formatNaira(stageAmount(a, i)), i+1, len(a.Stages), a.Stages[i].Title), nil
}

// ReleaseStage sends the next stage to the talent, with the client's code.
func (u *milestoneUsecase) ReleaseStage(ctx context.Context, contractID, milestoneID, userID, code string) (*domain.Milestone, error) {
	_, loaded, _, err := u.loadForTransition(ctx, contractID, milestoneID, userID)
	if err != nil {
		return nil, err
	}
	if loaded.EscrowReference == "" {
		return nil, fmt.Errorf("this milestone is %s", loaded.Status)
	}
	a, m, err := u.payerAgreementFor(ctx, userID, loaded.EscrowReference)
	if err != nil {
		return nil, err
	}
	if !a.IsCore() {
		return nil, errLegacyPayment
	}
	if len(a.Stages) == 0 {
		return nil, errors.New("this payment isn't split into stages — release it as a whole")
	}
	if err := coreActionable(a, m); err != nil {
		return nil, err
	}
	i, err := nextStage(a)
	if err != nil {
		return nil, err
	}
	if err := u.useCode(ctx, codeID(a.ReferenceID, intentStage), code); err != nil {
		return nil, err
	}
	if _, _, err := u.saveCore(ctx, a.ReferenceID, func(a *domain.EscrowAgreement) bool {
		if a.Settled || a.Intent != "" || a.StagesWanted > i {
			return false
		}
		a.StagesWanted, a.StagesMoving = i+1, true
		a.MoveError, a.MoveRetryAt, a.MoveFailures = "", nil, 0
		return true
	}); err != nil {
		return nil, fmt.Errorf("couldn't record that, so nothing has moved: %w", err)
	}
	u.moveCore(ctx, a.ReferenceID)
	return u.milestoneRepo.GetByID(ctx, m.ID)
}

// moveStages brings PayPetal's stages in line with what the client has
// released: it records each one that has arrived, starts (or retries) the
// ones asked for, and settles the payment once every stage is paid. Runs
// inside moveCore, so only one at a time per payment.
func (u *milestoneUsecase) moveStages(ctx context.Context, a *domain.EscrowAgreement, payoutStatus string) {
	reference := a.ReferenceID
	remote, err := u.client.ListTrustCoreMilestones(ctx, reference)
	if err != nil {
		log.Printf("trustcore %s: listing stages: %v", reference, err)
		return
	}
	if len(remote) != len(a.Stages) {
		u.holdCore(ctx, reference, fmt.Sprintf("PayPetal has %d stages for this payment, GigPurse expected %d. Check %s in the PayPetal dashboard.", len(remote), len(a.Stages), reference))
		return
	}
	a, _, err = u.saveCore(ctx, reference, func(a *domain.EscrowAgreement) bool {
		stages, changed := append([]domain.EscrowStage(nil), a.Stages...), false
		for i, r := range remote {
			s := &stages[i]
			if s.PayPetalID != r.ID || s.Status != r.Status || (r.Amount > 0 && !sameAmount(s.Amount, r.Amount)) {
				s.PayPetalID, s.Status, changed = r.ID, r.Status, true
				if r.Amount > 0 {
					s.Amount = r.Amount // what PayPetal holds is what gets paid
				}
			}
		}
		a.Stages = stages
		return changed
	})
	if err != nil {
		log.Printf("trustcore %s: saving stages: %v", reference, err)
		return
	}
	m, err := u.milestoneRepo.GetByID(ctx, a.ScopeID)
	if err != nil {
		return
	}

	// Record and announce each stage that has arrived.
	for i, s := range a.Stages {
		if s.Status != "COMPLETED" || s.Recorded {
			continue
		}
		if !u.recordStage(ctx, a, m, i) {
			return
		}
		if _, won, _ := u.saveCore(ctx, reference, func(a *domain.EscrowAgreement) bool {
			if a.Stages[i].Recorded {
				return false
			}
			stages := append([]domain.EscrowStage(nil), a.Stages...)
			stages[i].Recorded = true
			a.Stages = stages
			return true
		}); won {
			u.notify(ctx, a.CounterpartyUserID, "Payout completed",
				fmt.Sprintf("%s for stage %d of '%s' (%s) has arrived in your bank account.", formatNaira(stageAmount(a, i)), i+1, m.Title, s.Title), a.ContractID)
		}
	}

	allPaid := true
	for _, s := range a.Stages {
		allPaid = allPaid && s.Status == "COMPLETED"
	}
	if allPaid {
		if fresh, err := u.escrowRepo.GetByReference(ctx, reference); err == nil {
			u.settleCore(ctx, fresh, domain.IntentRelease)
		}
		return
	}

	// Start the stages the client has released that PayPetal hasn't sent,
	// unless it has already paid out everything.
	if payoutStatus == "COMPLETED" {
		return
	}
	for i := 0; i < a.StagesWanted && i < len(a.Stages); i++ {
		s := a.Stages[i]
		switch s.Status {
		case "COMPLETED", "PROCESSING":
			continue
		case "PENDING", "FAILED":
		default:
			u.noteCore(ctx, reference, fmt.Sprintf("PayPetal reports stage %d as %q, which GigPurse doesn't know.", i+1, s.Status))
			return
		}
		if !ready(a.MoveRetryAt) {
			return
		}
		if lastStageShort(a, i) {
			// PayPetal can't debit the full stage, so the rest goes as one
			// payout. moveCore settles it once PayPetal says it arrived.
			if !inFlight(payoutStatus) {
				u.completeRest(ctx, a, m, i)
			}
			return
		}
		if u.startStage(ctx, a, m, i) {
			// It landed at once (a wallet payout): record it, and start the
			// next one asked for.
			if fresh, err := u.escrowRepo.GetByReference(ctx, reference); err == nil {
				u.moveStages(ctx, fresh, payoutStatus)
			}
		}
		return // stages go in order: the next one waits for this
	}
	moving := false
	for i := 0; i < a.StagesWanted && i < len(a.Stages); i++ {
		moving = moving || a.Stages[i].Status != "COMPLETED"
	}
	if !moving && a.StagesMoving {
		_, _, _ = u.saveCore(ctx, reference, func(a *domain.EscrowAgreement) bool {
			a.StagesMoving = false
			return true
		})
	}
}

// startStage asks PayPetal to send stage i, and reports whether it has
// already arrived.
func (u *milestoneUsecase) startStage(ctx context.Context, a *domain.EscrowAgreement, m *domain.Milestone, i int) bool {
	reference, s := a.ReferenceID, a.Stages[i]
	payee, err := u.userRepo.GetByID(ctx, a.CounterpartyUserID)
	if err != nil {
		return false
	}
	retrying := s.Status == "FAILED"
	res, err := u.client.ReleaseTrustCoreMilestone(ctx, reference, s.PayPetalID)
	return u.stageStarted(ctx, a, m, i, payee, retrying, res, err)
}

// completeRest sends everything PayPetal still holds, for the last stage.
func (u *milestoneUsecase) completeRest(ctx context.Context, a *domain.EscrowAgreement, m *domain.Milestone, i int) {
	payee, err := u.userRepo.GetByID(ctx, a.CounterpartyUserID)
	if err != nil {
		return
	}
	err = u.client.CompleteTrustCore(ctx, a.ReferenceID)
	if paypetal.IsCode(err, "payout_in_progress") {
		err = nil
	}
	u.stageStarted(ctx, a, m, i, payee, a.MoveFailures > 0, nil, err)
}

// stageStarted records the outcome of asking PayPetal to send stage i, and
// reports whether it has already arrived.
func (u *milestoneUsecase) stageStarted(ctx context.Context, a *domain.EscrowAgreement, m *domain.Milestone, i int, payee *domain.User, retrying bool, res *paypetal.TrustCoreMilestone, err error) bool {
	reference, s := a.ReferenceID, a.Stages[i]
	status := ""
	switch {
	case err == nil && res != nil:
		status = res.Status
	case err == nil:
	case paypetal.IsCode(err, "milestone_release_in_progress"):
		status = "PROCESSING"
	case paypetal.IsCode(err, "milestone_already_released"):
		status = "COMPLETED"
	case outcomeUnknown(err):
		u.delayCore(ctx, a, payee, "", "PayPetal didn't answer clearly. GigPurse checks what happened before trying again.", err)
		return false
	default:
		u.delayCore(ctx, a, payee, "", fmt.Sprintf("PayPetal didn't send stage %d: %s. GigPurse is trying again automatically.", i+1, apiMessage(err)), err)
		return false
	}
	log.Printf("trustcore %s: stage %d release started (%s)", reference, i+1, status)
	_, won, _ := u.saveCore(ctx, reference, func(a *domain.EscrowAgreement) bool {
		stages := append([]domain.EscrowStage(nil), a.Stages...)
		first := !stages[i].Started
		if status != "" {
			stages[i].Status = status
		}
		stages[i].Started = true
		a.Stages = stages
		a.MoveError, a.MoveRetryAt = "", nil
		if !retrying {
			a.MoveFailures = 0
		}
		return first || status != ""
	})
	if won && !s.Started {
		u.notify(ctx, a.CounterpartyUserID, "Payout started",
			fmt.Sprintf("%s for stage %d of '%s' (%s) is on its way to your bank account. We'll tell you when it arrives.", formatNaira(stageAmount(a, i)), i+1, m.Title, s.Title), a.ContractID)
	}
	return status == "COMPLETED"
}

// recordStage adds a stage's arrival to both wallets. Safe to repeat.
func (u *milestoneUsecase) recordStage(ctx context.Context, a *domain.EscrowAgreement, m *domain.Milestone, i int) bool {
	for _, tx := range stageEntries(a, m, i) {
		if err := u.walletRepo.AddTransactionOnce(ctx, tx); err != nil {
			log.Printf("trustcore %s: recording stage %d: %v", a.ReferenceID, i+1, err)
			return false
		}
	}
	return true
}

func stageEntries(a *domain.EscrowAgreement, m *domain.Milestone, i int) []*domain.Transaction {
	s, id, amount := a.Stages[i], fmt.Sprintf("%s:stage%d", a.ReferenceID, i+1), stageAmount(a, i)
	label := fmt.Sprintf("%s, stage %d: %s", m.Title, i+1, s.Title)
	return []*domain.Transaction{
		{ID: id + ":escrow_release", UserID: a.InitiatorUserID, Type: "escrow_release", Amount: amount, Description: "Payment released: " + label, Reference: a.ReferenceID},
		{ID: id + ":payment_received", UserID: a.CounterpartyUserID, Type: "payment_received", Amount: amount, Description: "Payment received: " + label, Reference: a.ReferenceID},
	}
}

// stageView is how a stage is shown: "held", "releasing", "released",
// "failed" (being retried) or "refunded".
func stageView(a *domain.EscrowAgreement, i int) string {
	switch s := a.Stages[i]; {
	case s.Status == "COMPLETED":
		return "released"
	case s.Status == "PROCESSING" || (s.Status == "PENDING" && i < a.StagesWanted):
		return "releasing"
	case s.Status == "FAILED":
		return "failed"
	case s.Status == "REFUNDED":
		return "refunded"
	}
	return "held"
}

// showStages fills in where each stage of a listed payment is, and whether
// it can still be split.
func (u *milestoneUsecase) showStages(ctx context.Context, m *domain.Milestone) {
	if m.Status == "accepted" && m.EscrowReference == "" && m.DisputeID == "" {
		if _, err := u.escrowRepo.GetByReference(ctx, coreRef(m.ID)); err != nil {
			m.CanSplit = true
		}
	}
	if len(m.Stages) == 0 {
		return
	}
	var a *domain.EscrowAgreement
	if m.EscrowReference != "" {
		a, _ = u.escrowRepo.GetByReference(ctx, m.EscrowReference)
	}
	for i := range m.Stages {
		s := &m.Stages[i]
		s.Paid = toKobo(TalentTakeHome(s.Amount))
		switch {
		case m.Status == "released":
			s.Status = "released"
		case m.Status == "refunded":
			s.Status = "refunded"
		case a != nil && a.Status != "PENDING" && i < len(a.Stages):
			s.Status, s.Paid = stageView(a, i), stageAmount(a, i)
		}
	}
}
