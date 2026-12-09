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
	// Milestones splits Amount into stages released one at a time, in this
	// order. Their amounts must add up exactly to Amount. Empty for one
	// release of the whole amount.
	Milestones []TrustCoreMilestoneInput
}

// TrustCoreMilestoneInput is one stage of an agreement, as created.
type TrustCoreMilestoneInput struct {
	Amount      string // naira, FormatAmount
	Description string
}

// TrustCoreMilestone is one stage of a paid agreement. Status is PENDING,
// PROCESSING (on its way to the bank), COMPLETED, FAILED (release it again
// to retry) or REFUNDED.
type TrustCoreMilestone struct {
	ID          string  `json:"id"`
	Description string  `json:"description"`
	Amount      float64 `json:"amount"`
	Sequence    int     `json:"sequence"`
	Status      string  `json:"status"`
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
	if len(in.Milestones) > 0 {
		stages := make([]map[string]string, len(in.Milestones))
		for i, m := range in.Milestones {
			stages[i] = map[string]string{"amount": m.Amount, "description": m.Description}
		}
		body["milestone"] = map[string]any{"milestones": stages}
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

// ListTrustCoreMilestones returns a paid agreement's stages in release
// order, or none if it wasn't split.
func (c *Client) ListTrustCoreMilestones(ctx context.Context, reference string) ([]TrustCoreMilestone, error) {
	var out []TrustCoreMilestone
	if err := c.do(ctx, http.MethodGet, "/api/v1/escrow/trustcore/"+url.PathEscape(reference)+"/milestones", nil, &out); err != nil {
		return nil, notFound(err, "agreement_not_found")
	}
	return out, nil
}

// ReleaseTrustCoreMilestone sends one stage to the payee's bank. Stages go in
// order (milestone_out_of_order otherwise), and a bank transfer comes back
// PROCESSING. A FAILED stage is retried by releasing it again.
func (c *Client) ReleaseTrustCoreMilestone(ctx context.Context, reference, milestoneID string) (*TrustCoreMilestone, error) {
	var out struct {
		Milestone TrustCoreMilestone `json:"milestone"`
	}
	path := "/api/v1/escrow/trustcore/" + url.PathEscape(reference) + "/milestones/" + url.PathEscape(milestoneID) + "/release"
	if err := c.do(ctx, http.MethodPut, path, nil, &out); err != nil {
		return nil, err
	}
	return &out.Milestone, nil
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
