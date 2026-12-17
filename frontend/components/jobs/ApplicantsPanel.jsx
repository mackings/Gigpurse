"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { apiGet, apiPost, apiDelete } from "@/lib/api";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetDescription } from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import StatusBadge from "@/components/ui/status-badge";
import MediaThumb from "@/components/portfolio/MediaThumb";
import EditJobModal from "@/components/jobs/EditJobModal";
import ApplicantProfile from "@/components/jobs/ApplicantProfile";
import JobLoadError from "@/components/jobs/JobLoadError";
import {
  AlertDialog,
  AlertDialogTrigger,
  AlertDialogContent,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogAction,
  AlertDialogCancel,
} from "@/components/ui/alert-dialog";
import { jobTimeline } from "@/components/payments/MoneyTimeline";
import StepTrack from "@/components/payments/StepTrack";
import StagesEditor, { defaultStages, stagesForApi, stagesProblem } from "@/components/milestones/StagesEditor";
import { Switch } from "@/components/ui/switch";
import { formatMoney, initials, JOB_STATUS_LABELS } from "@/lib/utils";
import { usePricing } from "@/hooks/use-pricing";
import { payWithPopup } from "@/lib/payment-popup";
import { hirePaymentURL, hireErrorMessage } from "@/lib/hire-payment";
import { MapPin, Star, Pencil, XCircle, Trash2, Loader2, Lock, UserRound, FileText, BookmarkPlus, BookmarkMinus } from "lucide-react";
import { toast } from "sonner";
import { LogoLoader } from "@/components/ui/logo-loader";
import { posterFont } from "@/lib/poster-font";
import account from "@/components/account/account.module.css";
import lists from "@/app/profile/tabs.module.css";
import jobs from "@/app/jobs/jobs.module.css";
import styles from "@/app/dashboard/client/dashboard.module.css";

// Popups opened from here render outside the panel, so they bring its look along.
const dialogClassName = `${account.dialog} ${posterFont.className}`;

const APP_LABEL = {
  accepted_pending_payment: "Picked, awaiting your payment",
  accepted: "Hired",
  rejected: "Not selected",
};

function ApplicantRow({ app, jobStatus, contractId, onHire, isHiring, onShortlist, onUnshortlist, isTogglingShortlist, onViewProfile }) {
  const a = app.applicant;
  const { clientRate } = usePricing();
  // Optionally pay the bid in stages, released one at a time.
  const [inStages, setInStages] = useState(false);
  const [stages, setStages] = useState(() => defaultStages(app.price_bid));
  const stageProblem = inStages ? stagesProblem(stages, app.price_bid) : null;
  return (
    <article className={styles.applicant}>
      <header>
        <span className={styles.avatar} aria-hidden="true">
          {initials(a?.name || "?")}
        </span>
        <div>
          <h4>{a?.name || "Musician"}</h4>
          <div className={lists.meta}>
            {a?.review_count > 0 && (
              <span className={`${jobs.rating} ${styles.star}`}>
                <Star aria-hidden="true" />
                <strong>{a.rating.toFixed(1)}</strong> ({a.review_count})
              </span>
            )}
            {a?.location && (
              <span>
                <MapPin aria-hidden="true" />
                {a.location}
              </span>
            )}
            {a?.genres?.length > 0 && <span>{a.genres.join(", ")}</span>}
            {a?.instruments?.length > 0 && <span>{a.instruments.join(", ")}</span>}
          </div>
        </div>
        <span className={lists.tags}>
          <StatusBadge
            status={app.status === "accepted_pending_payment" ? "pending" : app.status}
            label={APP_LABEL[app.status]}
            className="rounded-none normal-case"
          />
        </span>
      </header>

      <p className={styles.proposal}>
        {app.proposal}
        {app.edited_at && <span> (edited)</span>}
      </p>

      {app.portfolio_items?.length > 0 && (
        <ul className={styles.thumbs} aria-label="Work they attached">
          {app.portfolio_items.map((item, i) => (
            <li key={item.id || i} title={item.title}>
              <MediaThumb item={item} className="rounded-none" />
            </li>
          ))}
        </ul>
      )}

      <footer>
        <p>
          Bid <strong>{formatMoney(app.price_bid)}</strong>
        </p>
        <div className={styles.buttons}>
          <Button variant="outline" className={jobs.button} onClick={() => onViewProfile(app)}>
            <UserRound aria-hidden="true" />
            View profile
          </Button>
          {app.status === "pending" && jobStatus === "open" && (
            <Button variant="outline" className={jobs.button} disabled={isTogglingShortlist} onClick={() => onShortlist(app.id)}>
              {isTogglingShortlist ? <Loader2 className="animate-spin" aria-hidden="true" /> : <BookmarkPlus aria-hidden="true" />}
              Shortlist
            </Button>
          )}
          {app.status === "shortlisted" && jobStatus === "open" && (
            <Button variant="outline" className={jobs.button} disabled={isTogglingShortlist} onClick={() => onUnshortlist(app.id)}>
              {isTogglingShortlist ? <Loader2 className="animate-spin" aria-hidden="true" /> : <BookmarkMinus aria-hidden="true" />}
              Remove
            </Button>
          )}
          {(app.status === "pending" || app.status === "shortlisted") && jobStatus === "open" && (
            <AlertDialog>
              <AlertDialogTrigger asChild>
                <Button variant="outline" disabled={isHiring} className={`${jobs.button} ${styles.solid}`}>
                  {isHiring ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Lock aria-hidden="true" />}
                  Hire &amp; pay
                </Button>
              </AlertDialogTrigger>
              <AlertDialogContent className={`${dialogClassName} ${styles.wide}`}>
                <AlertDialogHeader>
                  <AlertDialogTitle>Hire {a?.name || "this musician"}?</AlertDialogTitle>
                  <AlertDialogDescription asChild>
                    <div className="space-y-2">
                      <p>
                        You&apos;ll pay {formatMoney(app.price_bid * (1 + clientRate))} into escrow now: their bid of{" "}
                        {formatMoney(app.price_bid)} plus a {Math.round(clientRate * 100)}% service charge. Payment
                        processing fees may be added at checkout.
                      </p>
                      <p>
                        The money stays in escrow until you release it. The hire is confirmed once you&apos;ve paid; until then
                        you can cancel it and pick someone else.
                      </p>
                    </div>
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <div className={styles.stages}>
                  <label>
                    <span>
                      <strong>Release it in stages</strong>
                      <span>Pay once, then release each part as it&apos;s done. After the first release the rest can&apos;t be refunded.</span>
                    </span>
                    <Switch checked={inStages} onCheckedChange={setInStages} />
                  </label>
                  {inStages && <StagesEditor total={app.price_bid} value={stages} onChange={setStages} />}
                </div>
                <AlertDialogFooter>
                  <AlertDialogCancel>Not yet</AlertDialogCancel>
                  <AlertDialogAction onClick={() => onHire(app, inStages ? stagesForApi(stages) : null)} disabled={!!stageProblem}>
                    <Lock aria-hidden="true" />
                    Continue to payment
                  </AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          )}
          {(app.status === "accepted" || app.status === "accepted_pending_payment") && contractId && (
            <Button asChild variant="outline" className={`${jobs.button} ${app.status === "accepted" ? styles.solid : ""}`}>
              <Link href={`/contracts/${contractId}`}>
                <FileText aria-hidden="true" />
                Open contract
              </Link>
            </Button>
          )}
        </div>
      </footer>
    </article>
  );
}

export default function ApplicantsPanel({ job, open, onOpenChange }) {
  const queryClient = useQueryClient();
  const [editOpen, setEditOpen] = useState(false);
  const [hiringId, setHiringId] = useState(null);
  const [hireBusy, setHireBusy] = useState(null); // "pay" | "cancel"
  const [isClosing, setIsClosing] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [togglingShortlistId, setTogglingShortlistId] = useState(null);
  const [tab, setTab] = useState("all");
  // The applicant whose profile is open inside the panel. Opening one adds a
  // history entry, so the phone's back button returns to the list rather
  // than leaving the page.
  const [viewing, setViewing] = useState(null);
  const scrollRef = useRef(null);

  useEffect(() => {
    if (!viewing) return undefined;
    const onPop = () => setViewing(null);
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [viewing]);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: 0 });
  }, [viewing]);

  function viewProfile(app) {
    window.history.pushState({ ...window.history.state, applicantProfile: app.id }, "");
    setViewing(app);
  }

  function backToList() {
    if (window.history.state?.applicantProfile) window.history.back();
    else setViewing(null);
  }

  function handleOpenChange(next) {
    if (!next && viewing) backToList();
    onOpenChange(next);
  }

  const {
    data: applications,
    isLoading,
    isError: applicationsError,
    isFetching: applicationsFetching,
    refetch: refetchApplications,
  } = useQuery({
    queryKey: ["job-applications", job.id],
    queryFn: () => apiGet(`/jobs/applications?job_id=${job.id}`),
    enabled: open,
  });

  // The job carries its current hire's contract. Hires from before it did
  // are found by matching this job and musician against the client's
  // contracts.
  const { data: contracts } = useQuery({
    queryKey: ["contracts"],
    queryFn: () => apiGet("/contracts"),
    enabled: open && !job.contract_id && applications?.some((a) => a.status === "accepted"),
  });
  const contractIdByMusician = {};
  for (const c of contracts || []) {
    if (c.job_id === job.id) contractIdByMusician[c.musician_id] = c.id;
  }
  if (job.contract_id && job.musician_id) contractIdByMusician[job.musician_id] = job.contract_id;
  const picked = applications?.find((a) => a.status === "accepted_pending_payment");
  const timeline = jobTimeline(job.status);
  const editable = job.status === "open" || job.status === "pending_funding";
  const deletable = job.status === "pending_funding" || (job.status === "open" && !applications?.length);

  const shortlistedCount = applications?.filter((a) => a.status === "shortlisted").length || 0;
  const visibleApplications = tab === "shortlisted" ? applications?.filter((a) => a.status === "shortlisted") : applications;

  function refreshAll() {
    queryClient.invalidateQueries({ queryKey: ["job-applications", job.id] });
    queryClient.invalidateQueries({ queryKey: ["client-jobs"] });
    queryClient.invalidateQueries({ queryKey: ["contracts"] });
  }

  // Hiring makes the contract and its first payment at the talent's bid,
  // then goes straight to PayPetal's checkout. If paying fails, the hire is
  // kept and can be paid or cancelled from here or the contract.
  async function hire(app, stages) {
    setHiringId(app.id);
    let stage = "hire";
    try {
      await payWithPopup(
        async () => {
          const contract = await apiPost("/jobs/applications/accept", { application_id: app.id });
          refreshAll();
          if (stages?.length) {
            await apiPost("/milestones/stages", { contract_id: contract.id, milestone_id: contract.hire_milestone_id, stages });
          }
          stage = "pay";
          return hirePaymentURL(contract);
        },
        { onClose: refreshAll }
      );
    } catch (err) {
      toast.error(hireErrorMessage(err, stage));
    } finally {
      setHiringId(null);
    }
  }

  async function payPicked() {
    setHireBusy("pay");
    try {
      await payWithPopup(() => hirePaymentURL(job.contract_id), { onClose: refreshAll });
    } catch (err) {
      toast.error(hireErrorMessage(err, "pay"));
    } finally {
      setHireBusy(null);
    }
  }

  async function cancelHire() {
    setHireBusy("cancel");
    try {
      await apiPost("/jobs/hire/cancel", { job_id: job.id });
      toast.success("Hire cancelled. Your gig is back on the board.");
      refreshAll();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setHireBusy(null);
    }
  }

  async function shortlist(applicationId) {
    setTogglingShortlistId(applicationId);
    try {
      await apiPost("/jobs/applications/shortlist", { application_id: applicationId });
      queryClient.invalidateQueries({ queryKey: ["job-applications", job.id] });
    } catch (err) {
      toast.error(err.message);
    } finally {
      setTogglingShortlistId(null);
    }
  }

  async function unshortlist(applicationId) {
    setTogglingShortlistId(applicationId);
    try {
      await apiPost("/jobs/applications/unshortlist", { application_id: applicationId });
      queryClient.invalidateQueries({ queryKey: ["job-applications", job.id] });
    } catch (err) {
      toast.error(err.message);
    } finally {
      setTogglingShortlistId(null);
    }
  }

  async function closeJob() {
    setIsClosing(true);
    try {
      await apiPost("/jobs/close", { job_id: job.id });
      toast.success("Gig closed — it's no longer accepting applications.");
      queryClient.invalidateQueries({ queryKey: ["client-jobs"] });
      onOpenChange(false);
    } catch (err) {
      toast.error(err.message);
    } finally {
      setIsClosing(false);
    }
  }

  async function deleteJob() {
    setIsDeleting(true);
    try {
      await apiDelete("/jobs", { job_id: job.id });
      toast.success("Gig deleted.");
      queryClient.invalidateQueries({ queryKey: ["client-jobs"] });
      onOpenChange(false);
    } catch (err) {
      toast.error(err.message);
    } finally {
      setIsDeleting(false);
    }
  }

  const confirm = (trigger, title, description, action, actionLabel, busy, cancelLabel = "Cancel") => (
    <AlertDialog>
      <AlertDialogTrigger asChild>{trigger}</AlertDialogTrigger>
      <AlertDialogContent className={dialogClassName}>
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription>{description}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>{cancelLabel}</AlertDialogCancel>
          <AlertDialogAction onClick={action} disabled={busy}>
            {busy && <Loader2 className="animate-spin" aria-hidden="true" />}
            {actionLabel}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );

  return (
    <>
      <Sheet open={open} onOpenChange={handleOpenChange}>
        <SheetContent className={`${account.sheet} ${jobs.sheet} ${posterFont.className}`}>
          <SheetHeader className="sr-only">
            <SheetTitle>{viewing ? viewing.applicant?.name || "Applicant" : job.title}</SheetTitle>
            <SheetDescription>{viewing ? "Applicant profile" : "Job details and applicants"}</SheetDescription>
          </SheetHeader>
          <div ref={scrollRef} className={jobs.panel}>
            <header className={jobs.panelHead}>
              <div className={jobs.titleRow}>
                <h2>{viewing ? viewing.applicant?.name || "Applicant" : job.title}</h2>
              </div>
              {!viewing && (
                <div className={jobs.headMeta}>
                  <span className={`${lists.tags} ${styles.onTeal}`}>
                    <StatusBadge status={job.status} label={JOB_STATUS_LABELS[job.status]} className="rounded-none normal-case" />
                  </span>
                  {job.location && (
                    <span>
                      <MapPin aria-hidden="true" />
                      {job.location}
                    </span>
                  )}
                  <span>
                    Budget <strong>{formatMoney(job.budget)}</strong>
                  </span>
                </div>
              )}
            </header>

            <div className={jobs.stacked}>
              {viewing ? (
                <ApplicantProfile musicianId={viewing.musician_id} application={viewing} onBack={backToList} />
              ) : (
                <>
                  <section className={styles.gig}>
                    <StepTrack {...timeline} label="Where this gig is" />
                    {job.description && <p className={jobs.summary}>{job.description}</p>}
                    {(editable || job.status === "open" || deletable) && (
                      <div className={styles.buttons}>
                        {editable && (
                          <Button variant="outline" className={jobs.button} onClick={() => setEditOpen(true)}>
                            <Pencil aria-hidden="true" />
                            Edit gig
                          </Button>
                        )}
                        {job.status === "open" &&
                          confirm(
                            <Button variant="outline" className={`${jobs.button} ${styles.danger}`}>
                              <XCircle aria-hidden="true" />
                              Close job
                            </Button>,
                            "Close this gig?",
                            "It'll stop accepting applications immediately. Anyone with a pending or shortlisted application will be notified.",
                            closeJob,
                            "Close job",
                            isClosing
                          )}
                        {deletable &&
                          confirm(
                            <Button variant="outline" className={`${jobs.button} ${styles.danger}`}>
                              <Trash2 aria-hidden="true" />
                              Delete
                            </Button>,
                            "Delete this gig?",
                            "Nobody has applied yet, so this removes it for good. It can't be undone.",
                            deleteJob,
                            "Delete",
                            isDeleting
                          )}
                      </div>
                    )}
                  </section>

                  {job.status === "pending_hire_funding" && (
                    <section className={jobs.application}>
                      <h3>You picked {picked?.applicant?.name || "a musician"}. Pay to confirm the hire.</h3>
                      <p>
                        {picked ? `Their bid is ${formatMoney(picked.price_bid)}. ` : ""}The money stays in escrow until you release it.
                        Other applicants are told the gig is filled only once you&apos;ve paid.
                      </p>
                      <div className={styles.buttons}>
                        <Button variant="outline" onClick={payPicked} disabled={!!hireBusy} className={`${jobs.button} ${styles.solid}`}>
                          {hireBusy === "pay" ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Lock aria-hidden="true" />}
                          Pay now
                        </Button>
                        {confirm(
                          <Button variant="outline" disabled={!!hireBusy} className={jobs.button}>
                            {hireBusy === "cancel" ? <Loader2 className="animate-spin" aria-hidden="true" /> : <XCircle aria-hidden="true" />}
                            Cancel hire
                          </Button>,
                          "Cancel this hire?",
                          "Nothing has been paid, so the gig goes back on the board and you can pick someone else. If a payment you started goes through afterwards, it's refunded automatically.",
                          cancelHire,
                          "Cancel hire",
                          false,
                          "Keep the hire"
                        )}
                      </div>
                    </section>
                  )}

                  <section className={jobs.sections}>
                    <div className={styles.applicantsHead}>
                      <h3>Applicants {applications?.length > 0 && `(${applications.length})`}</h3>
                      {shortlistedCount > 0 && (
                        <div className={styles.toggle} role="group" aria-label="Show">
                          <button type="button" aria-pressed={tab === "all"} onClick={() => setTab("all")}>
                            All
                          </button>
                          <button type="button" aria-pressed={tab === "shortlisted"} onClick={() => setTab("shortlisted")}>
                            Shortlisted ({shortlistedCount})
                          </button>
                        </div>
                      )}
                    </div>
                    {isLoading ? (
                      <div className={styles.loading}>
                        <LogoLoader size="sm" />
                      </div>
                    ) : applicationsError && !applications?.length ? (
                      <JobLoadError title="The applicants didn't load" onRetry={refetchApplications} retrying={applicationsFetching}>
                        Check your connection, then try again.
                      </JobLoadError>
                    ) : visibleApplications?.length ? (
                      <div className={lists.list}>
                        {visibleApplications.map((app) => (
                          <ApplicantRow
                            key={app.id}
                            app={app}
                            jobStatus={job.status}
                            contractId={contractIdByMusician[app.musician_id]}
                            onHire={hire}
                            isHiring={hiringId === app.id}
                            onShortlist={shortlist}
                            onUnshortlist={unshortlist}
                            isTogglingShortlist={togglingShortlistId === app.id}
                            onViewProfile={viewProfile}
                          />
                        ))}
                      </div>
                    ) : (
                      <p className={lists.empty}>{tab === "shortlisted" ? "No shortlisted applicants yet." : "No applications yet."}</p>
                    )}
                  </section>
                </>
              )}
            </div>
          </div>
        </SheetContent>
      </Sheet>

      <EditJobModal job={job} open={editOpen} onOpenChange={setEditOpen} dialogClassName={dialogClassName} />
    </>
  );
}
