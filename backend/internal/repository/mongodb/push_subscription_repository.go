package mongodb

import (
	"context"

	"gigpurse/internal/domain"

	"go.mongodb.org/mongo-driver/bson"
	"go.mongodb.org/mongo-driver/bson/primitive"
	"go.mongodb.org/mongo-driver/mongo"
	"go.mongodb.org/mongo-driver/mongo/options"
)

type pushSubscriptionRepository struct {
	collection *mongo.Collection
}

func NewPushSubscriptionRepository(db *mongo.Database) domain.PushSubscriptionRepository {
	return &pushSubscriptionRepository{
		collection: db.Collection("push_subscriptions"),
	}
}

// Upsert registers a device for a user. A device belongs to one account at a
// time: when someone signs in to another account on the same browser, its
// registration moves over, so the previous account's alerts stop arriving
// there.
func (r *pushSubscriptionRepository) Upsert(ctx context.Context, sub *domain.PushSubscription) error {
	if _, err := r.collection.DeleteMany(ctx, bson.M{"endpoint": sub.Endpoint, "user_id": bson.M{"$ne": sub.UserID}}); err != nil {
		return err
	}
	if sub.ID == "" {
		sub.ID = primitive.NewObjectID().Hex()
	}
	_, err := r.collection.UpdateOne(
		ctx,
		bson.M{"user_id": sub.UserID, "endpoint": sub.Endpoint},
		bson.M{
			// _id can't change on an existing record, so it's only set when
			// the registration is new.
			"$set": bson.M{
				"user_id":    sub.UserID,
				"endpoint":   sub.Endpoint,
				"p256dh":     sub.P256dh,
				"auth":       sub.Auth,
				"created_at": sub.CreatedAt,
			},
			"$setOnInsert": bson.M{"_id": sub.ID},
		},
		options.Update().SetUpsert(true),
	)
	return err
}

func (r *pushSubscriptionRepository) ListByUser(ctx context.Context, userID string) ([]*domain.PushSubscription, error) {
	cursor, err := r.collection.Find(ctx, bson.M{"user_id": userID})
	if err != nil {
		return nil, err
	}
	defer cursor.Close(ctx)

	var subs []*domain.PushSubscription
	for cursor.Next(ctx) {
		var s domain.PushSubscription
		if err := cursor.Decode(&s); err != nil {
			return nil, err
		}
		subs = append(subs, &s)
	}
	return subs, cursor.Err()
}

func (r *pushSubscriptionRepository) DeleteByEndpoint(ctx context.Context, userID, endpoint string) error {
	_, err := r.collection.DeleteOne(ctx, bson.M{"user_id": userID, "endpoint": endpoint})
	return err
}
