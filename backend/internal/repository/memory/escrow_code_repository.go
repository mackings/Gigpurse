package memory

import (
	"context"
	"sync"
	"time"

	"gigpurse/internal/domain"
)

type escrowCodeRepository struct {
	mu    sync.Mutex
	codes map[string]domain.EscrowCode
}

func NewEscrowCodeRepository() domain.EscrowCodeRepository {
	return &escrowCodeRepository{codes: map[string]domain.EscrowCode{}}
}

func (r *escrowCodeRepository) Put(ctx context.Context, c *domain.EscrowCode) error {
	r.mu.Lock()
	defer r.mu.Unlock()
	r.codes[c.ID] = *c
	return nil
}

func (r *escrowCodeRepository) Get(ctx context.Context, id string) (*domain.EscrowCode, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	c, ok := r.codes[id]
	if !ok {
		return nil, nil
	}
	return &c, nil
}

func (r *escrowCodeRepository) Attempt(ctx context.Context, id string, now time.Time, maxAttempts int) (*domain.EscrowCode, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	c, ok := r.codes[id]
	if !ok || !c.ExpiresAt.After(now) || c.Attempts >= maxAttempts {
		return nil, nil
	}
	c.Attempts++
	r.codes[id] = c
	return &c, nil
}

func (r *escrowCodeRepository) Consume(ctx context.Context, id, hash string) (bool, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	if c, ok := r.codes[id]; !ok || c.Hash != hash {
		return false, nil
	}
	delete(r.codes, id)
	return true, nil
}
