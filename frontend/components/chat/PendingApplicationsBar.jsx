"use client";

import { useState } from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { apiGet } from "@/lib/api";
import { useCurrentUser } from "@/hooks/use-current-user";
import { ApplicationActions, canChangeApplication } from "@/components/jobs/MyApplicationCard";
import { formatMoney, plural } from "@/lib/utils";
import { ChevronDown, ChevronUp, FileText } from "lucide-react";

// In a talent's chat with a client: the applications they have with that
// client that are still waiting on a decision, so they can change or take
// one back without hunting for the gig.
export default function PendingApplicationsBar({ otherUserId }) {
  const { user } = useCurrentUser();
  const [open, setOpen] = useState(false);
  const isTalent = user?.role === "musician";
  const { data: applications } = useQuery({
    queryKey: ["applications", "mine"],
    queryFn: () => apiGet("/jobs/applications"),
    enabled: isTalent && !!otherUserId,
  });
  const pending = (applications || []).filter((a) => a.job?.client_id === otherUserId && canChangeApplication(a));
  if (!isTalent || !pending.length) return null;

  return (
    <div className="border-b border-border bg-primary/5">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="w-full flex items-center justify-between gap-2 px-4 py-2 text-sm text-foreground"
      >
        <span className="flex items-center gap-2 min-w-0">
          <FileText className="w-4 h-4 text-primary shrink-0" />
          <span className="truncate">
            {plural(pending.length, "pending application")} with this client
          </span>
        </span>
        <span className="flex items-center gap-1 text-xs font-medium text-primary shrink-0">
          {open ? "Hide" : "View"}
          {open ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
        </span>
      </button>
      {open && (
        <div className="px-4 pb-3 space-y-3 max-h-72 overflow-y-auto">
          {pending.map((a) => (
            <div key={a.id} className="rounded-xl border border-border bg-card p-3 space-y-2">
              <div className="flex items-start justify-between gap-2">
                <Link href={`/jobs/${a.job_id}`} className="font-medium text-foreground hover:underline line-clamp-1">
                  {a.job?.title || "Gig"}
                </Link>
                <span className="text-sm text-muted-foreground shrink-0">
                  Bid <span className="font-semibold text-foreground tabular-nums">{formatMoney(a.price_bid)}</span>
                </span>
              </div>
              <p className="text-sm text-muted-foreground line-clamp-2">{a.proposal}</p>
              <ApplicationActions application={a} />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
