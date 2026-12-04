package paypetal

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"testing"
	"time"
)

// Requests and responses as PayPetal's docs give them.
func TestTrustCoreWireFormat(t *testing.T) {
	var method, path, reply string
	var body map[string]any
	status, retryAfter := http.StatusOK, ""
	c := newTestClient(t, func(w http.ResponseWriter, r *http.Request) {
		method, path, body = r.Method, r.URL.RequestURI(), nil
		raw, _ := io.ReadAll(r.Body)
		_ = json.Unmarshal(raw, &body)
		if retryAfter != "" {
			w.Header().Set("Retry-After", retryAfter)
		}
		w.WriteHeader(status)
		fmt.Fprint(w, reply)
	})
	ctx := context.Background()

	reply = `{"status":"success","responseCode":"00","message":"Records retrieved","responseData":{"paymentUrl":"https://sandbox.paypetalhq.xyz/pay?pid=tc1","data":{"currency":"NGN","amount":180,"fee":0,"otherFee":30,"totalAmount":210,"transactionId":"T1","reference":"tc1","status":"PENDING","operationType":"TRUSTCORE","paymentMethod":"PENDING"}}}`
	in := CreateTrustCoreInput{ReferenceID: "tc1", PayerID: "cust_client", PayeeID: "cust_talent", Amount: "180.00", MerchantCharge: "30.00",
		Description: "d", RedirectURL: "https://g/r", Metadata: map[string]string{"milestoneId": "1"}}
	out, err := c.CreateTrustCore(ctx, in)
	if err != nil || out.PaymentURL != "https://sandbox.paypetalhq.xyz/pay?pid=tc1" || out.Reference != "tc1" || out.Amount != 180 || out.MerchantCharge == nil || *out.MerchantCharge != 30 {
		t.Fatalf("%+v %v", out, err)
	}
	want := map[string]any{"referenceId": "tc1", "initiator": "cust_client", "counterparty": "cust_talent", "currency": "NGN", "amount": "180.00",
		"merchantCharge": "30.00", "description": "d", "redirectUrl": "https://g/r", "metadata": map[string]any{"milestoneId": "1"}}
	if method != "POST" || path != "/api/v1/escrow/trustcores" || fmt.Sprint(body) != fmt.Sprint(want) {
		t.Fatalf("%s %s %v", method, path, body)
	}
	in.MerchantCharge = ""
	if _, err := c.CreateTrustCore(ctx, in); err != nil {
		t.Fatal(err)
	}
	if _, sent := body["merchantCharge"]; sent {
		t.Fatal("no fee means no merchantCharge")
	}

	reply = `{"status":"success","responseCode":"00","message":"successful","responseData":{"transactionId":"T1","reference":"tc1","status":"SUCCESS","totalAmount":210,"operationType":"TRUSTCORE"}}`
	if got, err := c.GetTransaction(ctx, "tc1"); err != nil || got != "SUCCESS" || method != "GET" || path != "/api/v1/transaction/tc1" {
		t.Fatalf("%q %v %s %s", got, err, method, path)
	}

	reply = `{"status":"success","responseData":{"reference":"tc1","amount":180,"merchantChargeAmount":30,"payerCustomer":{"customerId":"cust_client"},"receiverCustomer":{"customerId":"cust_talent"},"status":"ONGOING","feePayer":"MERCHANT","payoutStatus":"NONE","refundStatus":"NONE"}}`
	tc, err := c.GetTrustCore(ctx, "tc1")
	if err != nil || tc.FeePayer != "MERCHANT" || tc.Amount != 180 || tc.MerchantCharge != 30 || tc.PayerID != "cust_client" || tc.CustomerID != "cust_talent" {
		t.Fatalf("%+v %v", tc, err)
	}

	status, reply = 404, `{"status":"error","responseCode":"404","message":"Transaction ID not found","responseData":{"type":"resource_not_found","code":"transaction_id_not_found","message":"Transaction ID not found","param":null}}`
	if _, err := c.GetTransaction(ctx, "x"); !errors.Is(err, ErrNotFound) {
		t.Fatalf("want ErrNotFound, got %v", err)
	}

	status, retryAfter, reply = 429, "42", `{"status":"error","responseCode":"429","message":"Too many requests.","responseData":{"type":"rate_limit_error","code":"rate_limited","message":"Too many requests.","param":null}}`
	var apiErr *APIError
	if err := c.CompleteTrustCore(ctx, "tc1"); !errors.As(err, &apiErr) || apiErr.Code != "rate_limited" || apiErr.RetryAfter != 42*time.Second {
		t.Fatalf("want to wait 42s, got %+v", apiErr)
	}
}

func TestValidSignature(t *testing.T) {
	// HMAC-SHA256 of this body with key "secret", worked out separately:
	//   printf '{"a":1}' | openssl dgst -sha256 -hmac secret
	body, good := []byte(`{"a":1}`), "aa9e2e3575f5d7098b6caccd790888c36d5fdb63342a73bada2d6a51747a8494"
	if !ValidSignature("secret", body, good) {
		t.Fatal("expected a valid signature accepted")
	}
	for name, ok := range map[string]bool{
		"changed body": ValidSignature("secret", []byte(`{"a": 1}`), good),
		"wrong key":    ValidSignature("other", body, good),
		"no key":       ValidSignature("", body, good),
		"no signature": ValidSignature("secret", body, ""),
		"cut short":    ValidSignature("secret", body, good[:32]),
	} {
		if ok {
			t.Errorf("%s: accepted", name)
		}
	}
}
