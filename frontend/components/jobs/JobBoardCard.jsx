"use client";

import Link from "next/link";
import StatusBadge from "@/components/ui/status-badge";
import JobIcon from "@/components/jobs/JobIcon";
import SaveJobButton from "@/components/jobs/SaveJobButton";
import { Button } from "@/components/ui/button";
import { excerpt, formatMoney, plural, postedAgo, JOB_EXPERIENCE_LABELS } from "@/lib/utils";
import { instrumentIcon } from "@/lib/instrument-icons";
import { Check, Clock, MapPin, Star, Users } from "lucide-react";
import lists from "@/app/profile/tabs.module.css";
import styles from "@/app/jobs/jobs.module.css";

// Shared job card across every tab of the talent job board. Saved jobs aren't
// filtered by status server-side, so a job that's since been filled shows
// "Closed" here instead of looking identical to an open one.
//
// The whole card (including "Apply now") opens the detail panel via the
// parent's onOpen, which sets a shareable ?job= URL param; applying happens
// from inside that panel. The title is still a real <Link> stretched over the
// card, so ctrl/cmd/middle-click opens the full job page in a new tab.
//
// The timeline is how the talent gets paid: they apply, the client pays into
// escrow when they hire, and it's released to the talent's bank.
const PAY_STEPS = ["You apply", "Client pays", "Paid to you"];

// The full description is in the panel the card opens.
const DESCRIPTION_LIMIT = 140;

export default function JobBoardCard({ job, saved, alreadyApplied, onOpen, showSaveButton = true }) {
  const isClosed = job.status !== "open";
  const posted = postedAgo(job.created_at);
  const done = alreadyApplied ? 1 : 0;

  function handleClick(e) {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button === 1) return;
    e.preventDefault();
    onOpen(job.id);
  }

  const chips = [job.instrument, job.genre, JOB_EXPERIENCE_LABELS[job.experience_level]].filter(Boolean);

  return (
    <article className={`${lists.card} ${styles.card}`} data-closed={isClosed || undefined}>
      <header className={styles.cardTop}>
        <JobIcon icon={instrumentIcon(job.instrument)} />
        <div>
          <h2>
            <Link href={`/jobs/${job.id}`} onClick={handleClick} className={lists.cover}>
              {job.title}
            </Link>
          </h2>
          <p className={styles.budget}>
            {formatMoney(job.budget)} <small>budget</small>
          </p>
        </div>
        {showSaveButton && <SaveJobButton jobId={job.id} saved={saved} className={`${styles.save} ${lists.above}`} />}
      </header>

      <div className={lists.meta}>
        {job.client_review_count > 0 && (
          <span className={styles.rating}>
            <Star aria-hidden="true" />
            <strong>{job.client_rating.toFixed(1)}</strong> client
          </span>
        )}
        {job.location && (
          <span>
            <MapPin aria-hidden="true" />
            {job.location}
          </span>
        )}
        {posted && (
          <span>
            <Clock aria-hidden="true" />
            {posted}
          </span>
        )}
        <span>
          <Users aria-hidden="true" />
          {plural(job.application_count || 0, "applicant")}
        </span>
      </div>

      {job.description && <p className={styles.about}>{excerpt(job.description, DESCRIPTION_LIMIT)}</p>}

      {chips.length > 0 && (
        <ul className={styles.chips}>
          {chips.map((c) => (
            <li key={c}>{c}</li>
          ))}
        </ul>
      )}

      {isClosed ? (
        <footer className={`${lists.foot} ${lists.tags}`}>
          <StatusBadge status="closed" label="Closed" className="rounded-none" />
          <p>No longer taking applications</p>
        </footer>
      ) : (
        <footer className={styles.cardFoot}>
          <ol className={lists.track} aria-label="How you get paid">
            {PAY_STEPS.map((label, i) => (
              <li key={label} data-state={i < done ? "done" : undefined} aria-current={i === done ? "step" : undefined}>
                {i < done && <Check role="img" aria-label="Done" />}
                {label}
              </li>
            ))}
          </ol>
          <div className={lists.foot}>
            <p className={styles.note}>
              {alreadyApplied ? "You've applied. You'll be told if you're picked." : "The client's payment is held in escrow before you start."}
            </p>
            {alreadyApplied ? (
              <Button disabled variant="outline">
                Applied
              </Button>
            ) : (
              <Button variant="outline" className={lists.above} onClick={() => onOpen(job.id)} aria-label={`Apply now: ${job.title}`}>
                Apply now
              </Button>
            )}
          </div>
        </footer>
      )}
    </article>
  );
}

export function JobCardSkeleton() {
  return (
    <div className={`${lists.card} ${styles.card} ${styles.skeleton}`} aria-hidden="true">
      <span style={{ width: "70%", height: "1.5rem" }} />
      <span style={{ width: "35%" }} />
      <span style={{ width: "100%" }} />
      <span style={{ width: "85%" }} />
      <span style={{ width: "100%", height: "0.5rem", marginTop: "auto" }} />
      <span style={{ width: "45%" }} />
    </div>
  );
}
