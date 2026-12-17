"use client";

import { useState } from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { apiGet } from "@/lib/api";
import { useCurrentUser } from "@/hooks/use-current-user";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Button } from "@/components/ui/button";
import IconBadge from "@/components/ui/icon-badge";
import MoneyTimeline from "@/components/payments/MoneyTimeline";
import { ApplicationActions, canChangeApplication } from "@/components/jobs/MyApplicationCard";
import { instrumentIcon } from "@/lib/instrument-icons";
import { formatMoney } from "@/lib/utils";
import { FileText, MapPin } from "lucide-react";
import { LogoLoader } from "@/components/ui/logo-loader";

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
        : { done: 1, note: "The client picked someone else and is paying them. You're still in the running if that falls through." };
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

export default function MyJobs() {
  const [status, setStatus] = useState("pending");
  const { user } = useCurrentUser();

  const { data: jobs, isLoading } = useQuery({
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
    <div>
      <Tabs value={status} onValueChange={setStatus} className="mb-6">
        <TabsList>
          {tabs.map((t) => (
            <TabsTrigger key={t.value} value={t.value}>
              {t.label}
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>

      {isLoading ? (
        <div className="flex justify-center py-24">
          <LogoLoader />
        </div>
      ) : jobs?.length ? (
        <div className="space-y-4">
          {jobs.map((job) => {
            const p = progress(job, user?.id);
            const mine = job.musician_id === user?.id && job.contract_id;
            const application = status === "pending" ? applicationFor(job.id) : null;
            return (
              <article key={job.id} className="rounded-2xl border border-border bg-card p-5 space-y-4">
                <header className="flex items-start justify-between gap-4">
                  <div className="flex items-start gap-3 min-w-0">
                    <IconBadge icon={instrumentIcon(job.instrument)} color={p.mode === "stopped" ? "bg-muted-foreground" : "bg-primary"} />
                    <div className="min-w-0">
                      <h3 className="font-semibold text-foreground truncate">
                        <Link href={`/jobs/${job.id}`} className="hover:underline">
                          {job.title}
                        </Link>
                      </h3>
                      <div className="flex flex-wrap gap-x-3 gap-y-0.5 mt-1 text-xs text-muted-foreground">
                        {job.location && (
                          <span className="flex items-center gap-1">
                            <MapPin className="w-3 h-3" />
                            {job.location}
                          </span>
                        )}
                        {job.instrument && <span>{job.instrument}</span>}
                        {job.genre && <span>{job.genre}</span>}
                      </div>
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <p className="text-xl font-bold text-foreground tabular-nums leading-tight">{formatMoney(job.budget)}</p>
                    <p className="text-[11px] text-muted-foreground">budget</p>
                  </div>
                </header>

                <MoneyTimeline steps={STEPS} done={p.done} mode={p.mode} />

                <footer className="flex items-center justify-between gap-3 pt-3 border-t border-border/70 flex-wrap">
                  <p className="text-sm text-muted-foreground min-w-0">{p.note}</p>
                  {application && canChangeApplication({ ...application, job: { status: job.status } }) && (
                    <ApplicationActions application={{ ...application, job: { status: job.status, title: job.title } }} />
                  )}
                  {mine && (
                    <Button asChild size="sm" variant="outline" className="gap-1.5 shrink-0">
                      <Link href={`/contracts/${job.contract_id}`}>
                        <FileText className="w-3.5 h-3.5" />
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
        <div className="text-center py-24 text-muted-foreground">No {status} jobs yet.</div>
      )}
    </div>
  );
}
