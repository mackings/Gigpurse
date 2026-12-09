package usecase

import (
	"context"
	"crypto/rand"
	"errors"
	"fmt"
	"math/big"
	"time"

	"gigpurse/internal/domain"

	"golang.org/x/crypto/bcrypt"
)

// The codes GigPurse emails a client to confirm a TrustCore release or
// refund. Each works once, for one payment and one action, for a short time
// and a few tries. Only a hash is stored.
const (
	codeLifetime    = 20 * time.Minute
	codeMaxAttempts = 5
	// codeResendAfter limits how often a new code (and so a new set of tries)
	// can be had.
	codeResendAfter = time.Minute
)

// NewEscrowCode makes a random 6-digit code. It's a variable only so tests
// can know the code.
var NewEscrowCode = func() (string, error) {
	n, err := rand.Int(rand.Reader, big.NewInt(1_000_000))
	if err != nil {
		return "", err
	}
	return fmt.Sprintf("%06d", n), nil
}

func codeID(reference, intent string) string { return reference + ":" + intent }

// sendCode emails the paying client a code for one action on one payment.
func (u *milestoneUsecase) sendCode(ctx context.Context, a *domain.EscrowAgreement, m *domain.Milestone, intent string) error {
	if err := coreActionable(a, m); err != nil {
		return err
	}
	stageAction := ""
	if intent == intentStage {
		var err error
		if stageAction, err = stageCodeAction(a); err != nil {
			return err
		}
	}
	id, now := codeID(a.ReferenceID, intent), time.Now()
	last, err := u.codes.Get(ctx, id)
	if err != nil {
		return fmt.Errorf("couldn't send the code: %w", err)
	}
	if last != nil && now.Sub(last.SentAt) < codeResendAfter {
		if last.Attempts < codeMaxAttempts {
			return nil // the one just sent still works
		}
		return errors.New("too many wrong codes — wait a minute, then ask for a new one")
	}
	client, err := u.userRepo.GetByID(ctx, a.InitiatorUserID)
	if err != nil || client.Email == "" {
		return errors.New("couldn't send the code: there's no email address on your account")
	}

	code, err := NewEscrowCode()
	if err != nil {
		return fmt.Errorf("couldn't create a code: %w", err)
	}
	hash, err := bcrypt.GenerateFromPassword([]byte(id+":"+code), bcrypt.DefaultCost)
	if err != nil {
		return fmt.Errorf("couldn't create a code: %w", err)
	}
	stored := &domain.EscrowCode{ID: id, Hash: string(hash), SentAt: now, ExpiresAt: now.Add(codeLifetime)}
	if err := u.codes.Put(ctx, stored); err != nil {
		return fmt.Errorf("couldn't send the code: %w", err)
	}

	subject := "Your code to release a payment"
	action := fmt.Sprintf("release %s to the talent", formatNaira(unreleased(a)))
	if intent == intentStage {
		subject = "Your code to release a stage of a payment"
		action = stageAction
	} else if intent == domain.IntentRefund {
		subject = "Your code to refund a payment"
		action = fmt.Sprintf("refund %s to your bank account", formatNaira(a.RefundTotal()))
	}
	body := fmt.Sprintf("Your GigPurse code is %s. Entering it will %s for '%s'. This can't be undone. It expires in 20 minutes and works once. Never share it: GigPurse will never ask you for it. If you didn't ask for this, don't enter it, and change your password.", code, action, m.Title)
	if err := sendEmailFn(client.Email, subject, body); err != nil {
		_, _ = u.codes.Consume(ctx, id, stored.Hash)
		return errors.New("couldn't email the code — try again in a moment")
	}
	return nil
}

// useCode checks a code and uses it up. The try is counted before the code is
// compared, so guessing in parallel gains nothing.
func (u *milestoneUsecase) useCode(ctx context.Context, id, code string) error {
	if code == "" {
		return ErrReleaseCodeRequired
	}
	stored, err := u.codes.Attempt(ctx, id, time.Now(), codeMaxAttempts)
	if err != nil {
		return fmt.Errorf("couldn't check the code: %w", err)
	}
	if stored == nil {
		return errors.New("that code has expired or had too many wrong tries — ask for a new one")
	}
	if bcrypt.CompareHashAndPassword([]byte(stored.Hash), []byte(id+":"+code)) != nil {
		return errors.New("that code isn't right")
	}
	used, err := u.codes.Consume(ctx, id, stored.Hash)
	if err != nil {
		return fmt.Errorf("couldn't check the code: %w", err)
	}
	if !used {
		return errors.New("that code has already been used")
	}
	return nil
}
