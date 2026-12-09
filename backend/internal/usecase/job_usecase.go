package usecase

import (
	"context"
	"errors"
	"fmt"
	"log"
	"sort"
	"strings"
	"time"

	"gigpurse/internal/domain"
	"gigpurse/internal/paypetal"
)

type jobUsecase struct {
	paypetalDeps
	jobRepo         domain.JobRepository
	contractRepo    domain.ContractRepository
	notifRepo       domain.NotificationRepository
	walletRepo      domain.WalletRepository
	reviewRepo      domain.ReviewRepository
	escrowRepo      domain.EscrowAgreementRepository
	milestoneRepo   domain.MilestoneRepository
	frontendBaseURL string
}

func NewJobUsecase(
	jobRepo domain.JobRepository,
	userRepo domain.UserRepository,
	contractRepo domain.ContractRepository,
	notifRepo domain.NotificationRepository,
	walletRepo domain.WalletRepository,
	reviewRepo domain.ReviewRepository,
	paypetalClient paypetal.API,
	escrowRepo domain.EscrowAgreementRepository,
	milestoneRepo domain.MilestoneRepository,
	frontendBaseURL string,
) domain.JobUsecase {
	return &jobUsecase{
		paypetalDeps:    paypetalDeps{client: paypetalClient, userRepo: userRepo},
		jobRepo:         jobRepo,
		contractRepo:    contractRepo,
		notifRepo:       notifRepo,
		walletRepo:      walletRepo,
		reviewRepo:      reviewRepo,
		escrowRepo:      escrowRepo,
		milestoneRepo:   milestoneRepo,
		frontendBaseURL: frontendBaseURL,
	}
}

// hasOutstandingSettlement duplicates DisputeUsecase.HasOutstandingSettlement's
// check (not shared directly — jobUsecase has no disputeUsecase dependency,
// and adding one would force reordering main.go's construction sequence for
// one small guard). Same query, small enough that keeping it separate here
// is simpler than restructuring wiring order.
func (u *jobUsecase) hasOutstandingSettlement(ctx context.Context, clientID string) (bool, error) {
	contracts, err := u.contractRepo.ListForUser(ctx, clientID, "client")
	if err != nil {
		return false, err
	}
	for _, c := range contracts {
		milestones, err := u.milestoneRepo.ListByContract(ctx, c.ID)
		if err != nil {
			continue
		}
		for _, m := range milestones {
			if m.AwaitingClientSettlement() {
				return true, nil
			}
		}
	}
	return false, nil
}

// ErrPaymentRequired signals the client has a "Dispute settlement" milestone
// still unfunded somewhere — a moderator already ordered this payment, so
// new job posts/hires are blocked until it's paid. See
// DisputeUsecase.HasOutstandingSettlement / MilestoneUsecase.CreateSettlementMilestone.
var ErrPaymentRequired = errors.New("payment required: settle the pending dispute ruling before posting new jobs")

func (u *jobUsecase) PostJob(ctx context.Context, clientID string, input domain.JobPostInput) (*domain.Job, error) {
	if input.Title == "" || input.Description == "" || input.Budget <= 0 {
		return nil, errors.New("invalid job details: title, description, and budget are required")
	}

	// Verify client exists and has client role
	user, err := u.userRepo.GetByID(ctx, clientID)
	if err != nil {
		return nil, fmt.Errorf("client validation failed: %w", err)
	}
	if user.Role != "client" {
		return nil, errors.New("only clients can post jobs")
	}
	if blocked, err := u.hasOutstandingSettlement(ctx, clientID); err == nil && blocked {
		return nil, ErrPaymentRequired
	}
	// A refund (full or partial, via a dispute) only ever moves money back to
	// the client — PayPetal needs a payout account on file for that, same as
	// talent needs one to ever receive a milestone release. Required upfront,
	// before any contract exists, rather than discovered mid-dispute: a
	// missing account here used to fail RefundMilestone silently deep inside
	// ResolveDispute, leaving a milestone stuck "disputed" forever with no
	// error surfaced to anyone (confirmed live against PayPetal's sandbox).
	if err := u.requirePayoutAccount(user); err != nil {
		return nil, err
	}

	newJob := &domain.Job{
		ClientID:        clientID,
		Title:           input.Title,
		Description:     input.Description,
		Budget:          input.Budget,
		Instrument:      input.Instrument,
		Genre:           input.Genre,
		Location:        input.Location,
		ExperienceLevel: input.ExperienceLevel,
		Duration:        input.Duration,
		ProjectType:     input.ProjectType,
		Skills:          input.Skills,
		// Live straight away: nothing is paid until the client hires someone.
		Status:    "open",
		CreatedAt: time.Now(),
		UpdatedAt: time.Now(),
	}

	if err := u.jobRepo.Create(ctx, newJob); err != nil {
		return nil, fmt.Errorf("failed to create job: %w", err)
	}
	u.notifyMatchingMusicians(ctx, newJob)

	return newJob, nil
}

// UpdateJob lets the client edit their own posting until they hire someone.
// Every musician with a still-pending application is notified, since the
// posting they applied to just changed under them.
func (u *jobUsecase) UpdateJob(ctx context.Context, clientID, jobID string, input domain.JobPostInput) (*domain.Job, error) {
	if input.Title == "" || input.Description == "" || input.Budget <= 0 {
		return nil, errors.New("invalid job details: title, description, and budget are required")
	}
	job, err := u.jobRepo.GetByID(ctx, jobID)
	if err != nil {
		return nil, fmt.Errorf("job not found: %w", err)
	}
	if job.ClientID != clientID {
		return nil, errors.New("unauthorized: only the job's creator can edit it")
	}
	if job.Status != "open" && job.Status != "pending_funding" {
		return nil, errors.New("this gig can't be edited once someone is hired")
	}

	job.Title = input.Title
	job.Description = input.Description
	job.Instrument = input.Instrument
	job.Genre = input.Genre
	job.Location = input.Location
	job.Budget = input.Budget
	job.ExperienceLevel = input.ExperienceLevel
	job.Duration = input.Duration
	job.ProjectType = input.ProjectType
	job.Skills = input.Skills
	job.UpdatedAt = time.Now()
	if err := u.jobRepo.Update(ctx, job); err != nil {
		return nil, fmt.Errorf("failed to update job: %w", err)
	}

	u.notifyPendingApplicants(ctx, job, "Gig updated",
		fmt.Sprintf("'%s' was updated by the client — check the latest details.", job.Title))

	return job, nil
}

// CloseJob manually stops a job accepting applications without hiring
// anyone — distinct from a job going inactive because someone was hired.
func (u *jobUsecase) CloseJob(ctx context.Context, clientID, jobID string) (*domain.Job, error) {
	job, err := u.jobRepo.GetByID(ctx, jobID)
	if err != nil {
		return nil, fmt.Errorf("job not found: %w", err)
	}
	if job.ClientID != clientID {
		return nil, errors.New("unauthorized: only the job's creator can close it")
	}
	if job.Status != "open" && job.Status != "pending_funding" {
		return nil, fmt.Errorf("job can't be closed from status %q", job.Status)
	}

	// No money is ever attached to an open job: it's only paid once someone
	// is hired, and a picked hire is cancelled with CancelHire instead.
	job.Status = "closed"
	job.UpdatedAt = time.Now()
	if err := u.jobRepo.Update(ctx, job); err != nil {
		return nil, fmt.Errorf("failed to close job: %w", err)
	}

	u.notifyPendingApplicants(ctx, job, "Gig closed",
		fmt.Sprintf("'%s' was closed by the client and is no longer accepting applications.", job.Title))

	return job, nil
}

func (u *jobUsecase) notifyPendingApplicants(ctx context.Context, job *domain.Job, title, message string) {
	apps, err := u.jobRepo.ListApplications(ctx, job.ID)
	if err != nil {
		return
	}
	for _, app := range apps {
		if app.Status == "pending" || app.Status == "shortlisted" {
			u.notify(ctx, app.MusicianID, title, message)
		}
	}
}

func (u *jobUsecase) notify(ctx context.Context, userID, title, message string) {
	_ = u.notifRepo.Create(ctx, &domain.Notification{
		UserID:    userID,
		Title:     title,
		Message:   message,
		IsRead:    false,
		CreatedAt: time.Now(),
	})
	if user, err := u.userRepo.GetByID(ctx, userID); err == nil && user.Email != "" {
		if err := sendEmailFn(user.Email, title, message); err != nil {
			log.Printf("notify: email to %s failed: %v", user.Email, err)
		}
	}
}

// DeleteJob permanently removes a gig nobody has applied to yet (or an old
// unpublished draft), so nothing else in the system references it. Anything
// else has to be closed instead (CloseJob).
func (u *jobUsecase) DeleteJob(ctx context.Context, clientID, jobID string) error {
	job, err := u.jobRepo.GetByID(ctx, jobID)
	if err != nil {
		return fmt.Errorf("job not found: %w", err)
	}
	if job.ClientID != clientID {
		return errors.New("unauthorized: only the job's creator can delete it")
	}
	if job.Status != "pending_funding" && job.Status != "open" {
		return errors.New("only a gig nobody has applied to can be deleted — close it instead")
	}
	if job.Status == "open" {
		if n, err := u.jobRepo.CountApplications(ctx, jobID); err != nil || n > 0 {
			return errors.New("people have applied to this gig — close it instead")
		}
	}
	return u.jobRepo.Delete(ctx, jobID)
}

// PublishJob puts an old unpublished draft onto the board. A gig that's
// already live is returned as it is.
func (u *jobUsecase) PublishJob(ctx context.Context, clientID, jobID string) (*domain.Job, error) {
	job, err := u.jobRepo.GetByID(ctx, jobID)
	if err != nil {
		return nil, fmt.Errorf("job not found: %w", err)
	}
	if job.ClientID != clientID {
		return nil, errors.New("unauthorized: only the job's creator can publish it")
	}
	if job.Status == "open" {
		return job, nil
	}
	if job.Status != "pending_funding" {
		return nil, errors.New("job is not awaiting publishing")
	}

	job.Status = "open"
	job.UpdatedAt = time.Now()
	if err := u.jobRepo.Update(ctx, job); err != nil {
		return nil, fmt.Errorf("failed to publish job: %w", err)
	}

	u.notifyMatchingMusicians(ctx, job)

	return job, nil
}

// notifyMatchingMusicians pushes a "new gig" alert to musicians whose
// genre/instrument matches the job — reuses the same filter ListMusicians
// uses for Browse Talent, so "matching" means the same thing everywhere.
// A job posted with no genre/instrument set falls back to notifying every
// musician (an empty filter matches all).
func (u *jobUsecase) notifyMatchingMusicians(ctx context.Context, job *domain.Job) {
	musicians, err := u.userRepo.ListMusicians(ctx, domain.MusicianFilter{
		Genre:      job.Genre,
		Instrument: job.Instrument,
	})
	if err != nil {
		return
	}
	message := fmt.Sprintf("'%s' just went live in %s — %s. Tap to view and apply.", job.Title, job.Location, formatNaira(job.Budget))
	for _, musician := range musicians {
		_ = u.notifRepo.Create(ctx, &domain.Notification{
			UserID:    musician.ID,
			Title:     "New gig posted",
			Message:   message,
			Link:      "/jobs?job=" + job.ID,
			IsRead:    false,
			CreatedAt: time.Now(),
		})
	}
}

func (u *jobUsecase) GetJob(ctx context.Context, id string) (*domain.Job, error) {
	job, err := u.jobRepo.GetByID(ctx, id)
	if err != nil {
		return nil, err
	}
	if count, err := u.jobRepo.CountApplications(ctx, job.ID); err == nil {
		job.ApplicationCount = count
	}
	job.Client = u.buildClientInfo(ctx, job.ClientID)
	if job.Client != nil {
		job.ClientRating = job.Client.Rating
		job.ClientReviewCount = job.Client.ReviewCount
	}
	return job, nil
}

func (u *jobUsecase) ListJobs(ctx context.Context, filter domain.JobFilter) ([]*domain.Job, error) {
	jobs, err := u.jobRepo.List(ctx, filter)
	if err != nil {
		return nil, err
	}

	if filter.MaxApplications > 0 {
		filtered := jobs[:0]
		for _, job := range jobs {
			count, err := u.jobRepo.CountApplications(ctx, job.ID)
			if err != nil {
				return nil, err
			}
			if count <= filter.MaxApplications {
				filtered = append(filtered, job)
			}
		}
		jobs = filtered
	}

	u.sortJobs(ctx, jobs, filter)
	u.populateJobStats(ctx, jobs)
	return jobs, nil
}

func (u *jobUsecase) RecommendedJobs(ctx context.Context, musicianID string, limit int, extra domain.JobFilter) ([]*domain.Job, error) {
	musician, err := u.userRepo.GetByID(ctx, musicianID)
	if err != nil {
		return nil, fmt.Errorf("musician validation failed: %w", err)
	}
	if musician.Role != "musician" {
		return nil, errors.New("only musicians can receive job recommendations")
	}

	filter := extra
	filter.Status = "open"
	// Personalization only fills in gaps the caller didn't already narrow
	// down — an explicit search/filter from the job board always wins.
	if filter.Genre == "" && musician.MusicianProfile != nil && len(musician.MusicianProfile.Genres) > 0 {
		filter.Genre = musician.MusicianProfile.Genres[0]
	}
	if filter.Instrument == "" && musician.MusicianProfile != nil && len(musician.MusicianProfile.Instruments) > 0 {
		filter.Instrument = musician.MusicianProfile.Instruments[0]
	}
	if filter.Location == "" {
		filter.Location = musician.Location
	}
	filter.SortBy = "relevance"
	filter.MusicianID = musicianID

	jobs, err := u.ListJobs(ctx, filter)
	if err != nil {
		return nil, err
	}
	if len(jobs) == 0 {
		fallback := domain.JobFilter{Status: "open", SortBy: "newest", Query: extra.Query}
		jobs, err = u.ListJobs(ctx, fallback)
		if err != nil {
			return nil, err
		}
	}
	if limit <= 0 || limit > 20 {
		limit = 10
	}
	if len(jobs) > limit {
		jobs = jobs[:limit]
	}
	return jobs, nil
}

func (u *jobUsecase) ApplyForJob(ctx context.Context, musicianID, jobID, proposal string, priceBid float64, portfolioItemIDs []string) (*domain.JobApplication, error) {
	if proposal == "" || priceBid <= 0 {
		return nil, errors.New("invalid application details: proposal and price bid are required")
	}

	// Verify musician exists and is a musician
	user, err := u.userRepo.GetByID(ctx, musicianID)
	if err != nil {
		return nil, fmt.Errorf("musician validation failed: %w", err)
	}
	if user.Role != "musician" {
		return nil, errors.New("only musicians can apply for jobs")
	}

	// Verify job exists and is open
	job, err := u.jobRepo.GetByID(ctx, jobID)
	if err != nil {
		return nil, fmt.Errorf("job validation failed: %w", err)
	}
	if job.Status != "open" {
		return nil, errors.New("applications are only accepted for open jobs")
	}
	if mine, err := u.jobRepo.ListApplicationsByMusician(ctx, musicianID); err == nil {
		for _, a := range mine {
			if a.JobID == jobID && a.Status != "withdrawn" {
				return nil, errors.New("you've already applied to this gig — edit your application instead")
			}
		}
	}

	app := &domain.JobApplication{
		JobID:          jobID,
		MusicianID:     musicianID,
		Proposal:       proposal,
		PriceBid:       priceBid,
		Status:         "pending",
		PortfolioItems: selectPortfolioItems(user.MusicianProfile, portfolioItemIDs),
		CreatedAt:      time.Now(),
	}

	if err := u.jobRepo.CreateApplication(ctx, app); err != nil {
		return nil, fmt.Errorf("failed to submit application: %w", err)
	}

	applicantName := user.Name
	if user.MusicianProfile != nil && user.MusicianProfile.StageName != "" {
		applicantName = user.MusicianProfile.StageName
	}
	u.notifyAndEmail(ctx, job.ClientID, "New Application", fmt.Sprintf("%s applied to your gig '%s'.", applicantName, job.Title), "/dashboard/client")

	return app, nil
}

// selectPortfolioItems snapshots the musician's portfolio items matching
// the requested IDs, in the order they were selected — a nil/empty
// selection is a normal, valid application (attaching work samples is
// optional), so this never errors, it just returns nothing to attach.
func selectPortfolioItems(profile *domain.MusicianProfile, ids []string) []domain.PortfolioItem {
	if profile == nil || len(ids) == 0 {
		return nil
	}
	byID := make(map[string]domain.PortfolioItem, len(profile.Portfolio))
	for _, item := range profile.Portfolio {
		if item.ID != "" {
			byID[item.ID] = item
		}
	}
	selected := make([]domain.PortfolioItem, 0, len(ids))
	for _, id := range ids {
		if item, ok := byID[id]; ok {
			selected = append(selected, item)
		}
	}
	return selected
}

func (u *jobUsecase) ListJobApplications(ctx context.Context, jobID string) ([]*domain.JobApplication, error) {
	all, err := u.jobRepo.ListApplications(ctx, jobID)
	if err != nil {
		return nil, err
	}
	// Withdrawn applications are the talent's to see, not the client's.
	apps := make([]*domain.JobApplication, 0, len(all))
	for _, app := range all {
		if app.Status == "withdrawn" {
			continue
		}
		app.Applicant = u.buildApplicantSummary(ctx, app.MusicianID)
		apps = append(apps, app)
	}
	return apps, nil
}

// loadMyLiveApplication is a talent's own application that the client hasn't
// decided on yet, on a gig that's still taking applications.
func (u *jobUsecase) loadMyLiveApplication(ctx context.Context, musicianID, applicationID string) (*domain.JobApplication, *domain.Job, error) {
	app, err := u.jobRepo.GetApplicationByID(ctx, applicationID)
	if err != nil {
		return nil, nil, fmt.Errorf("application not found: %w", err)
	}
	if app.MusicianID != musicianID {
		return nil, nil, errors.New("unauthorized: this isn't your application")
	}
	if !domain.ApplicationIsLive(app.Status) {
		switch app.Status {
		case "accepted_pending_payment", "accepted":
			return nil, nil, errors.New("the client has already picked you, so this is now a contract — message them or end it from the contract")
		default:
			return nil, nil, fmt.Errorf("this application is %s, so it can't be changed", app.Status)
		}
	}
	job, err := u.jobRepo.GetByID(ctx, app.JobID)
	if err != nil {
		return nil, nil, fmt.Errorf("job not found: %w", err)
	}
	if job.Status != "open" {
		return nil, nil, errors.New("this gig isn't taking applications any more")
	}
	return app, job, nil
}

func (u *jobUsecase) applicantName(ctx context.Context, musicianID string) string {
	user, err := u.userRepo.GetByID(ctx, musicianID)
	if err != nil {
		return "An applicant"
	}
	if user.MusicianProfile != nil && user.MusicianProfile.StageName != "" {
		return user.MusicianProfile.StageName
	}
	return user.Name
}

func (u *jobUsecase) EditApplication(ctx context.Context, musicianID, applicationID, proposal string, priceBid float64) (*domain.JobApplication, error) {
	proposal = strings.TrimSpace(proposal)
	if proposal == "" || priceBid <= 0 {
		return nil, errors.New("a proposal and a bid above zero are required")
	}
	app, job, err := u.loadMyLiveApplication(ctx, musicianID, applicationID)
	if err != nil {
		return nil, err
	}
	if app.Proposal == proposal && app.PriceBid == priceBid {
		return app, nil
	}
	bidChanged := app.PriceBid != priceBid
	now := time.Now()
	app.Proposal, app.PriceBid, app.EditedAt = proposal, priceBid, &now
	if err := u.jobRepo.UpdateApplication(ctx, app); err != nil {
		return nil, fmt.Errorf("failed to update application: %w", err)
	}
	what := "changed their proposal"
	if bidChanged {
		what = "changed their bid to " + formatNaira(priceBid)
	}
	u.notifyAndEmail(ctx, job.ClientID, "Application updated",
		fmt.Sprintf("%s %s for '%s'.", u.applicantName(ctx, musicianID), what, job.Title), "/dashboard/client")
	return app, nil
}

func (u *jobUsecase) WithdrawApplication(ctx context.Context, musicianID, applicationID string) (*domain.JobApplication, error) {
	app, job, err := u.loadMyLiveApplication(ctx, musicianID, applicationID)
	if err != nil {
		return nil, err
	}
	app.Status = "withdrawn"
	if err := u.jobRepo.UpdateApplication(ctx, app); err != nil {
		return nil, fmt.Errorf("failed to withdraw application: %w", err)
	}
	u.notifyAndEmail(ctx, job.ClientID, "Application withdrawn",
		fmt.Sprintf("%s withdrew their application for '%s'.", u.applicantName(ctx, musicianID), job.Title), "/dashboard/client")
	return app, nil
}

// loadOwnedApplication fetches an application and confirms the requester
// owns the job it's on — shared guard for the shortlist toggle.
func (u *jobUsecase) loadOwnedApplication(ctx context.Context, clientID, applicationID string) (*domain.JobApplication, error) {
	app, err := u.jobRepo.GetApplicationByID(ctx, applicationID)
	if err != nil {
		return nil, fmt.Errorf("application not found: %w", err)
	}
	job, err := u.jobRepo.GetByID(ctx, app.JobID)
	if err != nil {
		return nil, fmt.Errorf("job not found: %w", err)
	}
	if job.ClientID != clientID {
		return nil, errors.New("unauthorized: only the job creator can manage applicants")
	}
	return app, nil
}

func (u *jobUsecase) ShortlistApplication(ctx context.Context, clientID, applicationID string) (*domain.JobApplication, error) {
	app, err := u.loadOwnedApplication(ctx, clientID, applicationID)
	if err != nil {
		return nil, err
	}
	if app.Status != "pending" {
		return nil, fmt.Errorf("can't shortlist an application in status %q", app.Status)
	}
	app.Status = "shortlisted"
	if err := u.jobRepo.UpdateApplication(ctx, app); err != nil {
		return nil, fmt.Errorf("failed to shortlist application: %w", err)
	}
	return app, nil
}

func (u *jobUsecase) UnshortlistApplication(ctx context.Context, clientID, applicationID string) (*domain.JobApplication, error) {
	app, err := u.loadOwnedApplication(ctx, clientID, applicationID)
	if err != nil {
		return nil, err
	}
	if app.Status != "shortlisted" {
		return nil, fmt.Errorf("application is not shortlisted (status %q)", app.Status)
	}
	app.Status = "pending"
	if err := u.jobRepo.UpdateApplication(ctx, app); err != nil {
		return nil, fmt.Errorf("failed to unshortlist application: %w", err)
	}
	return app, nil
}

// buildApplicantSummary is the at-a-glance context a client sees per
// applicant (rating, genres, instruments) — best-effort, a lookup failure
// just means that one application shows without the summary rather than
// failing the whole list.
func (u *jobUsecase) buildApplicantSummary(ctx context.Context, musicianID string) *domain.ApplicantSummary {
	musician, err := u.userRepo.GetByID(ctx, musicianID)
	if err != nil {
		return nil
	}
	summary := &domain.ApplicantSummary{
		Name:     musician.Name,
		Location: musician.Location,
	}
	if avg, n, err := u.averageRating(ctx, musicianID); err == nil {
		summary.Rating = avg
		summary.ReviewCount = n
	}
	if musician.MusicianProfile != nil {
		summary.Genres = musician.MusicianProfile.Genres
		summary.Instruments = musician.MusicianProfile.Instruments
	}
	return summary
}

func (u *jobUsecase) ListApplicationsByMusician(ctx context.Context, musicianID string) ([]*domain.JobApplication, error) {
	apps, err := u.jobRepo.ListApplicationsByMusician(ctx, musicianID)
	if err != nil {
		return nil, err
	}
	for _, app := range apps {
		if job, err := u.jobRepo.GetByID(ctx, app.JobID); err == nil {
			app.Job = &domain.ApplicationJob{ID: job.ID, Title: job.Title, ClientID: job.ClientID, Status: job.Status, Budget: job.Budget}
		}
	}
	return apps, nil
}

func (u *jobUsecase) ListMusicianJobsByStatus(ctx context.Context, musicianID, status string) ([]*domain.Job, error) {
	if status == "pending" {
		apps, err := u.jobRepo.ListApplicationsByMusician(ctx, musicianID)
		if err != nil {
			return nil, err
		}
		var jobs []*domain.Job
		for _, app := range apps {
			if app.Status != "pending" && app.Status != "shortlisted" && app.Status != "accepted_pending_payment" {
				continue
			}
			// A gig the client closed is no longer pending for anyone.
			job, err := u.jobRepo.GetByID(ctx, app.JobID)
			if err == nil && job != nil && (job.Status == "open" || job.Status == "pending_hire_funding") {
				jobs = append(jobs, job)
			}
		}
		return jobs, nil
	}

	filter := domain.JobFilter{Status: status}
	allJobs, err := u.jobRepo.List(ctx, filter)
	if err != nil {
		return nil, err
	}
	var jobs []*domain.Job
	for _, job := range allJobs {
		if job.MusicianID == musicianID {
			jobs = append(jobs, job)
		}
	}
	return jobs, nil
}

// AcceptApplication picks an applicant. It makes the contract and its first
// payment at their bid, already agreed by both sides, so the client goes
// straight to checkout. The job is held for them meanwhile; the hire is
// confirmed once the money is in escrow (ConfirmHire), or called off with
// CancelHire.
func (u *jobUsecase) AcceptApplication(ctx context.Context, clientID, applicationID string) (*domain.Contract, error) {
	app, err := u.jobRepo.GetApplicationByID(ctx, applicationID)
	if err != nil {
		return nil, fmt.Errorf("application not found: %w", err)
	}
	job, err := u.jobRepo.GetByID(ctx, app.JobID)
	if err != nil {
		return nil, fmt.Errorf("job not found: %w", err)
	}
	if job.ClientID != clientID {
		return nil, errors.New("unauthorized: only the job creator can accept applications")
	}
	if blocked, err := u.hasOutstandingSettlement(ctx, clientID); err == nil && blocked {
		return nil, ErrPaymentRequired
	}
	client, err := u.userRepo.GetByID(ctx, clientID)
	if err != nil {
		return nil, fmt.Errorf("client not found: %w", err)
	}
	// See the matching check in PostJob for why: a refund can only reach the
	// client if they already have a payout account on file.
	if err := u.requirePayoutAccount(client); err != nil {
		return nil, err
	}
	if job.Status == "pending_hire_funding" {
		return nil, errors.New("you've already picked someone for this gig — pay for that hire or cancel it first")
	}
	if job.Status != "open" {
		return nil, errors.New("job is no longer open")
	}
	if app.Status != "pending" && app.Status != "shortlisted" {
		return nil, fmt.Errorf("this application is %s", app.Status)
	}

	contract := &domain.Contract{
		JobID:       job.ID,
		ClientID:    job.ClientID,
		MusicianID:  app.MusicianID,
		Title:       job.Title,
		Description: job.Description,
		Price:       app.PriceBid,
		Source:      "job",
	}
	if err := startHire(ctx, u.contractRepo, u.milestoneRepo, contract, app.MusicianID); err != nil {
		return nil, err
	}

	app.Status = "accepted_pending_payment"
	if err := u.jobRepo.UpdateApplication(ctx, app); err != nil {
		return nil, fmt.Errorf("failed to update application status: %w", err)
	}
	job.Status, job.MusicianID, job.ContractID, job.UpdatedAt = "pending_hire_funding", app.MusicianID, contract.ID, time.Now()
	if err := u.jobRepo.Update(ctx, job); err != nil {
		return nil, fmt.Errorf("failed to update job status: %w", err)
	}

	contractLink := "/contracts/" + contract.ID
	musicianName := "the talent"
	if musician, err := u.userRepo.GetByID(ctx, app.MusicianID); err == nil && musician.Name != "" {
		musicianName = musician.Name
	}
	u.notifyAndEmail(ctx, job.ClientID, "Pay to confirm your hire",
		fmt.Sprintf("You picked %s for '%s'. Pay %s into escrow to confirm the hire (PayPetal may add a small processing fee at checkout). It stays held until you release it.",
			musicianName, job.Title, formatNaira(ClientTotal(app.PriceBid))), contractLink)
	u.notifyAndEmail(ctx, app.MusicianID, "You've been picked",
		fmt.Sprintf("The client picked you for '%s' at %s. We'll tell you when their payment is in escrow, so wait for that before starting.",
			job.Title, formatNaira(app.PriceBid)), contractLink)

	return contract, nil
}

// ConfirmHire runs once a contract's first payment is in escrow. The job's
// switch to active is safe to repeat; the messages go out once per contract.
func (u *jobUsecase) ConfirmHire(ctx context.Context, contract *domain.Contract) {
	link := "/contracts/" + contract.ID
	var job *domain.Job
	if contract.JobID != "" {
		var err error
		job, err = u.jobRepo.GetByID(ctx, contract.JobID)
		if err != nil || job.ContractID != contract.ID {
			log.Printf("ConfirmHire %s: the job isn't waiting on this contract (%v)", contract.ID, err)
			return
		}
		if job.Status == "pending_hire_funding" {
			job.Status, job.UpdatedAt = "active", time.Now()
			if err := u.jobRepo.Update(ctx, job); err != nil {
				log.Printf("ConfirmHire %s: %v", contract.ID, err)
				return
			}
		}
	}
	if first, err := u.contractRepo.MarkHireConfirmed(ctx, contract.ID, time.Now()); err != nil || !first {
		return
	}
	if job == nil {
		u.notifyAndEmail(ctx, contract.MusicianID, "Booking confirmed",
			fmt.Sprintf("The client paid for '%s' and the money is held in escrow. You can start.", contract.Title), link)
		u.notifyAndEmail(ctx, contract.ClientID, "Payment received",
			fmt.Sprintf("Your payment for '%s' is held in escrow until you release it.", contract.Title), link)
		return
	}
	if apps, err := u.jobRepo.ListApplications(ctx, job.ID); err == nil {
		for _, app := range apps {
			switch {
			case app.MusicianID == contract.MusicianID && app.Status == "accepted_pending_payment":
				app.Status = "accepted"
				_ = u.jobRepo.UpdateApplication(ctx, app)
			case app.Status == "pending" || app.Status == "shortlisted":
				app.Status = "rejected"
				_ = u.jobRepo.UpdateApplication(ctx, app)
				u.notify(ctx, app.MusicianID, "Gig filled",
					fmt.Sprintf("'%s' has been filled by another applicant. Thanks for applying.", job.Title))
			}
		}
	}
	u.notifyAndEmail(ctx, contract.MusicianID, "You're hired",
		fmt.Sprintf("The client paid for '%s' and the money is held in escrow. You can start.", job.Title), link)
	u.notifyAndEmail(ctx, contract.ClientID, "Hire confirmed",
		fmt.Sprintf("Your payment for '%s' is held in escrow until you release it.", job.Title), link)
}

// CancelHire calls off a hire the client hasn't paid for. A payment that
// lands afterwards is refunded automatically (see placePayment).
func (u *jobUsecase) CancelHire(ctx context.Context, clientID, jobID string) (*domain.Job, error) {
	job, err := u.jobRepo.GetByID(ctx, jobID)
	if err != nil {
		return nil, fmt.Errorf("job not found: %w", err)
	}
	if job.ClientID != clientID {
		return nil, errors.New("unauthorized: only the job's creator can cancel its hire")
	}
	if job.Status != "pending_hire_funding" {
		return nil, errors.New("there's no unpaid hire on this gig to cancel")
	}
	contract, err := u.contractRepo.GetByID(ctx, job.ContractID)
	if err != nil {
		return nil, fmt.Errorf("contract not found: %w", err)
	}
	if contract.HireMilestoneID != "" {
		won, err := u.milestoneRepo.CompareAndSwapStatus(ctx, contract.HireMilestoneID, "accepted", "cancelled")
		if err != nil {
			return nil, err
		}
		if !won {
			return nil, errors.New("this hire has already been paid for — refresh the page")
		}
	}
	contract.Status, contract.UpdatedAt = "cancelled", time.Now()
	if err := u.contractRepo.Update(ctx, contract); err != nil {
		return nil, fmt.Errorf("failed to cancel the contract: %w", err)
	}
	reopenUnpaidHire(ctx, u.jobRepo, contract, "pending")
	u.notifyAndEmail(ctx, contract.MusicianID, "Hire cancelled",
		fmt.Sprintf("The client called off the hire for '%s' before paying. Your application is back in their list.", job.Title), "/jobs/mine")
	return u.jobRepo.GetByID(ctx, jobID)
}

func (u *jobUsecase) sortJobs(ctx context.Context, jobs []*domain.Job, filter domain.JobFilter) {
	desc := filter.SortOrder != "asc"
	switch filter.SortBy {
	case "budget", "price":
		sort.SliceStable(jobs, func(i, j int) bool {
			if desc {
				return jobs[i].Budget > jobs[j].Budget
			}
			return jobs[i].Budget < jobs[j].Budget
		})
	case "applications", "popularity":
		counts := make(map[string]int, len(jobs))
		for _, job := range jobs {
			count, err := u.jobRepo.CountApplications(ctx, job.ID)
			if err == nil {
				counts[job.ID] = count
			}
		}
		sort.SliceStable(jobs, func(i, j int) bool {
			if desc {
				return counts[jobs[i].ID] > counts[jobs[j].ID]
			}
			return counts[jobs[i].ID] < counts[jobs[j].ID]
		})
	case "relevance":
		musician, _ := u.userRepo.GetByID(ctx, filter.MusicianID)
		sort.SliceStable(jobs, func(i, j int) bool {
			return relevanceScore(jobs[i], musician) > relevanceScore(jobs[j], musician)
		})
	default:
		sort.SliceStable(jobs, func(i, j int) bool {
			if desc {
				return jobs[i].CreatedAt.After(jobs[j].CreatedAt)
			}
			return jobs[i].CreatedAt.Before(jobs[j].CreatedAt)
		})
	}
}

func relevanceScore(job *domain.Job, musician *domain.User) int {
	if musician == nil {
		return 0
	}
	score := 0
	if musician.MusicianProfile != nil {
		if containsFold(musician.MusicianProfile.Genres, job.Genre) {
			score += 3
		}
		if containsFold(musician.MusicianProfile.Instruments, job.Instrument) {
			score += 3
		}
	}
	if strings.EqualFold(job.Location, musician.Location) {
		score += 2
	}
	return score
}

func containsFold(values []string, target string) bool {
	if target == "" {
		return false
	}
	for _, v := range values {
		if strings.EqualFold(v, target) {
			return true
		}
	}
	return false
}

func (u *jobUsecase) SaveJob(ctx context.Context, musicianID, jobID string) error {
	if _, err := u.jobRepo.GetByID(ctx, jobID); err != nil {
		return errors.New("job not found")
	}
	musician, err := u.userRepo.GetByID(ctx, musicianID)
	if err != nil {
		return err
	}
	if musician.Role != "musician" {
		return errors.New("only musicians can save jobs")
	}
	if musician.MusicianProfile == nil {
		musician.MusicianProfile = &domain.MusicianProfile{}
	}
	if containsFold(musician.MusicianProfile.SavedJobIDs, jobID) {
		return nil
	}
	musician.MusicianProfile.SavedJobIDs = append(musician.MusicianProfile.SavedJobIDs, jobID)
	return u.userRepo.Update(ctx, musician)
}

func (u *jobUsecase) UnsaveJob(ctx context.Context, musicianID, jobID string) error {
	musician, err := u.userRepo.GetByID(ctx, musicianID)
	if err != nil {
		return err
	}
	if musician.MusicianProfile == nil {
		return nil
	}
	kept := musician.MusicianProfile.SavedJobIDs[:0]
	for _, id := range musician.MusicianProfile.SavedJobIDs {
		if id != jobID {
			kept = append(kept, id)
		}
	}
	musician.MusicianProfile.SavedJobIDs = kept
	return u.userRepo.Update(ctx, musician)
}

func (u *jobUsecase) ListSavedJobs(ctx context.Context, musicianID string) ([]*domain.Job, error) {
	musician, err := u.userRepo.GetByID(ctx, musicianID)
	if err != nil {
		return nil, err
	}
	if musician.MusicianProfile == nil || len(musician.MusicianProfile.SavedJobIDs) == 0 {
		return []*domain.Job{}, nil
	}
	jobs := make([]*domain.Job, 0, len(musician.MusicianProfile.SavedJobIDs))
	for _, id := range musician.MusicianProfile.SavedJobIDs {
		job, err := u.jobRepo.GetByID(ctx, id)
		if err != nil {
			continue // job was deleted since being saved — skip it silently
		}
		jobs = append(jobs, job)
	}
	u.populateJobStats(ctx, jobs)
	return jobs, nil
}

// populateJobStats attaches read-only, query-time-only stats (proposal
// count, client rating) to each job in a list — used everywhere a job
// board card is rendered so it can show real numbers instead of nothing.
func (u *jobUsecase) populateJobStats(ctx context.Context, jobs []*domain.Job) {
	for _, job := range jobs {
		if count, err := u.jobRepo.CountApplications(ctx, job.ID); err == nil {
			job.ApplicationCount = count
		}
		if avg, n, err := u.averageRating(ctx, job.ClientID); err == nil {
			job.ClientRating = avg
			job.ClientReviewCount = n
		}
	}
}

func (u *jobUsecase) averageRating(ctx context.Context, userID string) (float64, int, error) {
	reviews, err := u.reviewRepo.ListByReviewee(ctx, userID)
	if err != nil {
		return 0, 0, err
	}
	if len(reviews) == 0 {
		return 0, 0, nil
	}
	sum := 0
	for _, rv := range reviews {
		sum += rv.Rating
	}
	return float64(sum) / float64(len(reviews)), len(reviews), nil
}

// buildClientInfo assembles the "About the client" panel shown on a job's
// detail view. Every field is derived from real jobs/contracts/reviews —
// best-effort throughout, since a stats lookup failure shouldn't 404 the
// job itself.
func (u *jobUsecase) buildClientInfo(ctx context.Context, clientID string) *domain.JobClientInfo {
	client, err := u.userRepo.GetByID(ctx, clientID)
	if err != nil {
		return nil
	}

	info := &domain.JobClientInfo{
		Name:        client.Name,
		Location:    client.Location,
		MemberSince: client.CreatedAt,
	}
	if client.ClientProfile != nil {
		info.CompanyName = client.ClientProfile.CompanyName
	}
	if avg, n, err := u.averageRating(ctx, clientID); err == nil {
		info.Rating = avg
		info.ReviewCount = n
	}

	if clientJobs, err := u.jobRepo.List(ctx, domain.JobFilter{ClientID: clientID}); err == nil {
		info.JobsPosted = len(clientJobs)
		hired := 0
		for _, j := range clientJobs {
			if j.Status == "open" {
				info.OpenJobs++
			}
			if j.MusicianID != "" {
				hired++
			}
		}
		if info.JobsPosted > 0 {
			info.HireRate = float64(hired) / float64(info.JobsPosted) * 100
		}
	}

	if contracts, err := u.contractRepo.ListForUser(ctx, clientID, "client"); err == nil {
		sort.SliceStable(contracts, func(i, j int) bool { return contracts[i].CreatedAt.After(contracts[j].CreatedAt) })
		for _, c := range contracts {
			if c.Status == "completed" {
				info.TotalSpent += c.Price
			}
		}
		const recentHiresLimit = 5
		for i, c := range contracts {
			if i >= recentHiresLimit {
				break
			}
			name := "Musician"
			if musician, err := u.userRepo.GetByID(ctx, c.MusicianID); err == nil && musician != nil {
				name = musician.Name
			}
			info.RecentHires = append(info.RecentHires, domain.JobClientHire{
				MusicianName: name,
				JobTitle:     c.Title,
				Status:       c.Status,
				Date:         c.CreatedAt,
			})
		}
	}

	return info
}

func (u *jobUsecase) notifyAndEmail(ctx context.Context, userID, title, message, link string) {
	notif := &domain.Notification{
		UserID:    userID,
		Title:     title,
		Message:   message,
		Link:      link,
		IsRead:    false,
		CreatedAt: time.Now(),
	}
	_ = u.notifRepo.Create(ctx, notif)
	if user, err := u.userRepo.GetByID(ctx, userID); err == nil && user.Email != "" {
		if err := sendEmailFn(user.Email, title, message); err != nil {
			log.Printf("notifyAndEmail: email to %s failed: %v", user.Email, err)
		}
	}
}
