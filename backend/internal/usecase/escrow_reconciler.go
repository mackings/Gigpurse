package usecase

import (
	"context"
	"sync"
	"time"

	"gigpurse/internal/domain"
)

// StartEscrowReconciler is the actual safety net behind payment confirmation:
// PayPetal's webhooks are best-effort, and a user's browser can't be relied on
// to stay open. It re-checks every locally-PENDING payment against PayPetal,
// settles releases whose outcome wasn't known at the time, and moves
// TrustCore releases and refunds, and automatic payouts, on.
func StartEscrowReconciler(ctx context.Context, escrowRepo domain.EscrowAgreementRepository, milestoneUC domain.MilestoneUsecase, payoutUC domain.PayoutUsecase, checkInterval time.Duration) {
	ticker := time.NewTicker(checkInterval)
	go func() {
		defer ticker.Stop()
		for {
			select {
			case <-ctx.Done():
				return
			case <-ticker.C:
				reconcilePendingEscrow(ctx, escrowRepo, milestoneUC)
				milestoneUC.ReconcileVault(ctx)
				milestoneUC.ReconcileCore(ctx)
				payoutUC.ProcessAuto(ctx)
			}
		}
	}()
}

func reconcilePendingEscrow(ctx context.Context, escrowRepo domain.EscrowAgreementRepository, milestoneUC domain.MilestoneUsecase) {
	pending, err := escrowRepo.ListPending(ctx)
	if err != nil {
		return
	}
	for _, a := range pending {
		// An error just means it isn't paid yet.
		if a.IsVault() || (a.IsCore() && unpaidPolls.due(a.ReferenceID, a.CreatedAt)) {
			_, _ = milestoneUC.FinalizeFund(ctx, a.ReferenceID)
		}
	}
}

var unpaidPolls pollTimes

// pollTimes spaces out checks on payments nothing has happened to for a
// while, such as abandoned checkouts. PayPetal allows 100 requests a minute,
// and checking them all every pass would leave no room for live ones. The
// webhook and the client's own page still check straight away.
type pollTimes struct {
	mu   sync.Mutex
	last map[string]time.Time
}

func (p *pollTimes) due(reference string, since time.Time) bool {
	var gap time.Duration
	switch age := time.Since(since); {
	case age > 24*time.Hour:
		gap = time.Hour
	case age > time.Hour:
		gap = 5 * time.Minute
	}
	p.mu.Lock()
	defer p.mu.Unlock()
	if time.Since(p.last[reference]) < gap {
		return false
	}
	if p.last == nil {
		p.last = map[string]time.Time{}
	}
	p.last[reference] = time.Now()
	return true
}
