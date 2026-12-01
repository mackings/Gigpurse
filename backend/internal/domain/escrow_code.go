package domain

import (
	"context"
	"time"
)

// EscrowCode is the one-time code GigPurse emails a client to confirm
// releasing or refunding a TrustCore payment. PayPetal leaves that decision to
// GigPurse ("you decide when to release or refund"), so this is what makes
// sure it was really the client's. Only a hash of the code is stored.
type EscrowCode struct {
	ID        string    `bson:"_id"` // "<payment reference>:<release|refund>"
	Hash      string    `bson:"hash"`
	Attempts  int       `bson:"attempts"`
	SentAt    time.Time `bson:"sent_at"`
	ExpiresAt time.Time `bson:"expires_at"`
}

type EscrowCodeRepository interface {
	// Put stores a new code, replacing any earlier one with the same ID.
	Put(ctx context.Context, c *EscrowCode) error
	// Get returns the stored code, or nil if there isn't one.
	Get(ctx context.Context, id string) (*EscrowCode, error)
	// Attempt atomically uses up one try and returns the code, or nil if it
	// doesn't exist, has expired, or has no tries left.
	Attempt(ctx context.Context, id string, now time.Time, maxAttempts int) (*EscrowCode, error)
	// Consume deletes the code if it's still the one with this hash, and
	// reports whether this call did it, so a code works only once.
	Consume(ctx context.Context, id, hash string) (bool, error)
}
