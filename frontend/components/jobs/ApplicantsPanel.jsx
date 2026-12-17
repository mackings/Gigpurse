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
import MoneyTimeline, { jobTimeline } from "@/components/payments/MoneyTimeline";
import StagesEditor, { defaultStages, stagesForApi, stagesProblem } from "@/components/milestones/StagesEditor";
import { Switch } from "@/components/ui/switch";
import { formatMoney, JOB_STATUS_LABELS } from "@/lib/utils";
import { usePricing } from "@/hooks/use-pricing";
import { payWithPopup } from "@/lib/payment-popup";
import { hirePaymentURL, hireErrorMessage } from "@/lib/hire-payment";
import { MapPin, Star, Pencil, XCircle, Trash2, Loader2, Lock, UserRound, FileText, BookmarkPlus, BookmarkMinus } from "lucide-react";
import { toast } from "sonner";
import { LogoLoader } from "@/components/ui/logo-loader";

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
    <div className="p-4 rounded-xl border border-border bg-card space-y-3">
      <div className="flex items-start gap-3">
        <div className="w-9 h-9 rounded-full bg-primary flex items-center justify-center text-primary-foreground text-sm font-semibold shrink-0">
          {(a?.name || "?").charAt(0).toUpperCase()}
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center justify-between gap-2">
            <p className="font-medium text-foreground truncate">{a?.name || "Musician"}</p>
            <StatusBadge
              status={app.status === "accepted_pending_payment" ? "pending" : app.status}
              label={APP_LABEL[app.status]}
              className="normal-case"
            />
          </div>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 mt-0.5 text-xs text-muted-foreground">
            {a?.review_count > 0 && (
              <span className="flex items-center gap-1">
                <Star className="w-3 h-3 text-amber-500 fill-amber-500" />
                {a.rating.toFixed(1)} ({a.review_count})
              </span>
            )}
            {a?.location && (
              <span className="flex items-center gap-1">
                <MapPin className="w-3 h-3" />
                {a.location}
              </span>
            )}
            {a?.genres?.length > 0 && <span>{a.genres.join(", ")}</span>}
            {a?.instruments?.length > 0 && <span>{a.instruments.join(", ")}</span>}
          </div>
        </div>
      </div>

      <p className="text-sm text-foreground">
        {app.proposal}
        {app.edited_at && <span className="ml-1.5 text-xs text-muted-foreground">(edited)</span>}
      </p>

      {app.portfolio_items?.length > 0 && (
        <div className="flex gap-1.5 overflow-x-auto pb-1">
          {app.portfolio_items.map((item, i) => (
            <div key={item.id || i} className="w-14 h-14 rounded-lg overflow-hidden border border-border shrink-0" title={item.title}>
              <MediaThumb item={item} className="rounded-none" />
            </div>
          ))}
        </div>
      )}

      <div className="flex items-center justify-between pt-1 flex-wrap gap-2">
        <span className="text-sm text-muted-foreground">
          Bid <span className="text-base font-semibold text-foreground tabular-nums">{formatMoney(app.price_bid)}</span>
        </span>
        <div className="flex items-center gap-2 flex-wrap">
          <Button size="sm" variant="outline" className="gap-1.5" onClick={() => onViewProfile(app)}>
            <UserRound className="w-3.5 h-3.5" />
            View profile
          </Button>
          {app.status === "pending" && jobStatus === "open" && (
            <Button size="sm" variant="outline" disabled={isTogglingShortlist} onClick={() => onShortlist(app.id)} className="gap-1.5">
              {isTogglingShortlist ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <BookmarkPlus className="w-3.5 h-3.5" />}
              Shortlist
            </Button>
          )}
          {app.status === "shortlisted" && jobStatus === "open" && (
            <Button size="sm" variant="outline" disabled={isTogglingShortlist} onClick={() => onUnshortlist(app.id)} className="gap-1.5">
              {isTogglingShortlist ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <BookmarkMinus className="w-3.5 h-3.5" />}
              Remove
            </Button>
          )}
          {(app.status === "pending" || app.status === "shortlisted") && jobStatus === "open" && (
            <AlertDialog>
              <AlertDialogTrigger asChild>
                <Button size="sm" disabled={isHiring} className="gap-1.5">
                  {isHiring ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Lock className="w-3.5 h-3.5" />}
                  Hire &amp; pay
                </Button>
              </AlertDialogTrigger>
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>Hire {a?.name || "this musician"}?</AlertDialogTitle>
                  <AlertDialogDescription asChild>
                    <div className="space-y-2">
                      <p>
                        You&apos;ll pay {formatMoney(app.price_bid * (1 + clientRate))} into escrow now: their bid of{" "}
                        {formatMoney(app.price_bid)} plus GigPurse&apos;s {Math.round(clientRate * 100)}% fee. PayPetal may add a
                        processing fee at checkout.
                      </p>
                      <p>
                        The money stays in escrow until you release it. The hire is confirmed once you&apos;ve paid; until then
                        you can cancel it and pick someone else.
                      </p>
                    </div>
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <div className="rounded-xl border border-border p-3 space-y-3">
                  <label className="flex items-center justify-between gap-3 cursor-pointer">
                    <span>
                      <span className="block text-sm font-medium text-foreground">Release it in stages</span>
                      <span className="block text-xs text-muted-foreground">
                        Pay once, then release each part as it&apos;s done. After the first release the rest can&apos;t be refunded.
                      </span>
                    </span>
                    <Switch checked={inStages} onCheckedChange={setInStages} />
                  </label>
                  {inStages && <StagesEditor total={app.price_bid} value={stages} onChange={setStages} />}
                </div>
                <AlertDialogFooter>
                  <AlertDialogCancel>Not yet</AlertDialogCancel>
                  <AlertDialogAction
                    onClick={() => onHire(app, inStages ? stagesForApi(stages) : null)}
                    disabled={!!stageProblem}
                    className="gap-1.5"
                  >
                    <Lock className="w-3.5 h-3.5" />
                    Continue to payment
                  </AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          )}
          {(app.status === "accepted" || app.status === "accepted_pending_payment") && contractId && (
            <Button asChild size="sm" variant={app.status === "accepted" ? "default" : "outline"} className="gap-1.5">
              <Link href={`/contracts/${contractId}`}>
                <FileText className="w-3.5 h-3.5" />
                Open contract
              </Link>
            </Button>
          )}
        </div>
      </div>
    </div>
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

  const { data: applications, isLoading } = useQuery({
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

  return (
    <>
      <Sheet open={open} onOpenChange={handleOpenChange}>
        <SheetContent>
          <SheetHeader>
            <SheetTitle className="truncate">{viewing ? viewing.applicant?.name || "Applicant" : job.title}</SheetTitle>
            <SheetDescription className="sr-only">{viewing ? "Applicant profile" : "Job details and applicants"}</SheetDescription>
          </SheetHeader>
          <div ref={scrollRef} className="overflow-y-auto flex-1 p-4 sm:p-5 space-y-5">
            {viewing ? (
              <ApplicantProfile musicianId={viewing.musician_id} application={viewing} onBack={backToList} />
            ) : (
            <>
            <div className="rounded-xl border border-border p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <StatusBadge status={job.status} label={JOB_STATUS_LABELS[job.status]} className="normal-case" />
                <span className="text-sm text-muted-foreground">
                  Budget <span className="font-semibold text-foreground tabular-nums">{formatMoney(job.budget)}</span>
                </span>
              </div>
              <MoneyTimeline {...timeline} />
              <p className="text-sm text-muted-foreground flex items-center gap-1">
                <MapPin className="w-3.5 h-3.5" />
                {job.location}
              </p>
              <p className="text-sm text-foreground line-clamp-3">{job.description}</p>
              <div className="flex gap-2 pt-1 flex-wrap">
                {editable && (
                  <Button size="sm" variant="outline" className="gap-1.5" onClick={() => setEditOpen(true)}>
                    <Pencil className="w-3.5 h-3.5" />
                    Edit gig
                  </Button>
                )}
                {job.status === "open" && (
                  <AlertDialog>
                    <AlertDialogTrigger asChild>
                      <Button size="sm" variant="outline" className="gap-1.5 text-destructive hover:text-destructive">
                        <XCircle className="w-3.5 h-3.5" />
                        Close job
                      </Button>
                    </AlertDialogTrigger>
                    <AlertDialogContent>
                      <AlertDialogHeader>
                        <AlertDialogTitle>Close this gig?</AlertDialogTitle>
                        <AlertDialogDescription>
                          It&apos;ll stop accepting applications immediately. Anyone with a pending or shortlisted application will
                          be notified.
                        </AlertDialogDescription>
                      </AlertDialogHeader>
                      <AlertDialogFooter>
                        <AlertDialogCancel>Cancel</AlertDialogCancel>
                        <AlertDialogAction onClick={closeJob} disabled={isClosing} className="gap-1.5">
                          {isClosing && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                          Close job
                        </AlertDialogAction>
                      </AlertDialogFooter>
                    </AlertDialogContent>
                  </AlertDialog>
                )}
                {deletable && (
                  <AlertDialog>
                    <AlertDialogTrigger asChild>
                      <Button size="sm" variant="outline" className="gap-1.5 text-destructive hover:text-destructive">
                        <Trash2 className="w-3.5 h-3.5" />
                        Delete
                      </Button>
                    </AlertDialogTrigger>
                    <AlertDialogContent>
                      <AlertDialogHeader>
                        <AlertDialogTitle>Delete this gig?</AlertDialogTitle>
                        <AlertDialogDescription>
                          Nobody has applied yet, so this removes it for good. It can&apos;t be undone.
                        </AlertDialogDescription>
                      </AlertDialogHeader>
                      <AlertDialogFooter>
                        <AlertDialogCancel>Cancel</AlertDialogCancel>
                        <AlertDialogAction onClick={deleteJob} disabled={isDeleting} className="gap-1.5">
                          {isDeleting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                          Delete
                        </AlertDialogAction>
                      </AlertDialogFooter>
                    </AlertDialogContent>
                  </AlertDialog>
                )}
              </div>
            </div>

            {job.status === "pending_hire_funding" && (
              <div className="rounded-xl border border-primary/40 bg-primary/5 p-4 space-y-3">
                <div>
                  <p className="font-semibold text-foreground">
                    You picked {picked?.applicant?.name || "a musician"}. Pay to confirm the hire.
                  </p>
                  <p className="text-sm text-muted-foreground mt-0.5">
                    {picked ? `Their bid is ${formatMoney(picked.price_bid)}. ` : ""}The money stays in escrow until you release
                    it. Other applicants are told the gig is filled only once you&apos;ve paid.
                  </p>
                </div>
                <div className="flex gap-2 flex-wrap">
                  <Button size="sm" onClick={payPicked} disabled={!!hireBusy} className="gap-1.5">
                    {hireBusy === "pay" ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Lock className="w-3.5 h-3.5" />}
                    Pay now
                  </Button>
                  <AlertDialog>
                    <AlertDialogTrigger asChild>
                      <Button size="sm" variant="outline" disabled={!!hireBusy} className="gap-1.5">
                        {hireBusy === "cancel" ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <XCircle className="w-3.5 h-3.5" />}
                        Cancel hire
                      </Button>
                    </AlertDialogTrigger>
                    <AlertDialogContent>
                      <AlertDialogHeader>
                        <AlertDialogTitle>Cancel this hire?</AlertDialogTitle>
                        <AlertDialogDescription>
                          Nothing has been paid, so the gig goes back on the board and you can pick someone else. If a payment
                          you started goes through afterwards, it&apos;s refunded automatically.
                        </AlertDialogDescription>
                      </AlertDialogHeader>
                      <AlertDialogFooter>
                        <AlertDialogCancel>Keep the hire</AlertDialogCancel>
                        <AlertDialogAction onClick={cancelHire}>Cancel hire</AlertDialogAction>
                      </AlertDialogFooter>
                    </AlertDialogContent>
                  </AlertDialog>
                </div>
              </div>
            )}

            <div>
              <div className="flex items-center justify-between mb-3">
                <h3 className="font-semibold text-foreground">
                  Applicants {applications?.length > 0 && `(${applications.length})`}
                </h3>
                {shortlistedCount > 0 && (
                  <div className="flex items-center gap-1 rounded-full bg-muted p-0.5 text-xs">
                    <button
                      type="button"
                      onClick={() => setTab("all")}
                      className={`px-2.5 py-1 rounded-full font-medium transition-colors ${tab === "all" ? "bg-card text-foreground shadow-sm" : "text-muted-foreground"}`}
                    >
                      All
                    </button>
                    <button
                      type="button"
                      onClick={() => setTab("shortlisted")}
                      className={`px-2.5 py-1 rounded-full font-medium transition-colors ${tab === "shortlisted" ? "bg-card text-foreground shadow-sm" : "text-muted-foreground"}`}
                    >
                      Shortlisted ({shortlistedCount})
                    </button>
                  </div>
                )}
              </div>
              {isLoading ? (
                <div className="flex justify-center py-8">
                  <LogoLoader size="sm" />
                </div>
              ) : visibleApplications?.length ? (
                <div className="space-y-3">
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
              ) : tab === "shortlisted" ? (
                <p className="text-sm text-muted-foreground">No shortlisted applicants yet.</p>
              ) : (
                <p className="text-sm text-muted-foreground">No applications yet.</p>
              )}
            </div>
            </>
            )}
          </div>
        </SheetContent>
      </Sheet>

      <EditJobModal job={job} open={editOpen} onOpenChange={setEditOpen} />
    </>
  );
}
