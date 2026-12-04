package paypetal

import (
	"context"
	"errors"
	"net/http"
	"net/url"
)

// TrustCore payout accounts, and a TrustCore agreement's state, release and
// refund. https://paypetal.readme.io/reference/gettrustcoreagreement

const payoutAccountsPath = "/api/v1/escrow/payout-accounts/"

// LinkPayoutAccount sets the bank account TrustCore pays a customer to. The
// account must have been resolved with ValidateBankAccount in the last 10
// minutes. A customer has at most one; an existing one is replaced.
func (c *Client) LinkPayoutAccount(ctx context.Context, customerID, accountNumber, bankCode string) error {
	body := map[string]string{"accountNumber": accountNumber, "bankCode": bankCode}
	path := payoutAccountsPath + url.PathEscape(customerID)
	err := c.do(ctx, http.MethodPost, path, body, nil)
	var apiErr *APIError
	if errors.As(err, &apiErr) && apiErr.Code == "a_bank_account_has_already_been_added_for_this_customer" {
		return c.do(ctx, http.MethodPut, path, body, nil)
	}
	return err
}

// TrustCore is the state of a TrustCore agreement. PayoutStatus is NONE,
// PENDING, PROCESSING, COMPLETED, FAILED or REFUNDED (the bank sent it back);
// RefundStatus uses the same words for money returned to the sub-wallet.
type TrustCore struct {
	Reference  string
	Status     string // ONGOING or COMPLETED
	Amount     float64
	CustomerID string // who it pays
	// PayerID is the customer who funded it.
	PayerID        string
	MerchantCharge float64
	// FeePayer is CUSTOMER (PayPetal's fee was added to what the client paid)
	// or MERCHANT (it comes out of the escrowed amount instead).
	FeePayer     string
	PayoutStatus string
	RefundStatus string
}

type trustCoreWire struct {
	Reference        string  `json:"reference"`
	Status           string  `json:"status"`
	Amount           float64 `json:"amount"`
	PayoutStatus     string  `json:"payoutStatus"`
	RefundStatus     string  `json:"refundStatus"`
	ReceiverCustomer *struct {
		CustomerID string `json:"customerId"`
	} `json:"receiverCustomer"`
	PayerCustomer *struct {
		CustomerID string `json:"customerId"`
	} `json:"payerCustomer"`
	MerchantCharge float64 `json:"merchantChargeAmount"`
	FeePayer       string  `json:"feePayer"`
}

func (w trustCoreWire) state() *TrustCore {
	t := &TrustCore{Reference: w.Reference, Status: w.Status, Amount: w.Amount, MerchantCharge: w.MerchantCharge, FeePayer: w.FeePayer, PayoutStatus: w.PayoutStatus, RefundStatus: w.RefundStatus}
	if w.PayerCustomer != nil {
		t.PayerID = w.PayerCustomer.CustomerID
	}
	if w.ReceiverCustomer != nil {
		t.CustomerID = w.ReceiverCustomer.CustomerID
	}
	return t
}

const trustCorePath = "/api/v1/escrow/trustcore/"

// GetTrustCore is PayPetal's source of truth for a payout. ErrNotFound means
// no agreement exists, so no money has left the sub-wallet for it.
func (c *Client) GetTrustCore(ctx context.Context, reference string) (*TrustCore, error) {
	var out trustCoreWire
	if err := c.do(ctx, http.MethodGet, trustCorePath+url.PathEscape(reference), nil, &out); err != nil {
		return nil, notFound(err, "agreement_not_found")
	}
	return out.state(), nil
}

// CompleteTrustCore starts the bank transfer to the payee. It's
// asynchronous, and PayPetal refuses a second one while the first is in
// flight (payout_in_progress), so it can't pay twice.
func (c *Client) CompleteTrustCore(ctx context.Context, reference string) error {
	return c.do(ctx, http.MethodPut, trustCorePath+url.PathEscape(reference)+"/complete", nil, nil)
}

// RefundTrustCore returns an agreement's unreleased money, plus our merchant
// charge, to the client's linked bank account. Asynchronous: wait for
// RefundStatus COMPLETED.
func (c *Client) RefundTrustCore(ctx context.Context, reference string) error {
	return c.do(ctx, http.MethodPut, trustCorePath+url.PathEscape(reference)+"/refund", nil, nil)
}

// ErrNotFound is PayPetal saying, definitively, that a thing doesn't exist.
var ErrNotFound = errors.New("paypetal: not found")

func notFound(err error, code string) error {
	var apiErr *APIError
	if errors.As(err, &apiErr) && (apiErr.Code == code || (apiErr.Code == "" && apiErr.HTTPStatus == http.StatusNotFound)) {
		return ErrNotFound
	}
	return err
}

// IsCode reports whether err is PayPetal refusing with this error code.
func IsCode(err error, code string) bool {
	var apiErr *APIError
	return errors.As(err, &apiErr) && apiErr.Code == code
}
