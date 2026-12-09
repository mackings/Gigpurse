package domain

import (
	"context"
	"time"
)

// EscrowAgreement mirrors one PayPetal escrow agreement locally, scoped
// to whichever GigPurse concept already has two fixed parties: a whole-job
// hire (ScopeType "job_hire", ScopeID = JobApplication.ID) or a milestone
// (ScopeType "milestone", ScopeID = Milestone.ID). Status/PayoutStatus/
// RefundStatus mirror PayPetal's own vocabulary exactly (PENDING, ONGOING,
// COMPLETED, ...) rather than translating it, since every write to these
// fields comes from re-fetching PayPetal as the source of truth — see
// paypetal_helpers.go and the webhook handler.
type EscrowAgreement struct {
	ID          string `json:"id" bson:"_id"`
	ReferenceID string `json:"reference_id" bson:"reference_id"` // "tc{milestoneID}" (TrustCore) or "ms{milestoneID}" (TrustVault); "ms:{milestoneID}" and "job-hire:{applicationID}" are old
	ScopeType   string `json:"scope_type" bson:"scope_type"`     // "job_hire" | "milestone"
	ScopeID     string `json:"scope_id" bson:"scope_id"`
	ContractID  string `json:"contract_id,omitempty" bson:"contract_id,omitempty"`

	// PayPetal-side identities — never serialized to the frontend.
	InitiatorCustomerID    string `json:"-" bson:"initiator_customer_id"`
	CounterpartyCustomerID string `json:"-" bson:"counterparty_customer_id"`

	InitiatorUserID    string `json:"initiator_user_id" bson:"initiator_user_id"`
	CounterpartyUserID string `json:"counterparty_user_id" bson:"counterparty_user_id"`
	// AmountNaira is what's actually escrowed and released to the
	// counterparty on completion — the agreed price minus GigPurse's
	// commission (see usecase.TalentTakeHome). PlatformFeeNaira is
	// GigPurse's cut, billed to the initiator on top of AmountNaira as a
	// part of the payment (see usecase.PlatformFee) — captured here at
	// creation time rather than recomputed later, so a past agreement's
	// numbers stay accurate even if the rates change going forward.
	AmountNaira      float64 `json:"amount" bson:"amount_naira"`
	PlatformFeeNaira float64 `json:"platform_fee" bson:"platform_fee_naira"`
	// PayPetalFeeNaira is PayPetal's own fee when it came out of AmountNaira
	// (TrustCore, feePayer MERCHANT). AmountNaira is already net of it.
	PayPetalFeeNaira float64 `json:"paypetal_fee,omitempty" bson:"paypetal_fee_naira,omitempty"`

	// Provider is "trustcore". Records from earlier systems ("trustvault",
	// or "" before that) are kept as history and nothing acts on them.
	Provider string `json:"provider,omitempty" bson:"provider,omitempty"`

	// PayPetalReference is PayPetal's own reference for this agreement.
	PayPetalReference string `json:"-" bson:"paypetal_reference,omitempty"`

	Status       string `json:"status" bson:"status"`               // PENDING, ONGOING, ...
	PayoutStatus string `json:"payout_status" bson:"payout_status"` // NONE, PENDING, COMPLETED, ...
	RefundStatus string `json:"refund_status" bson:"refund_status"` // NONE, PENDING, COMPLETED, ...

	// Every change to a TrustCore record after it's created
	// goes through UpdateIfUnchanged, which checks and bumps Rev.
	//
	// Intent is where the money has been told to go: "release" (the talent)
	// or "refund" (the client). It's set once and never changed. Settled is
	// set only when PayPetal says the money has arrived.
	Intent string `json:"-" bson:"intent,omitempty"`
	// Stages are the parts of a staged payment as PayPetal holds them, in
	// release order. StagesMoving is set while one is on its way to the bank
	// (or failed and is being retried), so the reconciler keeps checking.
	Stages []EscrowStage `json:"-" bson:"stages,omitempty"`
	// StagesWanted is how many stages the client has released so far.
	StagesWanted int  `json:"-" bson:"stages_wanted,omitempty"`
	StagesMoving bool `json:"-" bson:"stages_moving,omitempty"`
	Settled      bool `json:"-" bson:"settled,omitempty"`
	// PaymentStatus is the checkout's last known status: PENDING, SUCCESS,
	// FAIL, REFUND or CANCEL.
	PaymentStatus string `json:"-" bson:"payment_status,omitempty"`
	// MoveError is why the money hasn't moved yet, for admins. It's retried
	// at MoveRetryAt, or once the payee changes the bank account they had
	// at MoveAccountSeen when MoveWaiting is "account".
	MoveError       string     `json:"-" bson:"move_error,omitempty"`
	MoveFailures    int        `json:"-" bson:"move_failures,omitempty"`
	MoveRetryAt     *time.Time `json:"-" bson:"move_retry_at,omitempty"`
	MoveWaiting     string     `json:"-" bson:"move_waiting,omitempty"`
	MoveAccountSeen time.Time  `json:"-" bson:"move_account_seen,omitempty"`
	// Held: PayPetal's record doesn't match ours, so nothing is moved. It
	// clears by itself if they match again.
	Held bool `json:"-" bson:"held,omitempty"`
	Rev  int  `json:"-" bson:"rev"`

	CreatedAt time.Time `json:"created_at" bson:"created_at"`
	UpdatedAt time.Time `json:"updated_at" bson:"updated_at"`
}

// EscrowPayment is one TrustCore payment, for the admin page.
type EscrowPayment struct {
	ReferenceID   string    `json:"reference_id"`
	ContractID    string    `json:"contract_id"`
	Title         string    `json:"title"`
	ClientName    string    `json:"client_name"`
	TalentName    string    `json:"talent_name"`
	ClientPaid    float64   `json:"client_paid"` // talent's share + GigPurse's fee (PayPetal's fee, if added, is on top)
	TalentAmount  float64   `json:"talent_amount"`
	GigPurseFee   float64   `json:"gigpurse_fee"`
	PayPetalFee   float64   `json:"paypetal_fee,omitempty"` // only when taken from the escrow
	Stage         string    `json:"stage"`                  // awaiting_payment, held, releasing, released, refunding, refunded
	Problem       string    `json:"problem,omitempty"`
	NeedsChecking bool      `json:"needs_checking,omitempty"`
	CreatedAt     time.Time `json:"created_at"`
	LastChangedAt time.Time `json:"last_changed_at"`
}

// EscrowAttention is a TrustCore payment that's stuck, for the admin page.
type EscrowAttention struct {
	ReferenceID string     `json:"reference_id"`
	ContractID  string     `json:"contract_id"`
	Title       string     `json:"title"`
	Intent      string     `json:"intent,omitempty"` // "release", "refund", or "" before it's confirmed as paid
	Amount      float64    `json:"amount"`
	Error       string     `json:"error"`
	Held        bool       `json:"held"`
	RetryAt     *time.Time `json:"retry_at,omitempty"`
}

// EscrowStage is one stage of a staged TrustCore payment. Amount is what the
// talent receives for it. Status is PayPetal's: PENDING, PROCESSING,
// COMPLETED, FAILED or REFUNDED. Started and Recorded are set once the talent
// has been told it's on its way, and once its arrival is recorded and told.
type EscrowStage struct {
	PayPetalID string  `bson:"paypetal_id,omitempty"`
	Title      string  `bson:"title"`
	Amount     float64 `bson:"amount"`
	Status     string  `bson:"status"`
	Started    bool    `bson:"started,omitempty"`
	Recorded   bool    `bson:"recorded,omitempty"`
}

// StagesReleased reports whether any stage has been paid out or is on its
// way. PayPetal won't refund an agreement after that.
func (a *EscrowAgreement) StagesReleased() bool {
	for _, s := range a.Stages {
		if s.Status != "" && s.Status != "PENDING" {
			return true
		}
	}
	return false
}

// RefundTotal is what a refund returns: what's escrowed for the talent plus
// GigPurse's fee. PayPetal's own fee is never refunded, whether it was added
// to the checkout or taken out of the escrowed amount.
func (a *EscrowAgreement) RefundTotal() float64 {
	return a.AmountNaira + a.PlatformFeeNaira
}

// IsCore reports whether this money is in TrustCore, where GigPurse decides
// when to release it (straight to the talent's bank) or refund it.
func (a *EscrowAgreement) IsCore() bool { return a.Provider == ProviderCore }

const (
	ProviderCore = "trustcore"

	IntentRelease = "release"
	IntentRefund  = "refund"
)

type EscrowAgreementRepository interface {
	Create(ctx context.Context, a *EscrowAgreement) error
	GetByReference(ctx context.Context, referenceID string) (*EscrowAgreement, error)
	Update(ctx context.Context, a *EscrowAgreement) error
	// UpdateIfUnchanged saves a only if nobody else has saved it since it
	// was read, and reports whether it did.
	UpdateIfUnchanged(ctx context.Context, a *EscrowAgreement) (bool, error)
	// ListMoving finds TrustCore agreements told to release or refund whose
	// money hasn't arrived yet, or with a stage on its way.
	ListMoving(ctx context.Context) ([]*EscrowAgreement, error)
	// ListNeedingAttention finds unsettled TrustCore agreements with a
	// MoveError.
	ListNeedingAttention(ctx context.Context) ([]*EscrowAgreement, error)
	// ListRecentCore returns the newest TrustCore agreements first.
	ListRecentCore(ctx context.Context, limit int) ([]*EscrowAgreement, error)
	// ListStalePending finds agreements still awaiting payment past a
	// cutoff, for the abandoned-checkout sweep to revert.
	ListStalePending(ctx context.Context, olderThan time.Time) ([]*EscrowAgreement, error)
	// ListPending finds every agreement not yet finalized, any age — the
	// reconciler polls these against PayPetal directly and finalizes
	// whichever have actually gone ONGOING. This is what confirmation
	// actually depends on: PayPetal's webhook has no documented registration
	// mechanism, so there's no way to confirm it's even configured, and a
	// user's browser closing mid-checkout can't be relied on to keep polling.
	ListPending(ctx context.Context) ([]*EscrowAgreement, error)
	// ListByInitiator finds every agreement this user paid into — the
	// client's wallet page sums these into "currently in escrow".
	ListByInitiator(ctx context.Context, userID string) ([]*EscrowAgreement, error)
}
