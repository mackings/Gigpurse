package paypetal

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"testing"
)

// Request bodies, paths and responses as PayPetal's docs give them for payout
// accounts and a TrustCore agreement's state, release and refund.
func TestTrustCoreAccountsAndStateWireFormat(t *testing.T) {
	type call struct {
		method, path string
		body         map[string]any
	}
	var calls []call
	var replies []string
	status := []int{}
	c := newTestClient(t, func(w http.ResponseWriter, r *http.Request) {
		var body map[string]any
		raw, _ := io.ReadAll(r.Body)
		_ = json.Unmarshal(raw, &body)
		calls = append(calls, call{r.Method, r.URL.RequestURI(), body})
		code, reply := http.StatusOK, replies[0]
		if len(status) > 0 {
			code, status = status[0], status[1:]
		}
		replies = replies[1:]
		w.WriteHeader(code)
		fmt.Fprint(w, reply)
	})
	ctx := context.Background()
	last := func(m, p string) call {
		t.Helper()
		got := calls[len(calls)-1]
		if got.method != m || got.path != p {
			t.Fatalf("got %s %s, want %s %s", got.method, got.path, m, p)
		}
		return got
	}

	// Linking a payout account: add, or replace one that's already there.
	linked := `{"status":"success","responseCode":"00","message":"Operation successful","responseData":{"accountName":"Tunde Bakare","accountNumber":"0123456789","bankName":"Guaranty Trust Bank","bankCode":"000013"}}`
	replies = []string{linked}
	if err := c.LinkPayoutAccount(ctx, "cust_1", "0123456789", "000013"); err != nil {
		t.Fatal(err)
	}
	if b := last("POST", "/api/v1/escrow/payout-accounts/cust_1").body; fmt.Sprint(b) != fmt.Sprint(map[string]any{"accountNumber": "0123456789", "bankCode": "000013"}) {
		t.Fatalf("body %v", b)
	}
	replies, status = []string{`{"status":"error","responseCode":"400","message":"A bank account has already been added for this customer","responseData":{"type":"conflict_error","code":"a_bank_account_has_already_been_added_for_this_customer","message":"A bank account has already been added for this customer","param":null}}`, linked}, []int{400, 200}
	if err := c.LinkPayoutAccount(ctx, "cust_1", "2045817736", "000014"); err != nil {
		t.Fatal(err)
	}
	last("PUT", "/api/v1/escrow/payout-accounts/cust_1")

	// State, transfer, refund.
	replies = []string{`{"status":"success","responseCode":"00","message":"Records retrieved","responseData":{"reference":"ptms1","transactionId":"T1","currency":"NGN","amount":450,"merchantChargeAmount":0,"description":"d","payerCustomer":null,"receiverCustomer":{"fullname":"Tunde","customerId":"cust_1","email":"t@x","phoneNumber":"+234","createdAt":"2026-11-16T09:03:27.115+00:00"},"status":"ONGOING","feePayer":"MERCHANT","payoutStatus":"NONE","refundStatus":"NONE","createdAt":"2026-11-16T10:02:33.147+00:00"}}`}
	tc, err := c.GetTrustCore(ctx, "ptms1")
	if err != nil || tc.Amount != 450 || tc.CustomerID != "cust_1" || tc.PayoutStatus != "NONE" || tc.RefundStatus != "NONE" || tc.Status != "ONGOING" {
		t.Fatalf("%#v %v", tc, err)
	}
	last("GET", "/api/v1/escrow/trustcore/ptms1")
	replies, status = []string{`{"status":"error","responseCode":"404","message":"No agreement found with reference or transaction id 'ptms2'.","responseData":{"type":"resource_not_found","code":"agreement_not_found","message":"No agreement found","param":null}}`}, []int{404}
	if _, err := c.GetTrustCore(ctx, "ptms2"); !errors.Is(err, ErrNotFound) {
		t.Fatalf("want ErrNotFound, got %v", err)
	}
	replies, status = []string{`{"status":"error","responseCode":"500","message":"Internal error"}`}, []int{500}
	if _, err := c.GetTrustCore(ctx, "ptms1"); err == nil || errors.Is(err, ErrNotFound) {
		t.Fatalf("an outage must not read as not found, got %v", err)
	}

	replies = []string{`{"status":"success","responseCode":"00","message":"Payout initiated successfully","responseData":{"reference":"ptms1","payoutStatus":"PENDING","payoutAmount":450}}`}
	if err := c.CompleteTrustCore(ctx, "ptms1"); err != nil {
		t.Fatal(err)
	}
	last("PUT", "/api/v1/escrow/trustcore/ptms1/complete")
	replies = []string{`{"status":"success","responseCode":"00","message":"Refund initiated successfully","responseData":{"reference":"ptms1","refundStatus":"PENDING"}}`}
	if err := c.RefundTrustCore(ctx, "ptms1"); err != nil {
		t.Fatal(err)
	}
	last("PUT", "/api/v1/escrow/trustcore/ptms1/refund")
}
