package mongodb

import (
	"context"
	"time"

	"gigpurse/internal/domain"

	"go.mongodb.org/mongo-driver/bson"
	"go.mongodb.org/mongo-driver/bson/primitive"
	"go.mongodb.org/mongo-driver/mongo"
	"go.mongodb.org/mongo-driver/mongo/options"
)

type escrowAgreementRepository struct {
	collection *mongo.Collection
}

func NewEscrowAgreementRepository(db *mongo.Database) domain.EscrowAgreementRepository {
	return &escrowAgreementRepository{collection: db.Collection("escrow_agreements")}
}

func (r *escrowAgreementRepository) Create(ctx context.Context, a *domain.EscrowAgreement) error {
	if a.ID == "" {
		a.ID = primitive.NewObjectID().Hex()
	}
	now := time.Now()
	a.CreatedAt = now
	a.UpdatedAt = now
	_, err := r.collection.InsertOne(ctx, a)
	return err
}

func (r *escrowAgreementRepository) GetByReference(ctx context.Context, referenceID string) (*domain.EscrowAgreement, error) {
	var a domain.EscrowAgreement
	err := r.collection.FindOne(ctx, bson.M{"reference_id": referenceID}).Decode(&a)
	if err != nil {
		return nil, err
	}
	return &a, nil
}

func (r *escrowAgreementRepository) Update(ctx context.Context, a *domain.EscrowAgreement) error {
	a.UpdatedAt = time.Now()
	_, err := r.collection.ReplaceOne(ctx, bson.M{"_id": a.ID}, a)
	return err
}

func (r *escrowAgreementRepository) ListByInitiator(ctx context.Context, userID string) ([]*domain.EscrowAgreement, error) {
	cursor, err := r.collection.Find(ctx, bson.M{"initiator_user_id": userID})
	if err != nil {
		return nil, err
	}
	defer cursor.Close(ctx)

	var agreements []*domain.EscrowAgreement
	for cursor.Next(ctx) {
		var a domain.EscrowAgreement
		if err := cursor.Decode(&a); err != nil {
			return nil, err
		}
		agreements = append(agreements, &a)
	}
	return agreements, cursor.Err()
}

func (r *escrowAgreementRepository) ListPending(ctx context.Context) ([]*domain.EscrowAgreement, error) {
	cursor, err := r.collection.Find(ctx, bson.M{"status": "PENDING"})
	if err != nil {
		return nil, err
	}
	defer cursor.Close(ctx)

	var agreements []*domain.EscrowAgreement
	for cursor.Next(ctx) {
		var a domain.EscrowAgreement
		if err := cursor.Decode(&a); err != nil {
			return nil, err
		}
		agreements = append(agreements, &a)
	}
	return agreements, cursor.Err()
}

func (r *escrowAgreementRepository) ListStalePending(ctx context.Context, olderThan time.Time) ([]*domain.EscrowAgreement, error) {
	cursor, err := r.collection.Find(ctx, bson.M{
		"status":     "PENDING",
		"created_at": bson.M{"$lt": olderThan},
	})
	if err != nil {
		return nil, err
	}
	defer cursor.Close(ctx)

	var agreements []*domain.EscrowAgreement
	for cursor.Next(ctx) {
		var a domain.EscrowAgreement
		if err := cursor.Decode(&a); err != nil {
			return nil, err
		}
		agreements = append(agreements, &a)
	}
	return agreements, cursor.Err()
}

func (r *escrowAgreementRepository) UpdateIfUnchanged(ctx context.Context, a *domain.EscrowAgreement) (bool, error) {
	next := *a
	next.Rev++
	next.UpdatedAt = time.Now()
	res, err := r.collection.ReplaceOne(ctx, bson.M{"_id": a.ID, "rev": a.Rev}, &next)
	if err != nil || res.MatchedCount != 1 {
		return false, err
	}
	*a = next
	return true, nil
}

func (r *escrowAgreementRepository) ListMoving(ctx context.Context) ([]*domain.EscrowAgreement, error) {
	return r.find(ctx, bson.M{
		"provider": domain.ProviderCore,
		"$or": bson.A{
			bson.M{"intent": bson.M{"$in": bson.A{domain.IntentRelease, domain.IntentRefund}}},
			bson.M{"stages_moving": true},
		},
		"settled": bson.M{"$ne": true},
	})
}

func (r *escrowAgreementRepository) ListNeedingAttention(ctx context.Context) ([]*domain.EscrowAgreement, error) {
	return r.find(ctx, bson.M{
		"provider":   domain.ProviderCore,
		"move_error": bson.M{"$gt": ""},
		"settled":    bson.M{"$ne": true},
	})
}

func (r *escrowAgreementRepository) find(ctx context.Context, filter bson.M) ([]*domain.EscrowAgreement, error) {
	cursor, err := r.collection.Find(ctx, filter)
	if err != nil {
		return nil, err
	}
	var out []*domain.EscrowAgreement
	if err := cursor.All(ctx, &out); err != nil {
		return nil, err
	}
	return out, nil
}

func (r *escrowAgreementRepository) ListRecentCore(ctx context.Context, limit int) ([]*domain.EscrowAgreement, error) {
	cursor, err := r.collection.Find(ctx, bson.M{"provider": domain.ProviderCore},
		options.Find().SetSort(bson.D{{Key: "created_at", Value: -1}}).SetLimit(int64(limit)))
	if err != nil {
		return nil, err
	}
	var out []*domain.EscrowAgreement
	if err := cursor.All(ctx, &out); err != nil {
		return nil, err
	}
	return out, nil
}
