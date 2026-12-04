package memory

import (
	"context"
	"strconv"

	"gigpurse/internal/paypetal"
)

// checkoutFake is a client-funded TrustCore payment before (and after) it's
// paid. The agreement itself only exists once it is, as PayPetal documents.
type checkoutFake struct {
	in     paypetal.CreateTrustCoreInput
	status string
}

func naira(s string) float64 {
	n, _ := strconv.ParseFloat(s, 64)
	return n
}

func (f *PayPetalFake) CreateTrustCore(ctx context.Context, in paypetal.CreateTrustCoreInput) (*paypetal.TrustCoreCheckout, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.init()
	if f.checkouts == nil {
		f.checkouts = map[string]*checkoutFake{}
	}
	f.Creates++
	f.LastCore = in
	switch {
	case in.ReferenceID == "" || in.Description == "" || in.RedirectURL == "" || naira(in.Amount) <= 0:
		return nil, &paypetal.APIError{HTTPStatus: 400, Code: "invalid_request", Message: "a required field is missing"}
	case in.PayerID == in.PayeeID:
		return nil, &paypetal.APIError{HTTPStatus: 400, Code: "same_customer", Message: "The initiator and counterparty cannot be the same customer."}
	case f.trustcores[in.ReferenceID] != nil:
		return nil, &paypetal.APIError{HTTPStatus: 400, Code: "agreement_exists", Message: "already exists"}
	}
	// Resending an unpaid reference returns the original, ignoring the rest.
	c, ok := f.checkouts[in.ReferenceID]
	if !ok {
		c = &checkoutFake{in: in, status: "PENDING"}
		f.checkouts[in.ReferenceID] = c
	}
	if err := f.CreateErr; err != nil {
		f.CreateErr = nil
		return nil, err
	}
	charge := naira(c.in.MerchantCharge)
	return &paypetal.TrustCoreCheckout{
		PaymentURL: "https://fake.paypetal.test/pay?pid=" + in.ReferenceID, Reference: in.ReferenceID,
		Amount: naira(c.in.Amount), MerchantCharge: &charge,
	}, nil
}

func (f *PayPetalFake) GetTransaction(ctx context.Context, reference string) (string, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	c, ok := f.checkouts[reference]
	if !ok {
		return "", paypetal.ErrNotFound
	}
	return c.status, nil
}

// SetTransaction changes a checkout's payment status without opening the
// agreement.
func (f *PayPetalFake) SetTransaction(reference, status string) {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.checkouts[reference].status = status
}

// PayCore stands in for the client paying: the transaction succeeds and the
// agreement now exists.
func (f *PayPetalFake) PayCore(reference string) {
	f.mu.Lock()
	defer f.mu.Unlock()
	c := f.checkouts[reference]
	c.status = "SUCCESS"
	f.trustcores[reference] = &trustCoreFake{state: paypetal.TrustCore{
		Reference: reference, Status: "ONGOING", Amount: naira(c.in.Amount), MerchantCharge: naira(c.in.MerchantCharge),
		CustomerID: c.in.PayeeID, PayerID: c.in.PayerID, PayoutStatus: "NONE", RefundStatus: "NONE", FeePayer: "CUSTOMER",
	}}
}

// ChangeCore edits PayPetal's copy of an agreement.
func (f *PayPetalFake) ChangeCore(reference string, change func(*paypetal.TrustCore)) {
	f.mu.Lock()
	defer f.mu.Unlock()
	change(&f.trustcores[reference].state)
}

// SettleRefund finishes the refund in flight, as COMPLETED or FAILED.
func (f *PayPetalFake) SettleRefund(reference, outcome string) {
	f.ChangeCore(reference, func(t *paypetal.TrustCore) { t.RefundStatus = outcome })
}

// FailNextMove makes the next release or refund return err; done says
// whether PayPetal started it anyway.
func (f *PayPetalFake) FailNextMove(err error, done bool) {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.moveErr, f.moveDone = err, done
}

func (f *PayPetalFake) move(start func()) error {
	err, done := f.moveErr, f.moveDone
	f.moveErr = nil
	if err == nil || done {
		start()
	}
	return err
}
