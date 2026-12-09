package http_test

import (
	"net/http"
	"testing"

	"gigpurse/internal/domain"
)

// Hiring from a job, or accepting a booking, makes the contract and its first
// payment together. The hire is only confirmed once that money is in escrow.

type hireFixture struct {
	*escrowFixture
	jobID           string
	apps            map[string]string // talent token → application ID
	secondTok       string
	secondID        string
	bookingContract string
}

func newHireFixture(t *testing.T) *hireFixture {
	t.Helper()
	f := &hireFixture{escrowFixture: newEscrowFixture(t), apps: map[string]string{}}
	f.bookingContract = f.contractID

	u := f.signup("second@example.com", "password123", "musician", "Second musician")
	f.verifyEmail(f.app, u.ID, "second@example.com", "444444")
	f.secondID, f.secondTok = u.ID, f.login("second@example.com", "password123")
	f.post("/payout-account", f.secondTok, map[string]any{
		"bank_code": "000", "bank_name": "Fake Test Bank", "account_number": "0123456780",
	}, http.StatusOK, nil)

	var job domain.Job
	f.post("/jobs", f.clientTok, map[string]any{
		"title": "Wedding guitarist", "description": "Saturday evening", "budget": 400, "genre": "Afrobeats",
	}, http.StatusCreated, &job)
	if job.Status != "open" {
		t.Fatalf("a new gig should be live straight away, got %q", job.Status)
	}
	f.jobID = job.ID
	for tok, bid := range map[string]float64{f.musicianTok: 300, f.secondTok: 350} {
		var app domain.JobApplication
		f.post("/jobs/apply", tok, map[string]any{"job_id": job.ID, "proposal": "I can do it", "price_bid": bid}, http.StatusCreated, &app)
		f.apps[tok] = app.ID
	}
	return f
}

func (f *hireFixture) job() (j domain.Job) {
	f.get("/jobs?id="+f.jobID, f.clientTok, http.StatusOK, &j)
	return
}

func (f *hireFixture) appStatus(tok string) string {
	f.t.Helper()
	var apps []domain.JobApplication
	f.get("/jobs/applications?job_id="+f.jobID, f.clientTok, http.StatusOK, &apps)
	for _, a := range apps {
		if a.ID == f.apps[tok] {
			return a.Status
		}
	}
	f.t.Fatalf("application %s not found", f.apps[tok])
	return ""
}

func (f *hireFixture) contract(id string) (c domain.Contract) {
	f.get("/contracts?id="+id, f.clientTok, http.StatusOK, &c)
	return
}

func (f *hireFixture) hire(tok string) domain.Contract {
	var c domain.Contract
	f.post("/jobs/applications/accept", f.clientTok, map[string]any{"application_id": f.apps[tok]}, http.StatusOK, &c)
	if c.HireMilestoneID == "" {
		f.t.Fatalf("hiring should make the first payment, got %+v", c)
	}
	f.contractID = c.ID
	return c
}

func (f *escrowFixture) notified(tok, title string) (n int) {
	var ns []domain.Notification
	f.get("/notifications", tok, http.StatusOK, &ns)
	for _, x := range ns {
		if x.Title == title {
			n++
		}
	}
	return
}

func TestHire_JobIsConfirmedOnceThePaymentIsInEscrow(t *testing.T) {
	f := newHireFixture(t)
	c := f.hire(f.musicianTok)

	// Picked, not hired: the job is held while the client pays.
	m := f.milestone(c.HireMilestoneID)
	if !m.ConfirmsHire {
		t.Fatal("the first payment should be marked as the one that confirms the hire")
	}
	if m.Status != "accepted" || m.Amount != 300 || m.Title != "Agreed price" || c.Price != 300 {
		t.Fatalf("the first payment should be agreed at the bid, got %+v (contract price %v)", m, c.Price)
	}
	if j := f.job(); j.Status != "pending_hire_funding" || j.ContractID != c.ID || j.MusicianID != f.musicianID {
		t.Fatalf("the job should wait for the payment, got %+v", j)
	}
	if s := f.appStatus(f.musicianTok); s != "accepted_pending_payment" {
		t.Fatalf("picked application is %q", s)
	}
	if s := f.appStatus(f.secondTok); s != "pending" {
		t.Fatalf("other applicants stay in the running until the payment lands, got %q", s)
	}
	if f.notified(f.clientTok, "Pay to confirm your hire") != 1 || f.notified(f.musicianTok, "You've been picked") != 1 {
		t.Fatal("both sides should be told what happens next")
	}
	// Only one hire at a time.
	f.post("/jobs/applications/accept", f.clientTok, map[string]any{"application_id": f.apps[f.secondTok]}, http.StatusBadRequest, nil)

	// Paid.
	reference := f.startFunding(c.HireMilestoneID)
	f.app.paypetal.PayCore(reference)
	f.webhook(reference)
	f.finalize(reference, http.StatusOK)
	f.webhook(reference)

	f.status(c.HireMilestoneID, "funded")
	if j := f.job(); j.Status != "active" {
		t.Fatalf("a paid hire makes the job active, got %q", j.Status)
	}
	if f.appStatus(f.musicianTok) != "accepted" || f.appStatus(f.secondTok) != "rejected" {
		t.Fatal("the hire and the other applicants should be settled once paid")
	}
	if got := f.contract(c.ID); got.HireConfirmedAt == nil {
		t.Fatal("the contract should record when the hire was confirmed")
	}
	for tok, title := range map[string]string{f.musicianTok: "You're hired", f.clientTok: "Hire confirmed", f.secondTok: "Gig filled"} {
		if n := f.notified(tok, title); n != 1 {
			t.Errorf("%q sent %d times, want once", title, n)
		}
	}
	if n := f.notified(f.musicianTok, "Escrow funded"); n != 0 {
		t.Errorf("the hire message replaces the generic one, got %d", n)
	}
	// Too late to call it off now.
	f.post("/jobs/hire/cancel", f.clientTok, map[string]any{"job_id": f.jobID}, http.StatusBadRequest, nil)
}

func TestHire_ClientCanCallOffAnUnpaidHire(t *testing.T) {
	f := newHireFixture(t)
	first := f.hire(f.musicianTok)
	reference := f.startFunding(first.HireMilestoneID) // checkout opened, never finished

	// Only the job's owner.
	f.post("/jobs/hire/cancel", f.musicianTok, map[string]any{"job_id": f.jobID}, http.StatusForbidden, nil)
	f.post("/jobs/hire/cancel", f.clientTok, map[string]any{"job_id": f.jobID}, http.StatusOK, nil)

	if j := f.job(); j.Status != "open" || j.ContractID != "" || j.MusicianID != "" {
		t.Fatalf("the gig should be back on the board, got %+v", j)
	}
	if f.appStatus(f.musicianTok) != "pending" {
		t.Fatal("the client changed their mind, so the application goes back in the pile")
	}
	if got := f.contract(first.ID); got.Status != "cancelled" {
		t.Fatalf("contract is %q", got.Status)
	}
	f.status(first.HireMilestoneID, "cancelled")
	if f.notified(f.musicianTok, "Hire cancelled") != 1 {
		t.Fatal("the talent should be told")
	}

	// Paying the old checkout afterwards refunds it, and doesn't hire anyone.
	f.app.paypetal.PayCore(reference)
	f.webhook(reference)
	if s := f.milestone(first.HireMilestoneID).Status; s != "refunding" && s != "refunded" {
		t.Fatalf("a late payment should be refunded, got %q", s)
	}
	if j := f.job(); j.Status != "open" {
		t.Fatalf("a late payment must not hire anyone, got %q", j.Status)
	}

	// The client can now pick someone else.
	second := f.hire(f.secondTok)
	if j := f.job(); j.Status != "pending_hire_funding" || j.ContractID != second.ID {
		t.Fatalf("got %+v", j)
	}
}

func TestHire_EndingTheContractBeforePayingReopensTheGig(t *testing.T) {
	f := newHireFixture(t)
	c := f.hire(f.musicianTok)

	// The first payment can't be pulled on its own: that would leave the
	// gig held for a hire that can never be paid.
	f.post("/milestones/cancel", f.clientTok, f.body(c.HireMilestoneID), http.StatusBadRequest, nil)

	// The talent pulls out.
	f.post("/contracts/end", f.musicianTok, map[string]any{"contract_id": c.ID}, http.StatusOK, nil)
	if j := f.job(); j.Status != "open" {
		t.Fatalf("the gig should be back on the board, got %q", j.Status)
	}
	if f.appStatus(f.musicianTok) != "rejected" {
		t.Fatal("a talent who pulled out shouldn't be offered the gig again")
	}
	f.hire(f.secondTok)
}

func TestHire_BookingIsConfirmedOnce(t *testing.T) {
	f := newHireFixture(t)
	f.contractID = f.bookingContract
	c := f.contract(f.bookingContract)
	if c.HireMilestoneID == "" {
		t.Fatal("accepting a booking should make its payment")
	}
	if m := f.milestone(c.HireMilestoneID); m.Status != "accepted" || m.Amount != 500 {
		t.Fatalf("the booking's payment should be agreed at its price, got %+v", m)
	}
	if f.notified(f.clientTok, "Booking accepted: pay to confirm") != 1 {
		t.Fatal("the client should be asked to pay")
	}

	reference := f.startFunding(c.HireMilestoneID)
	f.app.paypetal.PayCore(reference)
	f.webhook(reference)
	f.finalize(reference, http.StatusOK)
	f.finalize(reference, http.StatusOK)
	f.webhook(reference)

	if n := f.notified(f.musicianTok, "Booking confirmed"); n != 1 {
		t.Fatalf("'Booking confirmed' sent %d times, want once", n)
	}
	// Once confirmed, it's an ordinary funded payment.
	f.releaseCore(c.HireMilestoneID)
	f.status(c.HireMilestoneID, "releasing")
}

func TestApplication_TalentCanEditOrWithdrawUntilPicked(t *testing.T) {
	f := newHireFixture(t)
	mine := f.apps[f.musicianTok]
	edit := func(tok string, bid float64, want int) {
		f.t.Helper()
		f.put("/jobs/applications/mine", tok, map[string]any{"application_id": mine, "proposal": "Updated: I'll bring my own amp", "price_bid": bid}, want, nil)
	}

	// Only the talent who applied, and only with a real bid.
	edit(f.secondTok, 280, http.StatusForbidden)
	edit(f.clientTok, 280, http.StatusForbidden)
	edit(f.musicianTok, 0, http.StatusBadRequest)

	edit(f.musicianTok, 280, http.StatusOK)
	var apps []domain.JobApplication
	f.get("/jobs/applications?job_id="+f.jobID, f.clientTok, http.StatusOK, &apps)
	for _, a := range apps {
		if a.ID == mine && (a.PriceBid != 280 || a.Proposal != "Updated: I'll bring my own amp" || a.EditedAt == nil) {
			t.Fatalf("the client should see the new bid, got %+v", a)
		}
	}
	if f.notified(f.clientTok, "Application updated") != 1 {
		t.Fatal("the client should be told the application changed")
	}

	// Applying again is refused; editing is the way.
	f.post("/jobs/apply", f.musicianTok, map[string]any{"job_id": f.jobID, "proposal": "again", "price_bid": 1}, http.StatusBadRequest, nil)

	// The talent's own list says which gig and client each application is for.
	var own []domain.JobApplication
	f.get("/jobs/applications", f.musicianTok, http.StatusOK, &own)
	if len(own) != 1 || own[0].Job == nil || own[0].Job.ClientID != f.clientID || own[0].Job.Title != "Wedding guitarist" {
		t.Fatalf("expected the gig on the talent's application, got %+v", own)
	}

	// Withdrawing takes it out of the client's list and the count.
	f.post("/jobs/applications/withdraw", f.secondTok, map[string]any{"application_id": mine}, http.StatusForbidden, nil)
	f.post("/jobs/applications/withdraw", f.musicianTok, map[string]any{"application_id": mine}, http.StatusOK, nil)
	f.post("/jobs/applications/withdraw", f.musicianTok, map[string]any{"application_id": mine}, http.StatusBadRequest, nil)
	edit(f.musicianTok, 300, http.StatusBadRequest)
	apps = nil
	f.get("/jobs/applications?job_id="+f.jobID, f.clientTok, http.StatusOK, &apps)
	if len(apps) != 1 || apps[0].ID == mine {
		t.Fatalf("a withdrawn application shouldn't be in the client's list, got %+v", apps)
	}
	if j := f.job(); j.ApplicationCount != 1 {
		t.Fatalf("expected 1 applicant after the withdrawal, got %d", j.ApplicationCount)
	}
	if f.notified(f.clientTok, "Application withdrawn") != 1 {
		t.Fatal("the client should be told about the withdrawal")
	}

	// They can apply again while the gig is open.
	var again domain.JobApplication
	f.post("/jobs/apply", f.musicianTok, map[string]any{"job_id": f.jobID, "proposal": "Changed my mind", "price_bid": 320}, http.StatusCreated, &again)

	// Once picked, it's a contract: no more editing or withdrawing here.
	f.apps[f.musicianTok] = again.ID
	f.hire(f.musicianTok)
	mine = again.ID
	edit(f.musicianTok, 100, http.StatusBadRequest)
	f.post("/jobs/applications/withdraw", f.musicianTok, map[string]any{"application_id": mine}, http.StatusBadRequest, nil)
}
