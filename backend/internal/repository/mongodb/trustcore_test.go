package mongodb

import (
	"context"
	"os"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"gigpurse/internal/domain"

	"go.mongodb.org/mongo-driver/mongo"
	"go.mongodb.org/mongo-driver/mongo/options"
)

// The guarantees TrustCore's safety rests on, checked against a real MongoDB.
// Set MONGO_TEST_URI to a throwaway server to run it.
func TestTrustCoreStorage(t *testing.T) {
	uri := os.Getenv("MONGO_TEST_URI")
	if uri == "" {
		t.Skip("MONGO_TEST_URI not set")
	}
	ctx := context.Background()
	client, err := mongo.Connect(ctx, options.Client().ApplyURI(uri))
	if err != nil {
		t.Fatal(err)
	}
	db := client.Database("gigpurse_storage_test")
	_ = db.Drop(ctx)
	t.Cleanup(func() { _ = db.Drop(ctx); _ = client.Disconnect(ctx) })

	// together runs fn 20 times at once and counts how many report success.
	together := func(fn func() bool) int {
		var wins atomic.Int32
		var wg sync.WaitGroup
		for range 20 {
			wg.Add(1)
			go func() {
				defer wg.Done()
				if fn() {
					wins.Add(1)
				}
			}()
		}
		wg.Wait()
		return int(wins.Load())
	}

	escrow := NewEscrowAgreementRepository(db)
	a := domain.EscrowAgreement{ID: "tc1", ReferenceID: "tc1", Provider: domain.ProviderCore, Status: "ONGOING"}
	if err := escrow.Create(ctx, &a); err != nil {
		t.Fatal(err)
	}
	again := domain.EscrowAgreement{ID: "tc1", ReferenceID: "tc1"}
	if escrow.Create(ctx, &again) == nil {
		t.Fatal("a reference can only have one record")
	}
	if moving, _ := escrow.ListMoving(ctx); len(moving) != 0 {
		t.Fatalf("nothing has been told to move, got %d", len(moving))
	}
	if n := together(func() bool {
		mine := a
		mine.Intent = domain.IntentRelease
		ok, err := escrow.UpdateIfUnchanged(ctx, &mine)
		return err == nil && ok
	}); n != 1 {
		t.Fatalf("expected one of 20 saves from the same version to win, got %d", n)
	}
	cur, err := escrow.GetByReference(ctx, "tc1")
	if err != nil || cur.Intent != domain.IntentRelease || cur.Rev != 1 {
		t.Fatalf("%+v %v", cur, err)
	}
	if moving, err := escrow.ListMoving(ctx); err != nil || len(moving) != 1 {
		t.Fatalf("expected it listed as moving, got %d %v", len(moving), err)
	}
	if stuck, err := escrow.ListNeedingAttention(ctx); err != nil || len(stuck) != 0 {
		t.Fatalf("nothing is stuck, got %d %v", len(stuck), err)
	}
	cur.MoveError = "x"
	if ok, err := escrow.UpdateIfUnchanged(ctx, cur); err != nil || !ok || cur.Rev != 2 {
		t.Fatal(ok, err, cur.Rev)
	}
	if stuck, err := escrow.ListNeedingAttention(ctx); err != nil || len(stuck) != 1 {
		t.Fatalf("expected it flagged, got %d %v", len(stuck), err)
	}
	cur.Settled = true
	_, _ = escrow.UpdateIfUnchanged(ctx, cur)
	moving, _ := escrow.ListMoving(ctx)
	stuck, _ := escrow.ListNeedingAttention(ctx)
	if len(moving)+len(stuck) != 0 {
		t.Fatalf("a settled payment is finished, got %d moving and %d stuck", len(moving), len(stuck))
	}

	wallet := NewWalletRepository(db)
	if n := together(func() bool {
		return wallet.AddTransactionOnce(ctx, &domain.Transaction{ID: "tc1:payment_received", UserID: "u", Amount: 180}) == nil
	}); n != 20 {
		t.Fatalf("adding one that's already there isn't an error, got %d of 20", n)
	}
	if txs, _ := wallet.ListTransactions(ctx, "u"); len(txs) != 1 {
		t.Fatalf("expected it recorded once, got %d", len(txs))
	}

	milestones := NewMilestoneRepository(db)
	m := domain.Milestone{ID: "m1", Status: "funded"}
	if err := milestones.Create(ctx, &m); err != nil {
		t.Fatal(err)
	}
	if ok, _ := milestones.CompareAndSwapStatus(ctx, "m1", "funded", "releasing"); !ok {
		t.Fatal("setup failed")
	}
	if ok, err := milestones.UpdateIfStatus(ctx, &m, "funded"); err != nil || ok {
		t.Fatalf("an out-of-date milestone was saved: %v %v", ok, err)
	}
	if got, _ := milestones.GetByID(ctx, "m1"); got.Status != "releasing" {
		t.Fatalf("got %q", got.Status)
	}

	codes := NewEscrowCodeRepository(db)
	if c, err := codes.Get(ctx, "none"); c != nil || err != nil {
		t.Fatal(c, err)
	}
	now := time.Now()
	code := &domain.EscrowCode{ID: "tc1:release", Hash: "h", SentAt: now, ExpiresAt: now.Add(time.Minute)}
	for range 2 { // the second replaces the first
		if err := codes.Put(ctx, code); err != nil {
			t.Fatal(err)
		}
	}
	if n := together(func() bool { c, err := codes.Attempt(ctx, code.ID, now, 5); return err == nil && c != nil }); n != 5 {
		t.Fatalf("expected 5 tries allowed out of 20 at once, got %d", n)
	}
	if c, err := codes.Attempt(ctx, code.ID, now.Add(2*time.Minute), 100); c != nil || err != nil {
		t.Fatal("an expired code was usable", c, err)
	}
	if ok, _ := codes.Consume(ctx, code.ID, "other"); ok {
		t.Fatal("a replaced code's hash must not use up the new one")
	}
	if n := together(func() bool { ok, err := codes.Consume(ctx, code.ID, "h"); return err == nil && ok }); n != 1 {
		t.Fatalf("a code works once, got %d", n)
	}
}
