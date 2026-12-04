package http

import (
	"context"
	"encoding/json"
	"io"
	"log"
	"net/http"
	"time"

	"gigpurse/internal/domain"
	"gigpurse/internal/paypetal"
)

// PayPetalWebhookHandler receives PayPetal's TrustCore events, handling them
// the way PayPetal's docs ask:
//   - every request must be signed (X-PayPetal-Signature), checked against the
//     exact bytes received;
//   - it's answered straight away, and the work is done afterwards;
//   - the same event can arrive more than once, or never.
//
// Even a signed payload never decides where money goes. It only says which
// payment to ask PayPetal about, so repeats and out-of-order events are
// harmless, and the reconciler covers any that never arrive.
type PayPetalWebhookHandler struct {
	secretKey   string
	escrowRepo  domain.EscrowAgreementRepository
	milestoneUC domain.MilestoneUsecase
	// Run does the work after the reply. Tests replace it to wait for it.
	Run func(work func())
}

// NewPayPetalWebhookHandler: secretKey is the PayPetal secret key, which is
// also what PayPetal signs webhooks with. Without it every request is refused.
func NewPayPetalWebhookHandler(secretKey string, escrowRepo domain.EscrowAgreementRepository, milestoneUC domain.MilestoneUsecase) *PayPetalWebhookHandler {
	return &PayPetalWebhookHandler{
		secretKey: secretKey, escrowRepo: escrowRepo, milestoneUC: milestoneUC,
		Run: func(work func()) { go work() },
	}
}

// RegisterRoutes is called directly on mux in main.go, deliberately outside
// JWTMiddleware — PayPetal isn't a logged-in GigPurse user.
func (h *PayPetalWebhookHandler) RegisterRoutes(mux *http.ServeMux) {
	mux.HandleFunc("/webhooks/paypetal", h.Handle)
}

const (
	maxWebhookBytes = 1 << 20
	webhookTimeout  = 2 * time.Minute
)

// webhookPayload only extracts which payment to go and check. Every other
// field PayPetal sends (claimed status, amount, etc.) is deliberately ignored.
type webhookPayload struct {
	Reference string `json:"reference"` // our referenceId on TrustCore events
}

func (h *PayPetalWebhookHandler) Handle(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		w.WriteHeader(http.StatusMethodNotAllowed)
		return
	}
	body, err := io.ReadAll(http.MaxBytesReader(w, r.Body, maxWebhookBytes))
	if err != nil {
		w.WriteHeader(http.StatusBadRequest)
		return
	}
	if !paypetal.ValidSignature(h.secretKey, body, r.Header.Get("X-PayPetal-Signature")) {
		log.Printf("paypetal webhook: refused, missing or wrong signature")
		w.WriteHeader(http.StatusUnauthorized)
		return
	}
	var payload webhookPayload
	// Anything signed but unusable still gets a 200: sending it again
	// wouldn't help.
	_ = json.Unmarshal(body, &payload)
	reference := payload.Reference
	w.WriteHeader(http.StatusOK)
	if reference == "" {
		return
	}
	h.Run(func() {
		ctx, cancel := context.WithTimeout(context.Background(), webhookTimeout)
		defer cancel()
		h.check(ctx, reference)
	})
}

func (h *PayPetalWebhookHandler) check(ctx context.Context, reference string) {
	agreement, err := h.escrowRepo.GetByReference(ctx, reference)
	if err != nil || !agreement.IsCore() {
		// Not one of ours, or from a retired system: retrying won't help.
		log.Printf("paypetal webhook: unknown reference %q", reference)
		return
	}
	if agreement.Status == "PENDING" {
		if _, err := h.milestoneUC.FinalizeFund(ctx, reference); err != nil {
			log.Printf("paypetal webhook: FinalizeFund(%s) not yet confirmable: %v", reference, err)
		}
		return
	}
	h.milestoneUC.SyncCore(ctx, reference)
}
