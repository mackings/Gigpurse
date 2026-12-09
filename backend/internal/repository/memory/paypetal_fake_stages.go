package memory

import (
	"context"
	"fmt"

	"gigpurse/internal/paypetal"
)

// Stages of a TrustCore agreement, released one at a time in order, as
// PayPetal documents them.

// stages lists a paid agreement's stages, made from the checkout it was paid
// through.
func (f *PayPetalFake) stages(reference string) []paypetal.TrustCoreMilestone {
	if f.stageState == nil {
		f.stageState = map[string][]paypetal.TrustCoreMilestone{}
	}
	if s, ok := f.stageState[reference]; ok {
		return s
	}
	c, ok := f.checkouts[reference]
	if !ok || f.trustcores[reference] == nil {
		return nil
	}
	var out []paypetal.TrustCoreMilestone
	for i, m := range c.in.Milestones {
		out = append(out, paypetal.TrustCoreMilestone{
			ID: fmt.Sprintf("%s-stage-%d", reference, i+1), Description: m.Description, Amount: naira(m.Amount), Sequence: i + 1, Status: "PENDING",
		})
	}
	f.stageState[reference] = out
	return out
}

func (f *PayPetalFake) ListTrustCoreMilestones(ctx context.Context, reference string) ([]paypetal.TrustCoreMilestone, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	if f.PayoutDown {
		return nil, fmt.Errorf("paypetal: request failed: timeout")
	}
	if _, err := f.trustcore(reference); err != nil {
		return nil, paypetal.ErrNotFound
	}
	return append([]paypetal.TrustCoreMilestone(nil), f.stages(reference)...), nil
}

func (f *PayPetalFake) ReleaseTrustCoreMilestone(ctx context.Context, reference, milestoneID string) (*paypetal.TrustCoreMilestone, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	t, err := f.trustcore(reference)
	if err != nil {
		return nil, err
	}
	if t.state.RefundStatus != "NONE" && t.state.RefundStatus != "FAILED" {
		return nil, &paypetal.APIError{HTTPStatus: 400, Code: "already_refunded", Message: "This agreement has been refunded."}
	}
	stages := f.stages(reference)
	for i := range stages {
		s := &stages[i]
		if s.ID != milestoneID {
			if s.Status != "COMPLETED" {
				return nil, &paypetal.APIError{HTTPStatus: 400, Code: "milestone_out_of_order", Message: "Milestones must be released in order."}
			}
			continue
		}
		switch s.Status {
		case "COMPLETED":
			return nil, &paypetal.APIError{HTTPStatus: 400, Code: "milestone_already_released", Message: "This milestone has already been released."}
		case "PROCESSING":
			return nil, &paypetal.APIError{HTTPStatus: 400, Code: "milestone_release_in_progress", Message: "A release for this milestone is already in progress."}
		}
		if f.linked[t.state.CustomerID] == "" {
			return nil, &paypetal.APIError{HTTPStatus: 400, Code: "missing_payout_account", Message: "The receiver does not have a payout account."}
		}
		// What live PayPetal says when it took its fee out of the escrow and a
		// stage is now more than what's left.
		held := t.state.Amount
		for _, done := range stages {
			if done.Status == "COMPLETED" {
				held -= done.Amount
			}
		}
		if s.Amount > held+0.001 {
			return nil, &paypetal.APIError{HTTPStatus: 400, Message: "Unable to debit TrustCore wallet. Contact support."}
		}
		if err := f.move(func() {
			f.StageReleases++
			s.Status = "PROCESSING"
		}); err != nil {
			return nil, err
		}
		out := *s
		return &out, nil
	}
	return nil, &paypetal.APIError{HTTPStatus: 404, Code: "milestone_not_found", Message: "No milestone found on this agreement."}
}

// SettleStage finishes the bank transfer for stage seq (from 1), as COMPLETED
// or FAILED. The last stage arriving completes the agreement.
func (f *PayPetalFake) SettleStage(reference string, seq int, outcome string) {
	f.mu.Lock()
	defer f.mu.Unlock()
	stages := f.stages(reference)
	stages[seq-1].Status = outcome
	for _, s := range stages {
		if s.Status != "COMPLETED" {
			return
		}
	}
	t := f.trustcores[reference]
	t.state.Status, t.state.PayoutStatus = "COMPLETED", "COMPLETED"
}

// StageStatus is where PayPetal says stage seq (from 1) is.
func (f *PayPetalFake) StageStatus(reference string, seq int) string {
	f.mu.Lock()
	defer f.mu.Unlock()
	return f.stages(reference)[seq-1].Status
}
