"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { useCurrentUser } from "@/hooks/use-current-user";
import { useDirectHires } from "@/hooks/use-direct-hire";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import StatusBadge from "@/components/ui/status-badge";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { formatMoney, postedAgo } from "@/lib/utils";
import { MessageCircle, MapPin, Calendar, ArrowRight } from "lucide-react";
import { LogoLoader } from "@/components/ui/logo-loader";
import account from "@/components/account/account.module.css";
import styles from "../tabs.module.css";

const tabs = [
  { value: "all", label: "All" },
  { value: "pending", label: "Pending" },
  { value: "accepted", label: "Accepted" },
  { value: "declined", label: "Declined" },
];

function formatEventDate(iso) {
  if (!iso) return null;
  return new Date(iso).toLocaleString([], { dateStyle: "medium", timeStyle: "short" });
}

export default function BookingsPage() {
  const { user } = useCurrentUser();
  const { requests, isLoading } = useDirectHires();
  const [status, setStatus] = useState("all");
  const router = useRouter();
  const isClient = user?.role === "client";

  // A client's bookings moved to their dashboard; old links still land there.
  useEffect(() => {
    if (isClient) router.replace("/dashboard/client?show=bookings");
  }, [isClient, router]);
  if (isClient) {
    return (
      <div className={styles.loading}>
        <LogoLoader />
      </div>
    );
  }

  const filtered = status === "all" ? requests : requests.filter((r) => r.status === status);
  const sorted = [...filtered].sort((a, b) => new Date(b.updated_at) - new Date(a.updated_at));

  return (
    <div className={account.step}>
      <div className={styles.side}>
        <div className={account.heading}>
          <h2>Bookings</h2>
          <p>Direct requests between you and the people you work with.</p>
        </div>
        <Tabs value={status} onValueChange={setStatus} className={styles.filters}>
          <TabsList aria-label="Show bookings that are">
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
      ) : sorted.length ? (
        <div className={styles.grid}>
          {sorted.map((req) => {
            const counterpartId = user?.id === req.client_id ? req.musician_id : req.client_id;
            const waitingOnThem = req.status === "pending" && req.proposed_by === user?.id;
            // Once accepted, a booking is backed by a real Contract — clicking
            // it opens the same detail view a job-sourced contract does
            // (milestones, escrow, dispute), just reached from Bookings
            // instead of Contracts. The title's link covers the card, so the
            // chat button can sit on top of it without nesting links.
            const isOpenable = req.status === "accepted" && req.contract_id;
            return (
              <article key={req.id} className={styles.card}>
                <div className={styles.top}>
                  <h3>
                    {isOpenable ? (
                      <Link href={`/contracts/${req.contract_id}`} className={styles.cover}>
                        {req.title}
                      </Link>
                    ) : (
                      req.title
                    )}
                  </h3>
                  <p className={styles.price}>{formatMoney(req.price)}</p>
                </div>
                <div className={styles.tags}>
                  <StatusBadge status={req.status} className="rounded-none" />
                  {waitingOnThem && (
                    <Badge variant="outline" className="rounded-none text-xs">
                      Waiting on them
                    </Badge>
                  )}
                </div>

                {req.description && <p className={styles.about}>{req.description}</p>}

                {(req.location || req.event_date) && (
                  <div className={styles.meta}>
                    {req.location && (
                      <span>
                        <MapPin aria-hidden="true" />
                        {req.location}
                      </span>
                    )}
                    {req.event_date && (
                      <span>
                        <Calendar aria-hidden="true" />
                        {formatEventDate(req.event_date)}
                      </span>
                    )}
                  </div>
                )}
                {isOpenable && (
                  <span className={styles.more}>
                    View milestones &amp; escrow
                    <ArrowRight aria-hidden="true" />
                  </span>
                )}

                <div className={styles.foot}>
                  <p>{postedAgo(req.created_at, "Requested")}</p>
                  <Button asChild variant="outline" className={styles.above}>
                    <Link href={`/messages?with=${counterpartId}&booking=${req.id}`}>
                      <MessageCircle aria-hidden="true" />
                      {req.status === "pending" && !waitingOnThem ? "Discuss & respond" : "View in chat"}
                    </Link>
                  </Button>
                </div>
              </article>
            );
          })}
        </div>
      ) : (
        <p className={styles.empty}>No {status === "all" ? "" : status} bookings yet.</p>
      )}
    </div>
  );
}
