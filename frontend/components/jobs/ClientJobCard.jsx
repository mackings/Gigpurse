"use client";

import { useState } from "react";
import Link from "next/link";
import { useQueryClient, useMutation } from "@tanstack/react-query";
import { apiPost } from "@/lib/api";
import { Button } from "@/components/ui/button";
import StatusBadge from "@/components/ui/status-badge";
import ApplicantsPanel from "@/components/jobs/ApplicantsPanel";
import JobIcon from "@/components/jobs/JobIcon";
import StepTrack from "@/components/payments/StepTrack";
import { jobTimeline } from "@/components/payments/MoneyTimeline";
import { formatMoney, plural, postedAgo, JOB_STATUS_LABELS } from "@/lib/utils";
import { instrumentIcon } from "@/lib/instrument-icons";
import { payWithPopup } from "@/lib/payment-popup";
import { hirePaymentURL, hireErrorMessage } from "@/lib/hire-payment";
import { ChevronRight, Clock, FileText, Loader2, Lock, MapPin, Rocket, Users } from "lucide-react";
import { toast } from "sonner";
import lists from "@/app/profile/tabs.module.css";
import jobs from "@/app/jobs/jobs.module.css";
import styles from "@/app/dashboard/client/dashboard.module.css";

// What's next on this gig, in a sentence.
function nextStep(job) {
  const n = job.application_count || 0;
  switch (job.status) {
    case "pending_funding":
      return "Draft. Musicians can't see it yet.";
    case "open":
      return n ? `${n} ${n === 1 ? "musician has" : "musicians have"} applied. Pick one to hire and pay.` : "Live. Waiting for applicants.";
    case "pending_hire_funding":
      return "Pay to confirm your hire. The money stays in escrow until you release it.";
    case "active":
      return "Paid and held in escrow. Release it when the work is done.";
    case "completed":
      return "Done. The talent has been paid.";
    case "disputed":
      return "On hold while a moderator settles a dispute.";
    default:
      return "Closed without hiring anyone.";
  }
}

export default function ClientJobCard({ job }) {
  const [panelOpen, setPanelOpen] = useState(false);
  const [paying, setPaying] = useState(false);
  const queryClient = useQueryClient();
  const isDraft = job.status === "pending_funding";
  const refresh = () => queryClient.invalidateQueries({ queryKey: ["client-jobs"] });

  const goLiveMutation = useMutation({
    mutationFn: () => apiPost("/jobs/publish", { job_id: job.id }),
    onSuccess: () => {
      toast.success("Your gig is now live and open to applicants.");
      refresh();
    },
    onError: (err) => toast.error(err.message),
  });

  async function pay() {
    setPaying(true);
    try {
      await payWithPopup(() => hirePaymentURL(job.contract_id), { onClose: refresh });
    } catch (err) {
      toast.error(hireErrorMessage(err, "pay"));
    } finally {
      setPaying(false);
    }
  }

  const posted = postedAgo(job.created_at);
  const openPanel = () => setPanelOpen(true);

  let action;
  if (isDraft) {
    action = (
      <Button variant="outline" className={styles.solid} onClick={() => goLiveMutation.mutate()} disabled={goLiveMutation.isPending}>
        {goLiveMutation.isPending ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Rocket aria-hidden="true" />}
        Go live
      </Button>
    );
  } else if (job.status === "pending_hire_funding" && job.contract_id) {
    action = (
      <Button variant="outline" className={styles.solid} onClick={pay} disabled={paying}>
        {paying ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Lock aria-hidden="true" />}
        Pay now
      </Button>
    );
  } else if (["active", "completed", "disputed"].includes(job.status) && job.contract_id) {
    action = (
      <Button asChild variant="outline">
        <Link href={`/contracts/${job.contract_id}`}>
          <FileText aria-hidden="true" />
          Open contract
        </Link>
      </Button>
    );
  }

  // The title is a button stretched over the card: the whole card opens the
  // gig's panel, and the action button above it still works on its own.
  return (
    <>
      <article
        className={`${lists.card} ${jobs.card}`}
        data-closed={job.status === "closed" || undefined}
        data-attention={job.status === "pending_hire_funding" || undefined}
      >
        <header className={jobs.cardTop}>
          <JobIcon icon={instrumentIcon(job.instrument)} />
          <div>
            <h3>
              <button type="button" className={`${lists.cover} ${styles.opener}`} onClick={openPanel} aria-haspopup="dialog">
                {job.title}
              </button>
            </h3>
            <p className={jobs.budget}>
              {formatMoney(job.budget)} <small>budget</small>
            </p>
          </div>
        </header>

        <div className={lists.meta}>
          <span className={lists.tags}>
            <StatusBadge status={job.status} label={JOB_STATUS_LABELS[job.status]} className="rounded-none normal-case" />
          </span>
          {job.location && (
            <span>
              <MapPin aria-hidden="true" />
              {job.location}
            </span>
          )}
          {job.status === "open" && (
            <span>
              <Users aria-hidden="true" />
              {plural(job.application_count || 0, "applicant")}
            </span>
          )}
          {posted && (
            <span>
              <Clock aria-hidden="true" />
              {posted}
            </span>
          )}
        </div>

        <StepTrack {...jobTimeline(job.status)} label="Where this gig is" />

        <footer className={lists.foot}>
          <p className={jobs.note}>{nextStep(job)}</p>
          {action ? (
            <div className={lists.above}>{action}</div>
          ) : (
            <span className={lists.more}>
              {job.status === "open" && job.application_count > 0 ? "Review applicants" : "Details"}
              <ChevronRight aria-hidden="true" />
            </span>
          )}
        </footer>
      </article>

      <ApplicantsPanel job={job} open={panelOpen} onOpenChange={setPanelOpen} />
    </>
  );
}
