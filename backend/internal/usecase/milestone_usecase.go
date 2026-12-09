package usecase

import (
	"context"
	"errors"
	"fmt"
	"log"
	"sync"
	"time"

	"gigpurse/internal/domain"
	"gigpurse/internal/paypetal"
)

// Broadcaster is the subset of the websocket Hub that milestoneUsecase needs
// to push a milestone system message live — defined here (consumer side)
// rather than imported from delivery/http, which would create an import
// cycle. main.go wires the concrete *delivery.Hub in, which satisfies this
// interface structurally without either package needing to import the
// other (same pattern as PresenceChecker in user_usecase.go).
type Broadcaster interface {
	Send(userID string, msgType string, data interface{}) bool
}

type milestoneUsecase struct {
	paypetalDeps
	milestoneRepo   domain.MilestoneRepository
	contractRepo    domain.ContractRepository
	walletRepo      domain.WalletRepository
	notifRepo       domain.NotificationRepository
	chatRepo        domain.ChatRepository
	broadcaster     Broadcaster
	escrowRepo      domain.EscrowAgreementRepository
	frontendBaseURL string
	codes           domain.EscrowCodeRepository
	// coreBusy holds the references being moved right now, so only one step
	// is taken on each at a time; corePass does the same for a whole pass.
	coreBusy  sync.Map
	corePass  sync.Mutex
	corePolls pollTimes
	// hirePaid runs when a contract's first payment is in escrow.
	hirePaid func(ctx context.Context, contract *domain.Contract)
}

func (u *milestoneUsecase) OnHirePaid(fn func(ctx context.Context, contract *domain.Contract)) {
	u.hirePaid = fn
}

// hireConfirmed tells the hire's owner its first payment is in escrow, and
// reports whether m was that payment. Only the first call for a contract
// does anything (MarkHireConfirmed).
func (u *milestoneUsecase) hireConfirmed(ctx context.Context, m *domain.Milestone) bool {
	contract, err := u.contractRepo.GetByID(ctx, m.ContractID)
	if err != nil || contract.HireMilestoneID != m.ID {
		return false
	}
	if u.hirePaid != nil {
		u.hirePaid(ctx, contract)
	}
	return true
}

func NewMilestoneUsecase(
	milestoneRepo domain.MilestoneRepository,
	contractRepo domain.ContractRepository,
	walletRepo domain.WalletRepository,
	notifRepo domain.NotificationRepository,
	chatRepo domain.ChatRepository,
	broadcaster Broadcaster,
	paypetalClient paypetal.API,
	userRepo domain.UserRepository,
	escrowRepo domain.EscrowAgreementRepository,
	frontendBaseURL string,
	codes domain.EscrowCodeRepository,
) domain.MilestoneUsecase {
	return &milestoneUsecase{
		paypetalDeps:    paypetalDeps{client: paypetalClient, userRepo: userRepo},
		milestoneRepo:   milestoneRepo,
		contractRepo:    contractRepo,
		walletRepo:      walletRepo,
		notifRepo:       notifRepo,
		chatRepo:        chatRepo,
		broadcaster:     broadcaster,
		escrowRepo:      escrowRepo,
		frontendBaseURL: frontendBaseURL,
		codes:           codes,
	}
}

// postMilestoneChatMessage drops an automatic message into the two parties'
// normal 1:1 chat thread (same mechanism dispute rooms use for "a moderator
// joined") so a proposed/countered milestone is visible in Messages, not
// just as a notification, and pushes it live over the socket to both sides.
// ContractID/MilestoneID are set on the message so the frontend can render
// an actual actionable milestone card inline instead of plain text — a
// message that just says "review it" with no way to act on it right there
// is not meaningfully different from the notification alone.
func (u *milestoneUsecase) postMilestoneChatMessage(ctx context.Context, senderID, recvID, contractID, milestoneID, content string) {
	msg := &domain.ChatMessage{
		SenderID:    senderID,
		RecvID:      recvID,
		IsSystem:    true,
		Content:     content,
		Timestamp:   time.Now(),
		ContractID:  contractID,
		MilestoneID: milestoneID,
	}
	if err := u.chatRepo.SaveMessage(ctx, msg); err != nil {
		return
	}
	u.broadcaster.Send(senderID, "chat_message", msg)
	u.broadcaster.Send(recvID, "chat_message", msg)
}

// participant checks the requester is one of the two parties on the
// contract and returns the counterparty's user ID (who every milestone
// notification for this contract is addressed to/from).
func (u *milestoneUsecase) participant(contract *domain.Contract, userID string) (counterpart string, ok bool) {
	switch userID {
	case contract.ClientID:
		return contract.MusicianID, true
	case contract.MusicianID:
		return contract.ClientID, true
	default:
		return "", false
	}
}

func (u *milestoneUsecase) notify(ctx context.Context, userID, title, message, contractID string) {
	_ = u.notifRepo.Create(ctx, &domain.Notification{
		UserID:     userID,
		Title:      title,
		Message:    message,
		ContractID: contractID,
		CreatedAt:  time.Now(),
	})
	if user, err := u.userRepo.GetByID(ctx, userID); err == nil && user.Email != "" {
		if err := sendEmailFn(user.Email, title, message); err != nil {
			log.Printf("notify: email to %s failed: %v", user.Email, err)
		}
	}
}

func (u *milestoneUsecase) Propose(ctx context.Context, contractID, proposerID string, items []domain.MilestoneInput) ([]*domain.Milestone, error) {
	if len(items) == 0 {
		return nil, errors.New("at least one milestone is required")
	}
	contract, err := u.contractRepo.GetByID(ctx, contractID)
	if err != nil {
		return nil, fmt.Errorf("contract not found: %w", err)
	}
	counterpart, ok := u.participant(contract, proposerID)
	if !ok {
		return nil, errors.New("unauthorized: not a participant on this contract")
	}
	if proposerID != contract.ClientID {
		return nil, errors.New("unauthorized: only the client can propose a new milestone — the talent can counter, accept, or reject one")
	}
	if contract.Status == "disputed" {
		return nil, errors.New("this contract has a dispute pending resolution — new milestones can't be proposed until it's resolved")
	}

	// Proposing new work reopens a contract the client had marked
	// completed (or that got cancelled) — treated as "there's more to do
	// here" rather than requiring a whole separate contract for it.
	reopened := contract.Status != "active"
	if reopened {
		contract.Status = "active"
		contract.UpdatedAt = time.Now()
		if err := u.contractRepo.Update(ctx, contract); err != nil {
			return nil, fmt.Errorf("failed to reopen contract: %w", err)
		}
	}

	existing, err := u.milestoneRepo.ListByContract(ctx, contractID)
	if err != nil {
		return nil, err
	}

	var created []*domain.Milestone
	for i, item := range items {
		if item.Title == "" || item.Amount <= 0 {
			return nil, errors.New("each milestone needs a title and an amount greater than zero")
		}
		now := time.Now()
		m := &domain.Milestone{
			ContractID: contractID,
			Title:      item.Title,
			Amount:     item.Amount,
			DueDate:    item.DueDate,
			Status:     "proposed",
			ProposedBy: proposerID,
			History: []domain.MilestoneNegotiationEntry{
				{ProposedBy: proposerID, Title: item.Title, Amount: item.Amount, DueDate: item.DueDate, CreatedAt: now},
			},
			Order: len(existing) + i,
		}
		if err := u.milestoneRepo.Create(ctx, m); err != nil {
			return nil, err
		}
		created = append(created, m)
	}

	if reopened {
		proposerName := "The client"
		if proposerUser, err := u.userRepo.GetByID(ctx, proposerID); err == nil && proposerUser.Name != "" {
			proposerName = proposerUser.Name
		}
		u.notify(ctx, counterpart, "Contract reopened",
			fmt.Sprintf("%s proposed a new milestone on '%s' — the contract is active again.", proposerName, contract.Title), contractID)
	}
	u.notify(ctx, counterpart, "New milestone proposed",
		fmt.Sprintf("A new milestone was proposed: review it in your contract chat."), contractID)

	// One chat message per milestone (not a combined summary) so each one
	// carries its own MilestoneID and renders as its own actionable card.
	for _, m := range created {
		u.postMilestoneChatMessage(ctx, proposerID, counterpart, contractID, m.ID,
			fmt.Sprintf("Milestone proposed: '%s' (%s).", m.Title, formatNaira(m.Amount)))
	}

	return created, nil
}

func (u *milestoneUsecase) loadForTransition(ctx context.Context, contractID, milestoneID, userID string) (*domain.Contract, *domain.Milestone, string, error) {
	contract, err := u.contractRepo.GetByID(ctx, contractID)
	if err != nil {
		return nil, nil, "", fmt.Errorf("contract not found: %w", err)
	}
	counterpart, ok := u.participant(contract, userID)
	if !ok {
		return nil, nil, "", errors.New("unauthorized: not a participant on this contract")
	}
	milestone, err := u.milestoneRepo.GetByID(ctx, milestoneID)
	if err != nil || milestone.ContractID != contractID {
		return nil, nil, "", errors.New("milestone not found")
	}
	return contract, milestone, counterpart, nil
}

func (u *milestoneUsecase) Accept(ctx context.Context, contractID, milestoneID, userID string) (*domain.Milestone, error) {
	_, milestone, counterpart, err := u.loadForTransition(ctx, contractID, milestoneID, userID)
	if err != nil {
		return nil, err
	}
	if milestone.ProposedBy == userID {
		return nil, errors.New("you proposed this milestone; the other party must accept it")
	}
	if milestone.Status != "proposed" {
		return nil, errors.New("milestone is not awaiting a response")
	}

	milestone.Status = "accepted"
	if err := u.milestoneRepo.Update(ctx, milestone); err != nil {
		return nil, err
	}
	// counterpart here is the other party relative to the accepter, i.e. the
	// original proposer — notify them their milestone was accepted.
	u.notify(ctx, counterpart, "Milestone accepted",
		fmt.Sprintf("Your milestone '%s' (%s) was accepted.", milestone.Title, formatNaira(milestone.Amount)), contractID)

	return milestone, nil
}

func (u *milestoneUsecase) Reject(ctx context.Context, contractID, milestoneID, userID string) (*domain.Milestone, error) {
	_, milestone, counterpart, err := u.loadForTransition(ctx, contractID, milestoneID, userID)
	if err != nil {
		return nil, err
	}
	if milestone.ProposedBy == userID {
		return nil, errors.New("you proposed this milestone; the other party must respond to it")
	}
	if milestone.Status != "proposed" {
		return nil, errors.New("milestone is not awaiting a response")
	}

	milestone.Status = "rejected"
	if err := u.milestoneRepo.Update(ctx, milestone); err != nil {
		return nil, err
	}
	u.notify(ctx, counterpart, "Milestone rejected",
		fmt.Sprintf("Your milestone '%s' (%s) was rejected.", milestone.Title, formatNaira(milestone.Amount)), contractID)

	return milestone, nil
}

func (u *milestoneUsecase) Withdraw(ctx context.Context, contractID, milestoneID, userID string) error {
	_, milestone, counterpart, err := u.loadForTransition(ctx, contractID, milestoneID, userID)
	if err != nil {
		return err
	}
	if milestone.ProposedBy != userID {
		return errors.New("only the party who proposed this milestone can withdraw it")
	}
	if milestone.Status != "proposed" {
		return errors.New("only a still-pending milestone can be withdrawn")
	}
	if err := u.milestoneRepo.Delete(ctx, milestoneID); err != nil {
		return err
	}
	u.notify(ctx, counterpart, "Milestone withdrawn",
		fmt.Sprintf("The milestone '%s' was withdrawn by the other party.", milestone.Title), contractID)
	return nil
}

func (u *milestoneUsecase) Counter(ctx context.Context, contractID, milestoneID, userID string, terms domain.MilestoneInput) (*domain.Milestone, error) {
	if terms.Amount <= 0 {
		return nil, errors.New("counter-offer needs a positive amount")
	}
	_, milestone, counterpart, err := u.loadForTransition(ctx, contractID, milestoneID, userID)
	if err != nil {
		return nil, err
	}
	if milestone.ProposedBy == userID {
		return nil, errors.New("you made the current offer; the other party must respond to it")
	}
	if milestone.Status != "proposed" {
		return nil, errors.New("milestone is not awaiting a response")
	}

	now := time.Now()
	if terms.Title != "" {
		milestone.Title = terms.Title
	}
	milestone.Amount = terms.Amount
	milestone.DueDate = terms.DueDate
	milestone.ProposedBy = userID
	milestone.History = append(milestone.History, domain.MilestoneNegotiationEntry{
		ProposedBy: userID,
		Title:      milestone.Title,
		Amount:     milestone.Amount,
		DueDate:    milestone.DueDate,
		CreatedAt:  now,
	})
	milestone.UpdatedAt = now
	// A counter-offer restarts the response clock — the reminder scanner
	// should wait a fresh 5 minutes from this new offer, not still be
	// counting from whenever the original proposal went out.
	milestone.LastReminderAt = nil
	if err := u.milestoneRepo.Update(ctx, milestone); err != nil {
		return nil, err
	}
	u.notify(ctx, counterpart, "Milestone Terms Updated",
		fmt.Sprintf("New offer for '%s': %s", milestone.Title, formatNaira(milestone.Amount)), contractID)
	u.postMilestoneChatMessage(ctx, userID, counterpart, contractID, milestone.ID,
		fmt.Sprintf("New milestone offer: '%s' — %s.", milestone.Title, formatNaira(milestone.Amount)))

	return milestone, nil
}

// Fund starts a TrustCore payment for an accepted milestone and returns
// PayPetal's checkout URL — see fundCore, and FinalizeFund for what happens
// once it's paid.
func (u *milestoneUsecase) Fund(ctx context.Context, contractID, milestoneID, userID string) (string, string, error) {
	contract, milestone, _, err := u.loadForTransition(ctx, contractID, milestoneID, userID)
	if err != nil {
		return "", "", err
	}
	if userID != contract.ClientID {
		return "", "", errors.New("unauthorized: only the client can fund a milestone")
	}
	if milestone.Status != "accepted" {
		return "", "", errors.New("milestone must be accepted by both parties before it can be funded")
	}
	client, err := u.userRepo.GetByID(ctx, contract.ClientID)
	if err != nil {
		return "", "", fmt.Errorf("client not found: %w", err)
	}
	musician, err := u.userRepo.GetByID(ctx, contract.MusicianID)
	if err != nil {
		return "", "", fmt.Errorf("musician not found: %w", err)
	}
	return u.fundCore(ctx, contract, milestone, client, musician)
}

// FinalizeFund confirms a milestone payment and flips it to "funded" — see
// finalizeCore. Called from the webhook handler, the reconciler and a frontend
// poll; idempotent against all of them firing. Payments from earlier systems
// are history, and nothing acts on them.
func (u *milestoneUsecase) FinalizeFund(ctx context.Context, reference string) (*domain.Milestone, error) {
	agreement, err := u.escrowRepo.GetByReference(ctx, reference)
	if err != nil {
		return nil, fmt.Errorf("escrow agreement not found: %w", err)
	}
	if !agreement.IsCore() {
		return nil, errLegacyPayment
	}
	milestone, err := u.milestoneRepo.GetByID(ctx, agreement.ScopeID)
	if err != nil {
		return nil, fmt.Errorf("milestone not found: %w", err)
	}
	return u.finalizeCore(ctx, agreement, milestone)
}

// RequestRefund lets the client who funded a milestone pull the escrow back
// before it's released, with the code GigPurse emailed them. PayPetal returns
// it to their bank.
func (u *milestoneUsecase) RequestRefund(ctx context.Context, clientID, referenceID, code string) error {
	agreement, milestone, err := u.payerAgreementFor(ctx, clientID, referenceID)
	if err != nil {
		return err
	}
	if !agreement.IsCore() {
		return errLegacyPayment
	}
	_, err = u.clientMoveCore(ctx, agreement, milestone, domain.IntentRefund, code)
	return err
}

// CancelAccepted cancels a still-`accepted` milestone — ungated (caller
// already authorized), no dispute involved since no money moved yet.
func (u *milestoneUsecase) CancelAccepted(ctx context.Context, milestoneID string) error {
	milestone, err := u.milestoneRepo.GetByID(ctx, milestoneID)
	if err != nil {
		return fmt.Errorf("milestone not found: %w", err)
	}
	if milestone.DisputeID != "" {
		return errors.New("a moderator ordered this payment, so it can't be cancelled")
	}
	// Claimed atomically, so a payment arriving at the same moment isn't
	// overwritten. (TrustCore money that arrives after this is refunded.)
	won, err := u.milestoneRepo.CompareAndSwapStatus(ctx, milestoneID, "accepted", "cancelled")
	if err != nil {
		return err
	}
	if !won {
		return fmt.Errorf("milestone is %s, not accepted", milestone.Status)
	}
	return nil
}

// MarkDisputed locks a `funded` milestone out of Release/RequestRefund/
// auto-release while the dispute just opened on it (disputeID) is pending.
// Ungated for the same reason as CancelAccepted.
func (u *milestoneUsecase) MarkDisputed(ctx context.Context, milestoneID, disputeID string) error {
	milestone, err := u.milestoneRepo.GetByID(ctx, milestoneID)
	if err != nil {
		return fmt.Errorf("milestone not found: %w", err)
	}
	// Claimed atomically: a Release/refund/auto-release that already claimed
	// this milestone must win outright, not have its "released" overwritten
	// back to "disputed" after the money has gone.
	won, err := u.milestoneRepo.CompareAndSwapStatus(ctx, milestoneID, "funded", "disputed")
	if err != nil {
		return err
	}
	if !won {
		return fmt.Errorf("milestone is %s, not funded", milestone.Status)
	}
	milestone.Status = "disputed"
	milestone.DisputeID = disputeID
	return u.milestoneRepo.Update(ctx, milestone)
}

// RequestRelease lets the talent ask for a `funded` milestone to be paid out.
// Only the client can release it, so StartReleaseNudgeScanner keeps reminding
// them once nudgeReleaseAfter has passed.
func (u *milestoneUsecase) RequestRelease(ctx context.Context, contractID, milestoneID, talentID string) error {
	contract, milestone, _, err := u.loadForTransition(ctx, contractID, milestoneID, talentID)
	if err != nil {
		return err
	}
	if talentID != contract.MusicianID {
		return errors.New("unauthorized: only the talent can request a release")
	}
	if milestone.Status != "funded" {
		return errors.New("milestone is not funded yet")
	}
	now := time.Now()
	milestone.ReleaseRequestedAt = &now
	// Only while it's still funded: never undo a release that just started.
	saved, err := u.milestoneRepo.UpdateIfStatus(ctx, milestone, "funded")
	if err != nil {
		return err
	}
	if !saved {
		return errors.New("this milestone just changed — refresh the page")
	}
	u.notify(ctx, contract.ClientID, "Release requested",
		fmt.Sprintf("The talent asked you to release '%s' (%s) — open the contract and enter the code emailed to you.", milestone.Title, formatNaira(milestone.Amount)), contractID)
	return nil
}

func (u *milestoneUsecase) List(ctx context.Context, contractID, requesterID, requesterRole string) ([]*domain.Milestone, error) {
	contract, err := u.contractRepo.GetByID(ctx, contractID)
	if err != nil {
		return nil, fmt.Errorf("contract not found: %w", err)
	}
	_, isParticipant := u.participant(contract, requesterID)
	isStaff := requesterRole == "admin" || requesterRole == "moderator"
	if !isParticipant && !isStaff {
		return nil, errors.New("unauthorized: not a participant on this contract")
	}
	milestones, err := u.milestoneRepo.ListByContract(ctx, contractID)
	if err != nil {
		return nil, err
	}
	for _, m := range milestones {
		m.ConfirmsHire = m.ID == contract.HireMilestoneID
		u.showStages(ctx, m)
	}
	return milestones, nil
}

// StartReminderScanner polls every checkInterval for milestones stuck in
// "proposed": whichever party hasn't responded is nudged once nudgeAfter has
// passed since the offer, then at most once every repeatAfter until they do.
// Runs until ctx is cancelled.
func (u *milestoneUsecase) StartReminderScanner(ctx context.Context, checkInterval, nudgeAfter, repeatAfter time.Duration) {
	ticker := time.NewTicker(checkInterval)
	go func() {
		defer ticker.Stop()
		for {
			select {
			case <-ctx.Done():
				return
			case <-ticker.C:
				u.sendDueReminders(ctx, nudgeAfter, repeatAfter)
			}
		}
	}()
}

func (u *milestoneUsecase) sendDueReminders(ctx context.Context, nudgeAfter, repeatAfter time.Duration) {
	pending, err := u.milestoneRepo.ListByStatus(ctx, "proposed")
	if err != nil {
		return
	}
	now := time.Now()
	for _, m := range pending {
		baseline := m.UpdatedAt
		if m.LastReminderAt != nil && m.LastReminderAt.After(baseline) {
			baseline = *m.LastReminderAt
		}
		wait := nudgeAfter
		if m.LastReminderAt != nil {
			wait = repeatAfter
		}
		if now.Sub(baseline) < wait {
			continue
		}
		contract, err := u.contractRepo.GetByID(ctx, m.ContractID)
		if err != nil {
			continue
		}
		respondent, ok := u.participant(contract, m.ProposedBy)
		if !ok {
			continue
		}
		u.notify(ctx, respondent, "Milestone awaiting your response",
			fmt.Sprintf("You still haven't responded to the milestone '%s' (%s) — open it and accept, reject, or counter.", m.Title, formatNaira(m.Amount)), m.ContractID)

		reminderTime := now
		m.LastReminderAt = &reminderTime
		_ = u.milestoneRepo.Update(ctx, m)
	}
}
