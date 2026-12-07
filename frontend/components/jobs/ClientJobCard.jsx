"use client";

import { useState } from "react";
import Link from "next/link";
import { useQueryClient, useMutation } from "@tanstack/react-query";
import { apiPost } from "@/lib/api";
import { Button } from "@/components/ui/button";
import StatusBadge from "@/components/ui/status-badge";
import IconBadge from "@/components/ui/icon-badge";
import ApplicantsPanel from "@/components/jobs/ApplicantsPanel";
import MoneyTimeline, { jobTimeline } from "@/components/payments/MoneyTimeline";
import { formatMoney, postedAgo, JOB_STATUS_LABELS } from "@/lib/utils";
import { instrumentIcon } from "@/lib/instrument-icons";
import { payWithPopup } from "@/lib/payment-popup";
import { hirePaymentURL, hireErrorMessage } from "@/lib/hire-payment";
import { ChevronRight, FileText, Loader2, Lock, MapPin, Rocket, Users } from "lucide-react";
import { toast } from "sonner";

const STATUS_COLOR = {
  pending_funding: "bg-status-warning",
  open: "bg-status-info",
  pending_hire_funding: "bg-primary",
  active: "bg-primary",
  completed: "bg-status-success",
  disputed: "bg-status-critical",
  closed: "bg-muted-foreground",
};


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

  const stop = (fn) => (e) => {
    e.stopPropagation();
    fn?.();
  };

  let action;
  if (isDraft) {
    action = (
      <Button size="sm" className="gap-1.5" onClick={stop(() => goLiveMutation.mutate())} disabled={goLiveMutation.isPending}>
        {goLiveMutation.isPending ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Rocket className="w-3.5 h-3.5" />}
        Go live
      </Button>
    );
  } else if (job.status === "pending_hire_funding" && job.contract_id) {
    action = (
      <Button size="sm" className="gap-1.5" onClick={stop(pay)} disabled={paying}>
        {paying ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Lock className="w-3.5 h-3.5" />}
        Pay now
      </Button>
    );
  } else if (["active", "completed", "disputed"].includes(job.status) && job.contract_id) {
    action = (
      <Button asChild size="sm" variant="outline" className="gap-1.5" onClick={stop()}>
        <Link href={`/contracts/${job.contract_id}`}>
          <FileText className="w-3.5 h-3.5" />
          Open contract
        </Link>
      </Button>
    );
  } else {
    action = (
      <span className="flex items-center gap-1 text-sm font-medium text-muted-foreground group-hover:text-foreground transition-colors">
        {job.status === "open" && job.application_count > 0 ? "Review applicants" : "Details"}
        <ChevronRight className="w-4 h-4" />
      </span>
    );
  }

  return (
    <>
      <article
        role="button"
        tabIndex={0}
        onClick={() => setPanelOpen(true)}
        onKeyDown={(e) => e.target === e.currentTarget && (e.key === "Enter" || e.key === " ") && setPanelOpen(true)}
        className={`group bg-card rounded-2xl border p-5 space-y-4 cursor-pointer transition-all duration-200 hover:shadow-lg hover:shadow-black/5 hover:-translate-y-0.5 motion-reduce:hover:translate-y-0 focus-visible:outline-2 focus-visible:outline-primary ${
          job.status === "pending_hire_funding" ? "border-primary/40" : "border-border hover:border-primary/30"
        }`}
      >
        <header className="flex items-start justify-between gap-4">
          <div className="flex items-start gap-3 min-w-0">
            <IconBadge icon={instrumentIcon(job.instrument)} color={STATUS_COLOR[job.status] || "bg-muted-foreground"} />
            <div className="min-w-0">
              <h3 className="font-semibold text-foreground truncate" title={job.title}>
                {job.title}
              </h3>
              <div className="flex items-center gap-x-3 gap-y-1 flex-wrap mt-1 text-xs text-muted-foreground">
                <StatusBadge status={job.status} label={JOB_STATUS_LABELS[job.status]} className="normal-case" />
                {job.location && (
                  <span className="flex items-center gap-1">
                    <MapPin className="w-3 h-3 shrink-0" />
                    {job.location}
                  </span>
                )}
                {job.status === "open" && (
                  <span className="flex items-center gap-1">
                    <Users className="w-3 h-3 shrink-0" />
                    {job.application_count || 0}
                  </span>
                )}
                {postedAgo(job.created_at) && <span className="hidden sm:inline">{postedAgo(job.created_at)}</span>}
              </div>
            </div>
          </div>
          <div className="text-right shrink-0">
            <p className="text-xl font-bold text-foreground tabular-nums leading-tight">{formatMoney(job.budget)}</p>
            <p className="text-[11px] text-muted-foreground">budget</p>
          </div>
        </header>

        <MoneyTimeline {...jobTimeline(job.status)} />

        <footer className="flex items-center justify-between gap-3 pt-3 border-t border-border/70 flex-wrap">
          <p className="text-sm text-muted-foreground min-w-0">{nextStep(job)}</p>
          <div className="shrink-0">{action}</div>
        </footer>
      </article>

      <ApplicantsPanel job={job} open={panelOpen} onOpenChange={setPanelOpen} />
    </>
  );
}
