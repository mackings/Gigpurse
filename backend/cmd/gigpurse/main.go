package main

import (
	"context"
	"log"
	"net/http"
	"os"
	"strings"
	"time"

	delivery "gigpurse/internal/delivery/http"
	"gigpurse/internal/domain"
	"gigpurse/internal/paypetal"
	"gigpurse/internal/repository/mongodb"
	"gigpurse/internal/usecase"

	"github.com/joho/godotenv"
	"go.mongodb.org/mongo-driver/mongo"
	"go.mongodb.org/mongo-driver/mongo/options"
)

func main() {
	// Loads backend/.env into the process environment if present — a no-op
	// (and not an error) when it's missing, which is the normal case in
	// production, where env vars come from the host platform instead.
	_ = godotenv.Load()

	// 1. Initialize MongoDB Connection
	mongoURI := os.Getenv("MONGODB_URI")
	if mongoURI == "" {
		mongoURI = "mongodb://localhost:27017"
	}

	log.Printf("Connecting to MongoDB (URI length: %d)...", len(mongoURI))
	// The replica set's three shards are geographically distant from this
	// process in practice, and TLS handshake + replica-set discovery across
	// all of them can take ~12-13s — comfortably past a 10s deadline, which
	// caused frequent, purely-timing-related connection failures on startup.
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()

	clientOpts := options.Client().ApplyURI(mongoURI)
	client, err := mongo.Connect(ctx, clientOpts)
	if err != nil {
		log.Fatalf("failed to connect to MongoDB: %v", err)
	}

	// Ping database to ensure connectivity
	if err := client.Ping(ctx, nil); err != nil {
		log.Fatalf("failed to ping MongoDB: %v", err)
	}
	log.Println("Connected to MongoDB successfully!")

	dbName := os.Getenv("MONGODB_DB")
	if dbName == "" {
		dbName = "gigpurse"
	}
	db := client.Database(dbName)

	// 2. Initialize Repositories
	hub := delivery.NewHub()
	userRepo := mongodb.NewUserRepository(db)
	jobRepo := mongodb.NewJobRepository(db)
	chatRepo := mongodb.NewChatRepository(db)
	contractRepo := mongodb.NewContractRepository(db)
	reviewRepo := mongodb.NewReviewRepository(db)
	pushSubRepo := mongodb.NewPushSubscriptionRepository(db)
	vapidPublicKey := os.Getenv("VAPID_PUBLIC_KEY")
	vapidPrivateKey := os.Getenv("VAPID_PRIVATE_KEY")
	vapidSubject := os.Getenv("VAPID_SUBJECT")
	if vapidSubject == "" {
		vapidSubject = "mailto:support@gigpurse.app"
	}
	pushSender := delivery.NewPushSender(pushSubRepo, vapidPublicKey, vapidPrivateKey, vapidSubject)
	if vapidPublicKey == "" || vapidPrivateKey == "" {
		log.Println("VAPID_PUBLIC_KEY/VAPID_PRIVATE_KEY not set — Web Push notifications are disabled (in-app realtime notifications still work).")
	}
	notifRepo := delivery.NewBroadcastingNotificationRepository(mongodb.NewNotificationRepository(db), hub, pushSender)
	resetRepo := mongodb.NewPasswordResetRepository(db)
	emailVerifyRepo := mongodb.NewEmailVerificationRepository(db)
	disputeRepo := mongodb.NewDisputeRepository(db)
	walletRepo := mongodb.NewWalletRepository(db)
	milestoneRepo := mongodb.NewMilestoneRepository(db)
	escrowAgreementRepo := mongodb.NewEscrowAgreementRepository(db)
	payoutRepo := mongodb.NewPayoutRepository(db)

	// PayPetal — sandbox vs production is a config change, not a code
	// change. PAYPETAL_BASE_URL defaults to sandbox so a missing env var
	// fails safe (can't accidentally hit production).
	paypetalBaseURL := os.Getenv("PAYPETAL_BASE_URL")
	if paypetalBaseURL == "" {
		paypetalBaseURL = "https://sandbox.paypetalhq.xyz"
	}
	paypetalSecretKey := os.Getenv("PAYPETAL_SECRET_KEY")
	paypetalAppID := os.Getenv("PAYPETAL_APP_ID")
	if paypetalSecretKey == "" || paypetalAppID == "" {
		log.Println("PAYPETAL_SECRET_KEY/PAYPETAL_APP_ID not set — escrow payment features will fail.")
	}
	paypetalClient := paypetal.NewClient(paypetalBaseURL, paypetalSecretKey, paypetalAppID)
	// Where PayPetal redirects the client back to after hosted checkout.
	frontendBaseURL := os.Getenv("FRONTEND_BASE_URL")
	if frontendBaseURL == "" {
		frontendBaseURL = "http://localhost:3000"
	}

	// 3. Initialize Usecases
	userUsecase := usecase.NewUserUsecaseWithVerification(userRepo, resetRepo, emailVerifyRepo, hub)
	jobUsecase := usecase.NewJobUsecase(jobRepo, userRepo, contractRepo, notifRepo, walletRepo, reviewRepo, paypetalClient, escrowAgreementRepo, milestoneRepo, frontendBaseURL)
	chatUsecase := usecase.NewChatUsecase(chatRepo, userRepo, notifRepo)
	contractUsecase := usecase.NewContractUsecase(contractRepo, jobRepo, notifRepo, userRepo, walletRepo, paypetalClient, escrowAgreementRepo, milestoneRepo)
	reviewUsecase := usecase.NewReviewUsecase(reviewRepo, contractRepo, notifRepo)
	notifUsecase := usecase.NewNotificationUsecase(notifRepo)
	dashboardUsecase := usecase.NewDashboardUsecase(jobUsecase, contractUsecase, reviewUsecase)
	adminUsecase := usecase.NewAdminUsecase(db, userRepo, jobRepo, contractRepo, milestoneRepo, escrowAgreementRepo, jobUsecase, frontendBaseURL)
	// Which PayPetal escrow new payments use. Payments already started finish
	// on whichever they started on, so this is safe to change at any time.
	escrowProvider := domain.ProviderVault
	switch v := strings.ToLower(strings.TrimSpace(os.Getenv("PAYPETAL_ESCROW"))); v {
	case "", domain.ProviderVault:
	case domain.ProviderCore:
		escrowProvider = domain.ProviderCore
	default:
		log.Fatalf("PAYPETAL_ESCROW must be %q or %q, not %q", domain.ProviderVault, domain.ProviderCore, v)
	}
	// Comma-separated contract IDs whose new payments use TrustCore whatever
	// PAYPETAL_ESCROW says, to try it on them alone.
	coreContracts := strings.Split(os.Getenv("PAYPETAL_TRUSTCORE_CONTRACTS"), ",")
	log.Printf("New payments use PayPetal %s (contracts always on trustcore: %q).", escrowProvider, coreContracts)
	milestoneUsecase := usecase.NewMilestoneUsecase(milestoneRepo, contractRepo, walletRepo, notifRepo, chatRepo, hub, paypetalClient, userRepo, escrowAgreementRepo, frontendBaseURL, payoutRepo, mongodb.NewEscrowCodeRepository(db), escrowProvider, coreContracts...)
	// Automatic payouts come from this PayPetal sub-wallet (created on first
	// use). Unset, every payout is left for an admin to pay by hand.
	payoutSubWallet := os.Getenv("PAYPETAL_PAYOUT_SUBWALLET")
	if payoutSubWallet == "" {
		log.Println("PAYPETAL_PAYOUT_SUBWALLET not set — payouts must be sent by hand from Admin → Payouts.")
	}
	payoutUsecase := usecase.NewPayoutUsecase(payoutRepo, escrowAgreementRepo, walletRepo, userRepo, notifRepo, paypetalClient, payoutSubWallet, frontendBaseURL)
	walletUsecase := usecase.NewWalletUsecase(walletRepo, userRepo, escrowAgreementRepo, jobRepo, milestoneRepo, jobUsecase, milestoneUsecase)
	disputeUsecase := usecase.NewDisputeUsecase(disputeRepo, contractRepo, notifRepo, chatRepo, userRepo, jobRepo, walletRepo, milestoneUsecase, paypetalClient, escrowAgreementRepo)
	payoutAccountUsecase := usecase.NewPayoutAccountUsecase(paypetalClient, userRepo, contractRepo, milestoneRepo, notifRepo)
	milestoneUsecase.StartReminderScanner(context.Background(), time.Minute, 5*time.Minute, 24*time.Hour)
	milestoneUsecase.StartReleaseNudgeScanner(context.Background(), 5*time.Minute)
	usecase.StartEscrowReconciler(context.Background(), escrowAgreementRepo, milestoneUsecase, payoutUsecase, 30*time.Second)
	chatUsecase.StartUnreadEmailScanner(context.Background(), 15*time.Minute, 24*time.Hour)

	uploadDir := os.Getenv("MEDIA_UPLOAD_DIR")
	if uploadDir == "" {
		uploadDir = "uploads"
	}
	publicURL := os.Getenv("PUBLIC_BASE_URL")

	// 4. Initialize Handlers
	userHandler := delivery.NewUserHandler(userUsecase, contractRepo)
	jobHandler := delivery.NewJobHandler(jobUsecase)
	chatHandler := delivery.NewChatHandler(chatUsecase, disputeUsecase, hub)
	contractHandler := delivery.NewContractHandler(contractUsecase, disputeUsecase)
	reviewHandler := delivery.NewReviewHandler(reviewUsecase)
	notifHandler := delivery.NewNotificationHandler(notifUsecase)
	disputeHandler := delivery.NewDisputeHandler(disputeUsecase, hub)
	dashboardHandler := delivery.NewDashboardHandler(dashboardUsecase)
	adminHandler := delivery.NewAdminHandler(adminUsecase)
	walletHandler := delivery.NewWalletHandler(walletUsecase)
	milestoneHandler := delivery.NewMilestoneHandler(milestoneUsecase, disputeUsecase)
	mediaHandler := delivery.NewMediaHandler(uploadDir, publicURL)
	pushHandler := delivery.NewPushHandler(pushSubRepo, vapidPublicKey)
	linkPreviewHandler := delivery.NewLinkPreviewHandler()
	pricingHandler := delivery.NewPricingHandler()
	payoutHandler := delivery.NewPayoutHandler(payoutUsecase)
	payoutAccountHandler := delivery.NewPayoutAccountHandler(payoutAccountUsecase)
	paypetalWebhookHandler := delivery.NewPayPetalWebhookHandler(paypetalSecretKey, escrowAgreementRepo, milestoneUsecase, payoutUsecase)

	// 5. Register HTTP Routes
	mux := http.NewServeMux()

	// Add a root handler for health check / Render deployment checking
	mux.HandleFunc("/{$}", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusOK)
		w.Write([]byte(`{"success":true,"status":"success","status_code":200,"message":"service online","data":{"status":"online","service":"gigpurse-backend"}}`))
	})

	userHandler.RegisterRoutes(mux)
	jobHandler.RegisterRoutes(mux)
	chatHandler.RegisterRoutes(mux)
	contractHandler.RegisterRoutes(mux)
	reviewHandler.RegisterRoutes(mux)
	notifHandler.RegisterRoutes(mux)
	disputeHandler.RegisterRoutes(mux)
	dashboardHandler.RegisterRoutes(mux)
	adminHandler.RegisterRoutes(mux)
	walletHandler.RegisterRoutes(mux)
	milestoneHandler.RegisterRoutes(mux)
	mediaHandler.RegisterRoutes(mux)
	pushHandler.RegisterRoutes(mux)
	linkPreviewHandler.RegisterRoutes(mux)
	pricingHandler.RegisterRoutes(mux)
	payoutAccountHandler.RegisterRoutes(mux)
	payoutHandler.RegisterRoutes(mux)
	// Deliberately outside JWTMiddleware — PayPetal isn't a logged-in
	// GigPurse user. See PayPetalWebhookHandler for why the payload itself
	// is never trusted for a money decision.
	paypetalWebhookHandler.RegisterRoutes(mux)

	// Serve uploaded media files
	mux.Handle("/uploads/", http.StripPrefix("/uploads/", http.FileServer(http.Dir(uploadDir))))

	// 6. Keep-alive: Render's free plan spins a web service down after ~15
	// minutes with no inbound traffic. Self-pinging (and pinging the
	// frontend) well under that window keeps both alive with zero external
	// dependencies. KEEPALIVE_URLS is a comma-separated list; unset/empty
	// disables this entirely (e.g. for local dev).
	startKeepAlive(os.Getenv("KEEPALIVE_URLS"), 10*time.Minute)

	// 7. Start server
	port := os.Getenv("PORT")
	if port == "" {
		port = "8080"
	}
	serverAddr := ":" + port
	log.Printf("Gigpurse backend server is starting on port %s...", port)

	if err := http.ListenAndServe(serverAddr, mux); err != nil {
		log.Fatalf("failed to start server: %v", err)
	}
}

// startKeepAlive periodically GETs each URL in a comma-separated list. It
// deliberately does not log successful pings — only real failures — so it
// doesn't spam the logs every few minutes forever.
func startKeepAlive(rawURLs string, interval time.Duration) {
	var urls []string
	for _, u := range strings.Split(rawURLs, ",") {
		if u = strings.TrimSpace(u); u != "" {
			urls = append(urls, u)
		}
	}
	if len(urls) == 0 {
		return
	}

	client := &http.Client{Timeout: 15 * time.Second}
	go func() {
		ticker := time.NewTicker(interval)
		defer ticker.Stop()
		for range ticker.C {
			for _, u := range urls {
				resp, err := client.Get(u)
				if err != nil {
					log.Printf("keep-alive ping to %s failed: %v", u, err)
					continue
				}
				resp.Body.Close()
			}
		}
	}()
}
