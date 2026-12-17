"use client";

import Link from "next/link";
import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { apiPost } from "@/lib/api";
import { Button } from "@/components/ui/button";
import JobIcon from "@/components/jobs/JobIcon";
import SaveJobButton from "@/components/jobs/SaveJobButton";
import JobApplyModal from "@/components/jobs/JobApplyModal";
import { instrumentIcon } from "@/lib/instrument-icons";
import { formatMoney, plural, postedAgo, JOB_DURATION_LABELS, JOB_EXPERIENCE_LABELS, JOB_PROJECT_TYPE_LABELS } from "@/lib/utils";
import {
  MapPin,
  Banknote,
  Clock,
  BarChart3,
  Layers,
  ShieldCheck,
  Star,
  CalendarDays,
  Briefcase,
  TrendingUp,
  Link2,
  ExternalLink,
  Check,
  Loader2,
} from "lucide-react";
import { toast } from "sonner";
import MyApplicationCard from "@/components/jobs/MyApplicationCard";
import { posterFont } from "@/lib/poster-font";
import account from "@/components/account/account.module.css";
import styles from "@/app/jobs/jobs.module.css";

// Popups opened from here render outside the page, so they bring its look along.
const dialogClassName = `${account.dialog} ${posterFont.className}`;

// A vertical label/value list rather than a fixed grid of tiles — any subset
// of rows can be present (budget always is, duration/experience/project type
// are all optional) without ever leaving a lopsided half-empty grid row.
function SpecList({ items }) {
  const rows = items.filter((row) => row.value);
  if (!rows.length) return null;
  return (
    <dl className={styles.specs}>
      {rows.map((row) => (
        <div key={row.label}>
          <dt>
            <row.icon aria-hidden="true" />
            {row.label}
          </dt>
          <dd>{row.value}</dd>
        </div>
      ))}
    </dl>
  );
}

function CopyLinkButton({ jobId }) {
  const [copied, setCopied] = useState(false);
  return (
    <Button
      type="button"
      variant="outline"
      className={styles.button}
      onClick={() => {
        const url = `${window.location.origin}/jobs/${jobId}`;
        navigator.clipboard.writeText(url).then(() => {
          setCopied(true);
          setTimeout(() => setCopied(false), 1500);
        });
      }}
    >
      {copied ? <Check aria-hidden="true" /> : <Link2 aria-hidden="true" />}
      {copied ? "Link copied" : "Copy job link"}
    </Button>
  );
}

function ClientCard({ client }) {
  return (
    <section className={styles.client}>
      <h3>About the client</h3>
      <p className={styles.clientName}>{client.company_name || client.name}</p>
      <ul className={styles.facts}>
        <li className={styles.rating}>
          <Star aria-hidden="true" />
          <strong>{client.review_count > 0 ? client.rating.toFixed(1) : "New"}</strong>
          <span>· {plural(client.review_count || 0, "review")}</span>
        </li>
        {client.location && (
          <li>
            <MapPin aria-hidden="true" />
            {client.location}
          </li>
        )}
        {client.member_since && (
          <li>
            <CalendarDays aria-hidden="true" />
            Member since {new Date(client.member_since).toLocaleDateString(undefined, { year: "numeric", month: "long" })}
          </li>
        )}
      </ul>

      <SpecList
        items={[
          { icon: Briefcase, label: "Jobs posted", value: client.jobs_posted },
          { icon: Layers, label: "Open jobs", value: client.open_jobs },
          { icon: TrendingUp, label: "Hire rate", value: client.jobs_posted > 0 ? `${client.hire_rate.toFixed(0)}%` : null },
          { icon: Banknote, label: "Total spent", value: client.total_spent > 0 ? formatMoney(client.total_spent) : null },
        ]}
      />

      {client.recent_hires?.length > 0 && (
        <>
          <h4>Recently hired talent</h4>
          <ul className={styles.hires}>
            {client.recent_hires.map((h, i) => (
              <li key={i}>
                <div>
                  <p>{h.musician_name}</p>
                  <p>{h.job_title}</p>
                </div>
                <span>{h.status}</span>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

// Renders in two contexts: a narrow slide-out Sheet from the job board
// (layout="stacked", the default) and the full standalone /jobs/[id] page
// (layout="split", a wider two-column treatment with a sticky sidebar, where
// `back` is the page's way back).
export default function JobDetailContent({
  job,
  currentUser,
  isAuthenticated,
  alreadyApplied,
  myApplication,
  saved,
  onApplied,
  showOpenInNewWindow = false,
  layout = "stacked",
  back,
}) {
  const queryClient = useQueryClient();
  const isMusician = currentUser?.role === "musician";
  const isOwner = currentUser?.id === job.client_id;
  const isClosed = job.status !== "open";
  const skills = job.skills?.length ? job.skills : [job.instrument, job.genre].filter(Boolean);
  const isSplit = layout === "split";

  const goLiveMutation = useMutation({
    mutationFn: () => apiPost("/jobs/publish", { job_id: job.id }),
    onSuccess: () => {
      toast.success("Your gig is now live and open to applicants.");
      queryClient.invalidateQueries({ queryKey: ["job", job.id] });
      queryClient.invalidateQueries({ queryKey: ["client-jobs"] });
    },
    onError: (err) => toast.error(err.message),
  });

  const Title = isSplit ? "h1" : "h2";
  const posted = postedAgo(job.created_at);

  const header = (
    <header className={isSplit ? `${account.hero} ${styles.jobHero}` : styles.panelHead}>
      {isSplit && (
        <div className={account.art} aria-hidden="true">
          <span className={account.mark} />
          <span className={`${account.performers} ${styles.crowd}`} />
        </div>
      )}
      {back}
      <div className={styles.titleRow}>
        <JobIcon icon={instrumentIcon(job.instrument)} />
        <Title>{job.title}</Title>
        {isMusician && !isClosed && <SaveJobButton jobId={job.id} saved={saved} className={styles.save} />}
      </div>
      <div className={styles.headMeta}>
        {posted && (
          <span>
            <Clock aria-hidden="true" />
            {posted}
          </span>
        )}
        {job.location && (
          <span>
            <MapPin aria-hidden="true" />
            {job.location}
          </span>
        )}
        {showOpenInNewWindow && (
          <Link href={`/jobs/${job.id}`} target="_blank">
            Open in a new window
            <ExternalLink aria-hidden="true" />
          </Link>
        )}
      </div>
      {job.status === "open" && (
        <p className={styles.escrow}>
          <ShieldCheck aria-hidden="true" />
          Escrow-protected: the client pays into escrow when they hire, before work starts
        </p>
      )}
    </header>
  );

  const applyCta = isOwner ? (
    job.status === "pending_funding" ? (
      <Button className={styles.apply} onClick={() => goLiveMutation.mutate()} disabled={goLiveMutation.isPending}>
        {goLiveMutation.isPending ? <Loader2 className="animate-spin" aria-label="Going live" /> : "Go live"}
      </Button>
    ) : (
      <p>This is your gig posting.</p>
    )
  ) : isMusician ? (
    isClosed ? (
      <Button disabled className={styles.apply}>
        No longer available
      </Button>
    ) : myApplication && (myApplication.status === "pending" || myApplication.status === "shortlisted") ? (
      <MyApplicationCard
        application={{ ...myApplication, job: { status: job.status, title: job.title } }}
        onChanged={onApplied}
        className={styles.application}
        dialogClassName={dialogClassName}
      />
    ) : alreadyApplied ? (
      <Button disabled className={styles.apply}>
        Applied
      </Button>
    ) : (
      <JobApplyModal job={job} trigger={<Button className={styles.apply}>Apply now</Button>} onApplied={onApplied} dialogClassName={dialogClassName} />
    )
  ) : !isAuthenticated ? (
    // Back to this gig once they've logged in.
    <Button asChild className={styles.apply}>
      <Link href={`/login?next=${encodeURIComponent(isSplit ? `/jobs/${job.id}` : `/jobs?job=${job.id}`)}`}>Log in to apply</Link>
    </Button>
  ) : null;

  const specs = (
    <SpecList
      items={[
        { icon: Banknote, label: "Budget (fixed price)", value: formatMoney(job.budget) },
        { icon: Clock, label: "Duration", value: JOB_DURATION_LABELS[job.duration] },
        { icon: BarChart3, label: "Experience level", value: JOB_EXPERIENCE_LABELS[job.experience_level] },
        { icon: Layers, label: "Project type", value: JOB_PROJECT_TYPE_LABELS[job.project_type] },
      ]}
    />
  );

  const body = (
    <div className={styles.sections}>
      <section>
        <h3>Summary</h3>
        <p className={styles.summary}>{job.description}</p>
      </section>

      {skills.length > 0 && (
        <section>
          <h3>Skills and experience</h3>
          <ul className={styles.chips}>
            {skills.map((s) => (
              <li key={s}>{s}</li>
            ))}
          </ul>
        </section>
      )}

      <section>
        <h3>Activity on this gig</h3>
        <p>{plural(job.application_count || 0, "proposal")} submitted</p>
      </section>
    </div>
  );

  // Apply comes right under the specs in both layouts, and ahead of the long
  // description on phones, so it's never missed at the end of a scroll.
  return (
    <div className={isSplit ? undefined : styles.panel}>
      {header}
      <div className={isSplit ? styles.split : styles.stacked}>
        <div className={styles.offer}>
          {specs}
          {applyCta}
        </div>
        {body}
        <div className={styles.aside}>
          {job.client && <ClientCard client={job.client} />}
          <CopyLinkButton jobId={job.id} />
        </div>
      </div>
    </div>
  );
}
