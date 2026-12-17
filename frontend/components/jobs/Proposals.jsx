"use client";

import { useState } from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { apiGet } from "@/lib/api";
import { useCurrentUser } from "@/hooks/use-current-user";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Button } from "@/components/ui/button";
import { ApplicationActions, canChangeApplication } from "@/components/jobs/MyApplicationCard";
import JobLoadError from "@/components/jobs/JobLoadError";
import { instrumentIcon } from "@/lib/instrument-icons";
import { formatMoney } from "@/lib/utils";
import { posterFont } from "@/lib/poster-font";
import { Check, FileText, MapPin, Pause, X } from "lucide-react";
import { LogoLoader } from "@/components/ui/logo-loader";
import account from "@/components/account/account.module.css";
import styles from "@/app/profile/tabs.module.css";
import board from "@/app/jobs/jobs.module.css";

const tabs = [
  { value: "pending", label: "Pending" },
  { value: "active", label: "Active" },
  { value: "completed", label: "Completed" },
];

const STEPS = ["Applied", "Picked", "In escrow", "Paid to you"];

// Where a gig stands from the talent's side, and what happens next.
function progress(job, userId) {
  const mine = job.musician_id === userId;
  switch (job.status) {
    case "open":
      return { done: 1, note: "Waiting for the client to pick someone." };
    case "pending_hire_funding":
      return mine
        ? { done: 2, note: "You've been picked. Don't start yet: we'll tell you when the client's payment is in escrow." }
        : { done: 1, mode: "lost", note: "The client picked someone else and is paying them. You're still in the running if that falls through." };
    case "active":
      return { done: 3, note: "The client's payment is in escrow. Do the work, then ask them to release it from the contract." };
    case "completed":
      return { done: 4, note: "Done and paid." };
    case "disputed":
      return { done: 3, mode: "held", note: "On hold while a moderator settles a dispute." };
    default:
      return { done: 0, mode: "stopped", note: "This gig is closed." };
  }
}

function Track({ done, mode }) {
  return (
    <ol className={styles.track} aria-label="Payment progress">
      {STEPS.map((label, i) => {
        const isDone = mode !== "stopped" && i < done;
        const isCurrent = mode !== "stopped" && i === done;
        const isLost = isCurrent && mode === "lost";
        return (
          <li key={label} data-state={isDone ? "done" : isLost ? "lost" : undefined} aria-current={isCurrent ? "step" : undefined}>
            {isDone && <Check role="img" aria-label="Done" />}
            {isCurrent && mode === "held" && <Pause role="img" aria-label="On hold" />}
            {isLost && <X role="img" aria-label="Someone else was" />}
            {label}
          </li>
        );
      })}
    </ol>
  );
}

// The gigs a talent has applied to: a tab of Find Gigs.
export default function Proposals() {
  const [status, setStatus] = useState("pending");
  const { user } = useCurrentUser();

  const { data: jobs, isLoading, isError, isFetching, refetch } = useQuery({
    queryKey: ["jobs", "mine", status],
    queryFn: () => apiGet(`/jobs/mine?status=${status}`),
  });
  // Pending gigs: the talent's own application on each, so it can be edited
  // or withdrawn from here.
  const { data: applications } = useQuery({
    queryKey: ["applications", "mine"],
    queryFn: () => apiGet("/jobs/applications"),
    enabled: status === "pending",
  });
  const applicationFor = (jobId) => (applications || []).find((a) => a.job_id === jobId && a.status !== "withdrawn");

  return (
    <>
      <div className={board.proposalsHead}>
        <p>Every gig you&apos;ve applied for, and where the money is.</p>
        <Tabs value={status} onValueChange={setStatus} className={styles.filters}>
          <TabsList aria-label="Show proposals that are">
            {tabs.map((t) => (
              <TabsTrigger key={t.value} value={t.value}>
                {t.label}
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
      </div>

      {isLoading ? (
        <div className={styles.loading}>
          <LogoLoader />
        </div>
      ) : isError && !jobs ? (
        <JobLoadError title="Your proposals didn't load" onRetry={refetch} retrying={isFetching}>
          Check your connection, then try again.
        </JobLoadError>
      ) : jobs?.length ? (
        <div key={status} className={board.grid}>
          {jobs.map((job) => {
            const p = progress(job, user?.id);
            const mine = job.musician_id === user?.id && job.contract_id;
            const application = status === "pending" ? applicationFor(job.id) : null;
            const InstrumentIcon = instrumentIcon(job.instrument);
            return (
              <article key={job.id} className={styles.card}>
                <header className={styles.top}>
                  <h3>
                    <Link href={`/jobs/${job.id}`}>{job.title}</Link>
                  </h3>
                  <p className={styles.price}>
                    {formatMoney(job.budget)}
                    <small>budget</small>
                  </p>
                </header>
                {(job.location || job.instrument || job.genre) && (
                  <div className={styles.meta}>
                    {job.location && (
                      <span>
                        <MapPin aria-hidden="true" />
                        {job.location}
                      </span>
                    )}
                    {job.instrument && (
                      <span>
                        <InstrumentIcon aria-hidden="true" />
                        {job.instrument}
                      </span>
                    )}
                    {job.genre && <span>{job.genre}</span>}
                  </div>
                )}

                <Track done={p.done} mode={p.mode} />

                <footer className={styles.foot}>
                  <p className={styles.note}>{p.note}</p>
                  {application && canChangeApplication({ ...application, job: { status: job.status } }) && (
                    <ApplicationActions
                      application={{ ...application, job: { status: job.status, title: job.title } }}
                      dialogClassName={`${account.dialog} ${posterFont.className}`}
                    />
                  )}
                  {mine && (
                    <Button asChild variant="outline">
                      <Link href={`/contracts/${job.contract_id}`}>
                        <FileText aria-hidden="true" />
                        Open contract
                      </Link>
                    </Button>
                  )}
                </footer>
              </article>
            );
          })}
        </div>
      ) : (
        <p className={styles.empty}>No {status} proposals yet.</p>
      )}
    </>
  );
}
