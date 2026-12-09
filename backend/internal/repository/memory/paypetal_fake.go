package memory

import (
	"context"
	"fmt"
	"sync"

	"gigpurse/internal/paypetal"
)

// PayPetalFake is an in-memory stand-in for the real PayPetal client, used
// only by tests. It follows PayPetal's documented rules: an account must be
// resolved before it's linked, an agreement only exists once it's paid, and a
// second transfer is refused while one is in flight. PayCore stands in for the
// client completing PayPetal's checkout, which a test can't drive for real.
type PayPetalFake struct {
	mu        sync.Mutex
	customers []paypetal.Customer
	// RejectAccount is an account number the bank lookup refuses.
	RejectAccount string
	nextID        int

	trustcores map[string]*trustCoreFake
	linked     map[string]string
	// PayoutDown makes agreement lookups fail.
	PayoutDown bool
	// Creates, Completes and Refunds count calls that did something, so tests
	// can prove nothing is funded or sent twice.
	Creates, Completes, Refunds int

	// Client-funded TrustCore (paypetal_fake_core.go).
	checkouts map[string]*checkoutFake
	validated map[string]bool
	// LastCore is the last TrustCore checkout asked for.
	LastCore paypetal.CreateTrustCoreInput
	// AccountHolder overrides the name bank lookups return.
	AccountHolder string
	// CreateErr fails the next TrustCore create, which still goes through.
	CreateErr error
	moveErr   error
	moveDone  bool

	// Stages of paid agreements (paypetal_fake_stages.go), and how many
	// stage releases were started.
	stageState    map[string][]paypetal.TrustCoreMilestone
	StageReleases int
}

func NewPayPetalFake() *PayPetalFake {
	return &PayPetalFake{}
}

var _ paypetal.API = (*PayPetalFake)(nil)

func (f *PayPetalFake) CreateCustomer(ctx context.Context, fullname, email, phone string) (string, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.nextID++
	id := fmt.Sprintf("cust_fake_%d", f.nextID)
	f.customers = append(f.customers, paypetal.Customer{CustomerID: id, Fullname: fullname, Email: email, PhoneNumber: phone})
	return id, nil
}

func (f *PayPetalFake) CustomerExists(ctx context.Context, customerID string) (bool, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	for _, c := range f.customers {
		if c.CustomerID == customerID {
			return true, nil
		}
	}
	return false, nil
}

// ForgetCustomers drops every customer — standing in for GigPurse being pointed at a different PayPetal environment, where IDs
// stored from the old one mean nothing.
func (f *PayPetalFake) ForgetCustomers() {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.customers = nil
}

func (f *PayPetalFake) UpdateCustomer(ctx context.Context, customerID, fullname, email, phone string) error {
	return nil
}

func (f *PayPetalFake) ListCustomers(ctx context.Context) ([]paypetal.Customer, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	return append([]paypetal.Customer(nil), f.customers...), nil
}

func (f *PayPetalFake) ListBanks(ctx context.Context) ([]paypetal.Bank, error) {
	return []paypetal.Bank{{Name: "Fake Test Bank", Code: "000"}}, nil
}

func (f *PayPetalFake) ValidateBankAccount(ctx context.Context, accountNumber, bankCode string) (string, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	if accountNumber == f.RejectAccount {
		return "", &paypetal.APIError{HTTPStatus: 400, Code: "request_failed", Message: "Account verification failed"}
	}
	if f.validated == nil {
		f.validated = map[string]bool{}
	}
	f.validated[bankCode+"/"+accountNumber] = true
	if f.AccountHolder != "" {
		return f.AccountHolder, nil
	}
	return "Test Account Holder", nil
}
