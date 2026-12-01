package mongodb

import (
	"context"
	"errors"
	"time"

	"gigpurse/internal/domain"

	"go.mongodb.org/mongo-driver/bson"
	"go.mongodb.org/mongo-driver/mongo"
	"go.mongodb.org/mongo-driver/mongo/options"
)

type escrowCodeRepository struct {
	collection *mongo.Collection
}

func NewEscrowCodeRepository(db *mongo.Database) domain.EscrowCodeRepository {
	return &escrowCodeRepository{collection: db.Collection("escrow_codes")}
}

func (r *escrowCodeRepository) Put(ctx context.Context, c *domain.EscrowCode) error {
	_, err := r.collection.ReplaceOne(ctx, bson.M{"_id": c.ID}, c, options.Replace().SetUpsert(true))
	return err
}

func (r *escrowCodeRepository) Get(ctx context.Context, id string) (*domain.EscrowCode, error) {
	return decodeCode(r.collection.FindOne(ctx, bson.M{"_id": id}))
}

func (r *escrowCodeRepository) Attempt(ctx context.Context, id string, now time.Time, maxAttempts int) (*domain.EscrowCode, error) {
	return decodeCode(r.collection.FindOneAndUpdate(ctx,
		bson.M{"_id": id, "expires_at": bson.M{"$gt": now}, "attempts": bson.M{"$lt": maxAttempts}},
		bson.M{"$inc": bson.M{"attempts": 1}},
		options.FindOneAndUpdate().SetReturnDocument(options.After),
	))
}

func (r *escrowCodeRepository) Consume(ctx context.Context, id, hash string) (bool, error) {
	res, err := r.collection.DeleteOne(ctx, bson.M{"_id": id, "hash": hash})
	if err != nil {
		return false, err
	}
	return res.DeletedCount == 1, nil
}

func decodeCode(res *mongo.SingleResult) (*domain.EscrowCode, error) {
	var c domain.EscrowCode
	if err := res.Decode(&c); err != nil {
		if errors.Is(err, mongo.ErrNoDocuments) {
			return nil, nil
		}
		return nil, err
	}
	return &c, nil
}
