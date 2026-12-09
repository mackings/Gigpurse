package memory

import (
	"context"
	"fmt"

	"gigpurse/internal/paypetal"
)

type trustCoreFake struct {
	state paypetal.TrustCore
}

func (f *PayPetalFake) init() {
	if f.trustcores == nil {
		f.trustcores = map[string]*trustCoreFake{}
		f.linked = map[string]string{}
	}
}

func (f *PayPetalFake) LinkPayoutAccount(ctx context.Context, customerID, accountNumber, bankCode string) error {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.init()
	acct := bankCode + "/" + accountNumber
	if !f.validated[acct] {
		return &paypetal.APIError{HTTPStatus: 400, Code: "please_validate_the_bank_account_number_before_adding_it", Message: "Please validate the bank account number before adding it"}
	}
	f.linked[customerID] = acct
	return nil
}

// LinkedAccount is the bank account TrustCore would pay customerID.
func (f *PayPetalFake) LinkedAccount(customerID string) string {
	f.mu.Lock()
	defer f.mu.Unlock()
	return f.linked[customerID]
}

// SeedTrustCore plants an agreement under reference, as if something else
// had used it.
func (f *PayPetalFake) SeedTrustCore(reference string, amount float64, customerID string) {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.init()
	f.trustcores[reference] = &trustCoreFake{state: paypetal.TrustCore{
		Reference: reference, Status: "ONGOING", Amount: amount, CustomerID: customerID, PayoutStatus: "NONE", RefundStatus: "NONE",
	}}
}

// TrustCoreCount is how many agreements exist.
func (f *PayPetalFake) TrustCoreCount() int {
	f.mu.Lock()
	defer f.mu.Unlock()
	return len(f.trustcores)
}

func (f *PayPetalFake) trustcore(reference string) (*trustCoreFake, error) {
	f.init()
	t, ok := f.trustcores[reference]
	if !ok {
		return nil, &paypetal.APIError{HTTPStatus: 404, Code: "agreement_not_found", Message: "No agreement found"}
	}
	return t, nil
}

func (f *PayPetalFake) GetTrustCore(ctx context.Context, reference string) (*paypetal.TrustCore, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	if f.PayoutDown {
		return nil, fmt.Errorf("paypetal: request failed: timeout")
	}
	t, err := f.trustcore(reference)
	if err != nil {
		return nil, paypetal.ErrNotFound
	}
	s := t.state
	return &s, nil
}

func (f *PayPetalFake) CompleteTrustCore(ctx context.Context, reference string) error {
	f.mu.Lock()
	defer f.mu.Unlock()
	t, err := f.trustcore(reference)
	if err != nil {
		return err
	}
	switch t.state.PayoutStatus {
	case "PENDING", "PROCESSING":
		return &paypetal.APIError{HTTPStatus: 400, Code: "payout_in_progress", Message: "A payout for this agreement is already in progress."}
	case "COMPLETED":
		return &paypetal.APIError{HTTPStatus: 400, Code: "payout_already_completed", Message: "The payout for this agreement has already been completed."}
	}
	if t.state.RefundStatus != "NONE" && t.state.RefundStatus != "FAILED" {
		return &paypetal.APIError{HTTPStatus: 400, Code: "already_refunded", Message: "This agreement has been refunded and cannot be paid out."}
	}
	if f.linked[t.state.CustomerID] == "" {
		return &paypetal.APIError{HTTPStatus: 400, Code: "missing_payout_account", Message: "The receiver does not have a payout account."}
	}
	return f.move(func() {
		f.Completes++
		t.state.PayoutStatus = "PENDING"
	})
}

func (f *PayPetalFake) RefundTrustCore(ctx context.Context, reference string) error {
	f.mu.Lock()
	defer f.mu.Unlock()
	t, err := f.trustcore(reference)
	if err != nil {
		return err
	}
	switch {
	case t.state.PayoutStatus == "COMPLETED":
		return &paypetal.APIError{HTTPStatus: 400, Code: "payout_completed", Message: "This agreement has already been paid out and cannot be refunded."}
	case t.state.PayoutStatus == "PENDING" || t.state.PayoutStatus == "PROCESSING":
		return &paypetal.APIError{HTTPStatus: 400, Code: "payout_in_progress", Message: "A payout is in progress."}
	case t.state.RefundStatus == "PENDING" || t.state.RefundStatus == "PROCESSING":
		return &paypetal.APIError{HTTPStatus: 400, Code: "refund_in_progress", Message: "A refund for this agreement is already in progress."}
	case t.state.RefundStatus == "COMPLETED":
		return &paypetal.APIError{HTTPStatus: 400, Code: "already_refunded", Message: "This agreement has already been refunded."}
	}
	for _, st := range f.stages(reference) {
		if st.Status != "PENDING" {
			return &paypetal.APIError{HTTPStatus: 400, Code: "payout_completed", Message: "Not allowed once anything has been paid out, or while a milestone release is in progress."}
		}
	}
	// It goes to the client's bank, which takes time.
	if f.linked[t.state.PayerID] == "" {
		return &paypetal.APIError{HTTPStatus: 400, Code: "missing_payout_account", Message: "The payer does not have a payout account."}
	}
	return f.move(func() {
		f.Refunds++
		t.state.RefundStatus = "PENDING"
	})
}

// SettleTransfer finishes the bank transfer in flight for reference, as
// COMPLETED, FAILED or REFUNDED.
func (f *PayPetalFake) SettleTransfer(reference, outcome string) {
	f.mu.Lock()
	defer f.mu.Unlock()
	t := f.trustcores[reference]
	t.state.PayoutStatus = outcome
	if outcome == "COMPLETED" {
		t.state.Status = "COMPLETED"
	}
}

// TrustCoreState is what PayPetal holds for reference, or nil.
func (f *PayPetalFake) TrustCoreState(reference string) *paypetal.TrustCore {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.init()
	if t, ok := f.trustcores[reference]; ok {
		s := t.state
		return &s
	}
	return nil
}
