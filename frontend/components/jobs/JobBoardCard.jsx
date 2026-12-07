"use client";

import Link from "next/link";
import IconBadge from "@/components/ui/icon-badge";
import StatusBadge from "@/components/ui/status-badge";
import SaveJobButton from "@/components/jobs/SaveJobButton";
import MoneyTimeline from "@/components/payments/MoneyTimeline";
import { Button } from "@/components/ui/button";
import { formatMoney, postedAgo, JOB_EXPERIENCE_LABELS } from "@/lib/utils";
import { instrumentIcon } from "@/lib/instrument-icons";
import { MapPin, Clock, Star, Users } from "lucide-react";

// Shared job card across every tab of the talent job board. Saved jobs aren't
// filtered by status server-side, so a job that's since been filled shows
// "Closed" here instead of looking identical to an open one.
//
// The whole card (including "Apply now") opens the detail panel via the
// parent's onOpen, which sets a shareable ?job= URL param; applying happens
// from inside that panel. It's still a real <Link>, so ctrl/cmd/middle-click
// opens the full job page in a new tab.
//
// The timeline is how the talent gets paid: they apply, the client pays into
// escrow when they hire, and it's released to the talent's bank.
const PAY_STEPS = ["You apply", "Client pays", "Paid to you"];

export default function JobBoardCard({ job, saved, alreadyApplied, onOpen, showSaveButton = true }) {
  const isClosed = job.status !== "open";

  function handleClick(e) {
    if (!onOpen) return;
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button === 1) return;
    e.preventDefault();
    onOpen(job.id);
  }

  const chips = [job.instrument, job.genre, JOB_EXPERIENCE_LABELS[job.experience_level]].filter(Boolean);

  return (
    <Link href={`/jobs/${job.id}`} onClick={handleClick} className="group block h-full rounded-2xl focus-visible:outline-2 focus-visible:outline-primary">
      <article
        className={`h-full flex flex-col gap-4 rounded-2xl border border-border bg-card p-5 transition-all duration-200 hover:shadow-lg hover:shadow-black/5 hover:border-primary/30 ${
          isClosed ? "opacity-75" : ""
        }`}
      >
        <header className="flex items-start gap-3">
          <IconBadge icon={instrumentIcon(job.instrument)} color={isClosed ? "bg-muted-foreground" : "bg-primary"} />
          <div className="min-w-0 flex-1">
            <h3 className="font-semibold text-foreground leading-snug line-clamp-2 group-hover:text-primary transition-colors" title={job.title}>
              {job.title}
            </h3>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 mt-1 text-xs text-muted-foreground">
              {job.client_review_count > 0 && (
                <span className="flex items-center gap-1 text-foreground font-medium">
                  <Star className="w-3 h-3 text-status-warning fill-status-warning" />
                  {job.client_rating.toFixed(1)}
                  <span className="font-normal text-muted-foreground">client</span>
                </span>
              )}
              {postedAgo(job.created_at) && (
                <span className="flex items-center gap-1">
                  <Clock className="w-3 h-3" />
                  {postedAgo(job.created_at)}
                </span>
              )}
              <span className="flex items-center gap-1">
                <Users className="w-3 h-3" />
                {job.application_count === 1 ? "1 applicant" : `${job.application_count || 0} applicants`}
              </span>
            </div>
          </div>
          <div className="flex items-start gap-1 shrink-0">
            <div className="text-right">
              <p className="text-xl font-bold text-foreground tabular-nums leading-tight">{formatMoney(job.budget)}</p>
              <p className="text-[11px] text-muted-foreground">budget</p>
            </div>
            {showSaveButton && <SaveJobButton jobId={job.id} saved={saved} />}
          </div>
        </header>

        <p className="text-sm text-muted-foreground line-clamp-2">{job.description}</p>

        {(chips.length > 0 || job.location) && (
          <div className="flex flex-wrap items-center gap-1.5">
            {job.location && (
              <span className="flex items-center gap-1 px-2 py-0.5 rounded-full bg-muted text-xs text-muted-foreground">
                <MapPin className="w-3 h-3" />
                {job.location}
              </span>
            )}
            {chips.map((c) => (
              <span key={c} className="px-2 py-0.5 rounded-full bg-accent text-accent-foreground text-xs font-medium">
                {c}
              </span>
            ))}
          </div>
        )}

        <div className="mt-auto space-y-4">
          {isClosed ? (
            <div className="flex items-center justify-between gap-3 pt-3 border-t border-border/70">
              <StatusBadge status="closed" label="Closed" />
              <span className="text-sm text-muted-foreground">No longer taking applications</span>
            </div>
          ) : (
            <>
              <div className="rounded-xl bg-muted/50 px-3 pt-3 pb-2">
                <MoneyTimeline steps={PAY_STEPS} done={alreadyApplied ? 1 : 0} />
              </div>
              <div className="flex items-center justify-between gap-3">
                <span className="text-xs text-muted-foreground">
                  {alreadyApplied ? "You've applied. You'll be told if you're picked." : "The client's payment is held in escrow before you start."}
                </span>
                {alreadyApplied ? (
                  <Button disabled variant="outline" size="sm">
                    Applied
                  </Button>
                ) : (
                  <Button size="sm" onClick={handleClick}>
                    Apply now
                  </Button>
                )}
              </div>
            </>
          )}
        </div>
      </article>
    </Link>
  );
}
