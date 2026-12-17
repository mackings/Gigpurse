"use client";

import { useState } from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { apiGet } from "@/lib/api";
import { useCurrentUser } from "@/hooks/use-current-user";
import { ApplicationActions, canChangeApplication } from "@/components/jobs/MyApplicationCard";
import { formatMoney, plural } from "@/lib/utils";
import { ChevronDown, ChevronUp } from "lucide-react";
import { popupClassName } from "@/components/chat/popup";
import styles from "./chat.module.css";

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
    <div className={styles.pending}>
      <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} className={styles.sectionHead}>
        <span>{plural(pending.length, "pending application")} with this client</span>
        {open ? <ChevronUp aria-hidden="true" /> : <ChevronDown aria-hidden="true" />}
      </button>
      {open && (
        <div className={styles.stack}>
          {pending.map((a) => (
            <article key={a.id} className={styles.card}>
              <div className={styles.cardTop}>
                <h4>
                  <Link href={`/jobs/${a.job_id}`}>{a.job?.title || "Gig"}</Link>
                </h4>
                <p className={styles.price}>{formatMoney(a.price_bid)} bid</p>
              </div>
              <p className={styles.clamp}>{a.proposal}</p>
              <div className={styles.buttons}>
                <ApplicationActions application={a} dialogClassName={popupClassName} />
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
