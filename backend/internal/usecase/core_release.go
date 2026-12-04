package usecase

import (
	"context"
	"errors"
	"fmt"
	"time"

	"gigpurse/internal/domain"
)

// The client's side of releasing and refunding: asking for the code, using
// it, and the reminders when they leave a release request unanswered.

// ErrReleaseCodeRequired means the client has to enter the 6-digit code
// GigPurse emailed them before this money can be released or refunded.
// Exported so handlers can answer "release_code_required".
var ErrReleaseCodeRequired = errors.New("this payment needs the 6-digit code emailed to the client before it can be released")

// errLegacyPayment is a payment made through an earlier system (TrustVault, or
// TrustCore before it had a provider). Those are history: nothing acts on them.
var errLegacyPayment = errors.New("this payment was made on an older system — contact support")

const (
	// nudgeReleaseAfter is how long a client gets after a release request
	// before reminders start; nudgeEvery is how often they repeat.
	nudgeReleaseAfter = 48 * time.Hour
	nudgeEvery        = 24 * time.Hour
)

// SendReleaseCode emails the client a code that refunds this payment.
func (u *milestoneUsecase) SendReleaseCode(ctx context.Context, userID, referenceID string) error {
	return u.requestCode(ctx, userID, referenceID, domain.IntentRefund)
}

// SendMilestoneReleaseCode emails the client a code that releases this
// milestone to the talent.
func (u *milestoneUsecase) SendMilestoneReleaseCode(ctx context.Context, contractID, milestoneID, userID string) error {
	_, milestone, _, err := u.loadForTransition(ctx, contractID, milestoneID, userID)
	if err != nil {
		return err
	}
	return u.requestCode(ctx, userID, milestone.EscrowReference, domain.IntentRelease)
}

func (u *milestoneUsecase) requestCode(ctx context.Context, userID, referenceID, intent string) error {
	agreement, milestone, err := u.payerAgreementFor(ctx, userID, referenceID)
	if err != nil {
		return err
	}
	if !agreement.IsCore() {
		return errLegacyPayment
	}
	return u.sendCode(ctx, agreement, milestone, intent)
}

// Release sends a funded milestone to the talent, with the client's code. It
// comes back "releasing": see moveCore.
func (u *milestoneUsecase) Release(ctx context.Context, contractID, milestoneID, userID, code string) (*domain.Milestone, error) {
	_, loaded, _, err := u.loadForTransition(ctx, contractID, milestoneID, userID)
	if err != nil {
		return nil, err
	}
	if loaded.EscrowReference == "" {
		return nil, fmt.Errorf("this milestone is %s", loaded.Status)
	}
	agreement, milestone, err := u.payerAgreementFor(ctx, userID, loaded.EscrowReference)
	if err != nil {
		return nil, err
	}
	if !agreement.IsCore() {
		return nil, errLegacyPayment
	}
	return u.clientMoveCore(ctx, agreement, milestone, domain.IntentRelease, code)
}

// StartReleaseNudgeScanner runs for the lifetime of ctx, reminding clients
// about release requests they've left unanswered.
func (u *milestoneUsecase) StartReleaseNudgeScanner(ctx context.Context, checkInterval time.Duration) {
	ticker := time.NewTicker(checkInterval)
	go func() {
		defer ticker.Stop()
		for {
			select {
			case <-ctx.Done():
				return
			case <-ticker.C:
				u.nudgeOverdueReleases(ctx)
			}
		}
	}()
}

func (u *milestoneUsecase) nudgeOverdueReleases(ctx context.Context) {
	funded, err := u.milestoneRepo.ListByStatus(ctx, "funded")
	if err != nil {
		return
	}
	for _, m := range funded {
		if m.EscrowProvider != domain.ProviderCore || m.ReleaseRequestedAt == nil || time.Since(*m.ReleaseRequestedAt) < nudgeReleaseAfter {
			continue
		}
		if contract, err := u.contractRepo.GetByID(ctx, m.ContractID); err == nil {
			u.nudgeRelease(ctx, contract, m)
		}
	}
}

// nudgeRelease: only the client can release money that isn't under dispute, so
// all the system can do is keep asking them and tell the talent how to
// escalate.
func (u *milestoneUsecase) nudgeRelease(ctx context.Context, contract *domain.Contract, m *domain.Milestone) {
	now := time.Now()
	if m.ReleaseNudgedAt != nil && now.Sub(*m.ReleaseNudgedAt) < nudgeEvery {
		return
	}
	first := m.ReleaseNudgedAt == nil
	m.ReleaseNudgedAt = &now
	if saved, err := u.milestoneRepo.UpdateIfStatus(ctx, m, "funded"); err != nil || !saved {
		return
	}
	u.notify(ctx, contract.ClientID, "Please release this payment",
		fmt.Sprintf("The talent asked for '%s' over 48 hours ago. Release it with the code GigPurse emails you, or open a dispute.", m.Title), contract.ID)
	if first {
		u.notify(ctx, contract.MusicianID, "The client hasn't released your payment",
			fmt.Sprintf("It's been 48 hours since you asked for '%s'. We've reminded the client. You can open a dispute and a moderator will step in.", m.Title), contract.ID)
	}
}

// CorePayments lists the latest TrustCore payments for admins, newest first,
// with where each one is.
func (u *milestoneUsecase) CorePayments(ctx context.Context, limit int) ([]*domain.EscrowPayment, error) {
	if limit <= 0 || limit > 200 {
		limit = 50
	}
	recent, err := u.escrowRepo.ListRecentCore(ctx, limit)
	if err != nil {
		return nil, err
	}
	names := map[string]string{}
	name := func(id string) string {
		if n, ok := names[id]; ok {
			return n
		}
		n := ""
		if user, err := u.userRepo.GetByID(ctx, id); err == nil {
			n = user.Name
		}
		names[id] = n
		return n
	}
	out := []*domain.EscrowPayment{}
	for _, a := range recent {
		p := &domain.EscrowPayment{
			ReferenceID: a.ReferenceID, ContractID: a.ContractID,
			ClientName: name(a.InitiatorUserID), TalentName: name(a.CounterpartyUserID),
			ClientPaid: a.AmountNaira + a.PayPetalFeeNaira + a.PlatformFeeNaira, TalentAmount: a.AmountNaira,
			GigPurseFee: a.PlatformFeeNaira, PayPetalFee: a.PayPetalFeeNaira,
			Problem: a.MoveError, NeedsChecking: a.Held, CreatedAt: a.CreatedAt, LastChangedAt: a.UpdatedAt,
		}
		if m, err := u.milestoneRepo.GetByID(ctx, a.ScopeID); err == nil {
			p.Title = m.Title
		}
		switch {
		case a.Status == "PENDING":
			p.Stage = "awaiting_payment"
		case a.Settled && a.RefundStatus == "COMPLETED":
			p.Stage = "refunded"
		case a.Settled:
			p.Stage = "released"
		case a.Intent == domain.IntentRelease:
			p.Stage = "releasing"
		case a.Intent == domain.IntentRefund:
			p.Stage = "refunding"
		default:
			p.Stage = "held"
		}
		out = append(out, p)
	}
	return out, nil
}
