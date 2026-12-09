package memory

import (
	"context"
	"errors"
	"sort"
	"strconv"
	"sync"
	"time"

	"gigpurse/internal/domain"
)

type escrowAgreementRepository struct {
	mu         sync.RWMutex
	agreements map[string]*domain.EscrowAgreement
	nextID     int
}

func NewEscrowAgreementRepository() domain.EscrowAgreementRepository {
	return &escrowAgreementRepository{agreements: make(map[string]*domain.EscrowAgreement)}
}

func (r *escrowAgreementRepository) Create(ctx context.Context, a *domain.EscrowAgreement) error {
	r.mu.Lock()
	defer r.mu.Unlock()

	r.nextID++
	if a.ID == "" {
		a.ID = "esc_" + strconv.Itoa(r.nextID)
	}
	now := time.Now()
	if _, exists := r.agreements[a.ID]; exists {
		return errors.New("duplicate escrow agreement")
	}
	a.CreatedAt = now
	a.UpdatedAt = now
	cp := *a
	r.agreements[a.ID] = &cp
	return nil
}

func (r *escrowAgreementRepository) GetByReference(ctx context.Context, referenceID string) (*domain.EscrowAgreement, error) {
	r.mu.RLock()
	defer r.mu.RUnlock()

	for _, a := range r.agreements {
		if a.ReferenceID == referenceID {
			cp := *a
			return &cp, nil
		}
	}
	return nil, errors.New("escrow agreement not found")
}

func (r *escrowAgreementRepository) Update(ctx context.Context, a *domain.EscrowAgreement) error {
	r.mu.Lock()
	defer r.mu.Unlock()

	if _, exists := r.agreements[a.ID]; !exists {
		return errors.New("escrow agreement not found")
	}
	a.UpdatedAt = time.Now()
	cp := *a
	r.agreements[a.ID] = &cp
	return nil
}

func (r *escrowAgreementRepository) ListByInitiator(ctx context.Context, userID string) ([]*domain.EscrowAgreement, error) {
	r.mu.RLock()
	defer r.mu.RUnlock()

	var out []*domain.EscrowAgreement
	for _, a := range r.agreements {
		if a.InitiatorUserID == userID {
			cp := *a
			out = append(out, &cp)
		}
	}
	return out, nil
}

func (r *escrowAgreementRepository) ListPending(ctx context.Context) ([]*domain.EscrowAgreement, error) {
	r.mu.RLock()
	defer r.mu.RUnlock()

	var out []*domain.EscrowAgreement
	for _, a := range r.agreements {
		if a.Status == "PENDING" {
			cp := *a
			out = append(out, &cp)
		}
	}
	return out, nil
}

func (r *escrowAgreementRepository) ListStalePending(ctx context.Context, olderThan time.Time) ([]*domain.EscrowAgreement, error) {
	r.mu.RLock()
	defer r.mu.RUnlock()

	var out []*domain.EscrowAgreement
	for _, a := range r.agreements {
		if a.Status == "PENDING" && a.CreatedAt.Before(olderThan) {
			cp := *a
			out = append(out, &cp)
		}
	}
	return out, nil
}

func (r *escrowAgreementRepository) UpdateIfUnchanged(ctx context.Context, a *domain.EscrowAgreement) (bool, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	cur, ok := r.agreements[a.ID]
	if !ok || cur.Rev != a.Rev {
		return false, nil
	}
	a.Rev++
	a.UpdatedAt = time.Now()
	cp := *a
	r.agreements[a.ID] = &cp
	return true, nil
}

func (r *escrowAgreementRepository) ListMoving(ctx context.Context) ([]*domain.EscrowAgreement, error) {
	return r.filter(func(a *domain.EscrowAgreement) bool {
		return a.IsCore() && (a.Intent != "" || a.StagesMoving) && !a.Settled
	}), nil
}

func (r *escrowAgreementRepository) ListNeedingAttention(ctx context.Context) ([]*domain.EscrowAgreement, error) {
	return r.filter(func(a *domain.EscrowAgreement) bool { return a.IsCore() && a.MoveError != "" && !a.Settled }), nil
}

func (r *escrowAgreementRepository) filter(keep func(*domain.EscrowAgreement) bool) []*domain.EscrowAgreement {
	r.mu.RLock()
	defer r.mu.RUnlock()
	var out []*domain.EscrowAgreement
	for _, a := range r.agreements {
		if keep(a) {
			cp := *a
			out = append(out, &cp)
		}
	}
	return out
}

func (r *escrowAgreementRepository) ListRecentCore(ctx context.Context, limit int) ([]*domain.EscrowAgreement, error) {
	out := r.filter(func(a *domain.EscrowAgreement) bool { return a.IsCore() })
	sort.Slice(out, func(i, j int) bool { return out[i].CreatedAt.After(out[j].CreatedAt) })
	if len(out) > limit {
		out = out[:limit]
	}
	return out, nil
}
