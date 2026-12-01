package paypetal

import (
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"net/http"
	"net/url"
)

// Client-funded TrustCore escrow: the client pays into an agreement, and
// releasing it sends the money straight to the talent's bank account. The
// shared calls (GetTrustCore, CompleteTrustCore, RefundTrustCore,
// LinkPayoutAccount) are in payout.go.
// https://paypetal.readme.io/docs/getting-started

// CreateTrustCoreInput is a TrustCore agreement the client will pay into.
// Amount is all the talent's; MerchantCharge is GigPurse's fee, charged to
// the client on top. Both are Naira strings built with FormatAmount.
type CreateTrustCoreInput struct {
	ReferenceID    string
	PayerID        string // the client's customerId ("initiator")
	PayeeID        string // the talent's customerId ("counterparty")
	Amount         string
	MerchantCharge string // "" for none
	Description    string
	RedirectURL    string
	Metadata       map[string]string
}

// TrustCoreCheckout is where the client pays, and what PayPetal will charge.
type TrustCoreCheckout struct {
	PaymentURL    string
	TransactionID string
	Reference     string
	Amount        float64
	// MerchantCharge is nil if PayPetal didn't report one.
	MerchantCharge *float64
}

// CreateTrustCore opens an agreement for the client to pay. Resending a
// reference that hasn't been paid returns the original checkout and ignores
// every other field, so the caller must check the amounts that come back.
// Once it's paid, resending returns agreement_exists.
func (c *Client) CreateTrustCore(ctx context.Context, in CreateTrustCoreInput) (*TrustCoreCheckout, error) {
	body := map[string]any{
		"referenceId":  in.ReferenceID,
		"initiator":    in.PayerID,
		"counterparty": in.PayeeID,
		"currency":     "NGN",
		"amount":       in.Amount,
		"description":  in.Description,
		"redirectUrl":  in.RedirectURL,
	}
	if in.MerchantCharge != "" {
		body["merchantCharge"] = in.MerchantCharge
	}
	if len(in.Metadata) > 0 {
		body["metadata"] = in.Metadata
	}
	var out struct {
		PaymentURL string `json:"paymentUrl"`
		Data       struct {
			TransactionID string   `json:"transactionId"`
			Reference     string   `json:"reference"`
			Amount        float64  `json:"amount"`
			OtherFee      *float64 `json:"otherFee"`
		} `json:"data"`
	}
	if err := c.do(ctx, http.MethodPost, "/api/v1/escrow/trustcores", body, &out); err != nil {
		return nil, err
	}
	return &TrustCoreCheckout{
		PaymentURL: out.PaymentURL, TransactionID: out.Data.TransactionID, Reference: out.Data.Reference,
		Amount: out.Data.Amount, MerchantCharge: out.Data.OtherFee,
	}, nil
}

// GetTransaction returns a payment's status: PENDING, SUCCESS, FAIL, REFUND
// or CANCEL. It's how a client-funded agreement is tracked before it's paid,
// because the agreement itself doesn't exist until then.
func (c *Client) GetTransaction(ctx context.Context, reference string) (status string, err error) {
	var out struct {
		Status string `json:"status"`
	}
	if err := c.do(ctx, http.MethodGet, "/api/v1/transaction/"+url.PathEscape(reference), nil, &out); err != nil {
		return "", notFound(err, "transaction_id_not_found")
	}
	return out.Status, nil
}

// ValidSignature reports whether signature (the X-PayPetal-Signature header)
// is the lowercase hex HMAC-SHA256 of the raw webhook body, keyed with our
// secret key. body must be the exact bytes received, before any parsing.
func ValidSignature(secretKey string, body []byte, signature string) bool {
	if secretKey == "" {
		return false
	}
	got, err := hex.DecodeString(signature)
	if err != nil {
		return false
	}
	mac := hmac.New(sha256.New, []byte(secretKey))
	mac.Write(body)
	return hmac.Equal(mac.Sum(nil), got)
}
