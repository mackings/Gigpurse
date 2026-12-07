package usecase

import (
	"context"
	"fmt"
	"time"

	"gigpurse/internal/domain"
)

// Hiring someone, from a job or a booking, makes the contract and its first
// payment together: the price both sides agreed, ready for the client to pay
// straight away. Nothing else is needed before the money goes into escrow.

// hirePaymentTitle names the first payment on every hire.
const hirePaymentTitle = "Agreed price"

// startHire creates the contract and its first payment, already agreed, and
// links them. proposedBy is whoever named the price.
func startHire(ctx context.Context, contracts domain.ContractRepository, milestones domain.MilestoneRepository,
	contract *domain.Contract, proposedBy string) error {
	now := time.Now()
	contract.Status, contract.CreatedAt, contract.UpdatedAt = "active", now, now
	if err := contracts.Create(ctx, contract); err != nil {
		return fmt.Errorf("failed to create contract: %w", err)
	}
	m := &domain.Milestone{
		ContractID: contract.ID,
		Title:      hirePaymentTitle,
		Amount:     contract.Price,
		Status:     "accepted",
		ProposedBy: proposedBy,
		History: []domain.MilestoneNegotiationEntry{
			{ProposedBy: proposedBy, Title: hirePaymentTitle, Amount: contract.Price, CreatedAt: now},
		},
		CreatedAt: now,
		UpdatedAt: now,
	}
	if err := milestones.Create(ctx, m); err != nil {
		return fmt.Errorf("failed to create the first payment: %w", err)
	}
	contract.HireMilestoneID = m.ID
	if err := contracts.Update(ctx, contract); err != nil {
		return fmt.Errorf("failed to create contract: %w", err)
	}
	return nil
}

// reopenUnpaidHire puts a job back on the board when its hire is called off
// before the first payment was made. The talent's application goes back to
// appStatus: "pending" if the client changed their mind, "rejected" if the
// talent pulled out. Returns whether it did.
func reopenUnpaidHire(ctx context.Context, jobs domain.JobRepository, contract *domain.Contract, appStatus string) bool {
	if contract.JobID == "" {
		return false
	}
	job, err := jobs.GetByID(ctx, contract.JobID)
	if err != nil || job.Status != "pending_hire_funding" || job.ContractID != contract.ID {
		return false
	}
	job.Status, job.MusicianID, job.ContractID, job.UpdatedAt = "open", "", "", time.Now()
	if err := jobs.Update(ctx, job); err != nil {
		return false
	}
	if apps, err := jobs.ListApplications(ctx, job.ID); err == nil {
		for _, app := range apps {
			if app.MusicianID == contract.MusicianID && app.Status == "accepted_pending_payment" {
				app.Status = appStatus
				_ = jobs.UpdateApplication(ctx, app)
			}
		}
	}
	return true
}
