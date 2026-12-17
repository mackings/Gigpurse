"use client";

import Link from "next/link";
import { useCurrentUser } from "@/hooks/use-current-user";
import { useDirectHires } from "@/hooks/use-direct-hire";
import { Button } from "@/components/ui/button";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import StatusBadge from "@/components/ui/status-badge";
import JobIcon from "@/components/jobs/JobIcon";
import JobLoadError from "@/components/jobs/JobLoadError";
import { excerpt, formatMoney, postedAgo } from "@/lib/utils";
import { ArrowRight, Calendar, CalendarClock, MapPin, MessageCircle } from "lucide-react";
import { LogoLoader } from "@/components/ui/logo-loader";
import lists from "@/app/profile/tabs.module.css";
import jobs from "@/app/jobs/jobs.module.css";
import styles from "@/app/dashboard/client/dashboard.module.css";

// The client's bookings, on the dashboard: every direct booking, sorted
// into what needs them, what waits on the other side, and what's under way
// or done. "Active" and "Completed" follow the booking's contract.
export const BOOKING_FILTERS = [
  { value: "all", label: "All" },
  { value: "requests", label: "Requests", pill: "pending", text: "Needs your reply" },
  { value: "pending", label: "Pending", pill: "pending", text: "Waiting on them" },
  { value: "active", label: "Active", pill: "active", text: "Active" },
  { value: "completed", label: "Completed", pill: "completed", text: "Completed" },
  { value: "declined", label: "Declined", pill: "declined", text: "Declined" },
];

export function bookingKind(req, userId, contractStatus) {
  if (req.status === "pending") return req.proposed_by === userId ? "pending" : "requests";
  if (req.status === "accepted") return contractStatus?.[req.contract_id] === "completed" ? "completed" : "active";
  return req.status;
}

function formatEventDate(iso) {
  if (!iso) return null;
  return new Date(iso).toLocaleString([], { dateStyle: "medium", timeStyle: "short" });
}

export default function ClientBookings({ filter, onFilter, contracts }) {
  const { user } = useCurrentUser();
  const query = useDirectHires();
  const contractStatus = Object.fromEntries((contracts || []).map((c) => [c.id, c.status]));
  const withKind = query.requests.map((r) => ({ req: r, kind: bookingKind(r, user?.id, contractStatus) }));
  const shown = (filter === "all" ? withKind : withKind.filter((b) => b.kind === filter)).sort(
    (a, b) => new Date(b.req.updated_at) - new Date(a.req.updated_at)
  );
  const count = (value) => (value === "all" ? withKind.length : withKind.filter((b) => b.kind === value).length);
  const label = BOOKING_FILTERS.find((f) => f.value === filter)?.label.toLowerCase();

  let list;
  if (query.isLoading) {
    list = (
      <div className={styles.loading}>
        <LogoLoader size="sm" />
      </div>
    );
  } else if (query.isError && !query.requests.length) {
    list = (
      <JobLoadError title="Your bookings didn't load" onRetry={query.refetch} retrying={query.isFetching}>
        Check your connection, then try again.
      </JobLoadError>
    );
  } else if (!shown.length) {
    list = <p className={lists.empty}>{filter === "all" ? "No bookings yet." : `No ${label} bookings.`}</p>;
  } else {
    list = (
      <div className={`${lists.list} ${styles.cards}`}>
        {shown.map(({ req, kind }) => {
          const counterpartId = user?.id === req.client_id ? req.musician_id : req.client_id;
          const chat = `/messages?with=${counterpartId}&booking=${req.id}`;
          // Once accepted, a booking is backed by a contract: the card opens it.
          const contractHref = req.status === "accepted" && req.contract_id ? `/contracts/${req.contract_id}` : null;
          const meta = BOOKING_FILTERS.find((f) => f.value === kind);
          return (
            <article key={req.id} className={`${lists.card} ${jobs.card}`}>
              <header className={jobs.cardTop}>
                <JobIcon icon={CalendarClock} />
                <div>
                  <h3>
                    <Link href={contractHref || chat} className={lists.cover}>
                      {req.title}
                    </Link>
                  </h3>
                  <p className={jobs.budget}>{formatMoney(req.price)}</p>
                </div>
              </header>
              <div className={lists.meta}>
                <span className={lists.tags}>
                  <StatusBadge status={meta?.pill || req.status} label={meta?.text} className="rounded-none normal-case" />
                </span>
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
              {req.description && <p className={jobs.about}>{excerpt(req.description, 140)}</p>}
              <footer className={lists.foot}>
                {contractHref ? (
                  <span className={lists.more}>
                    View milestones &amp; escrow
                    <ArrowRight aria-hidden="true" />
                  </span>
                ) : (
                  <p>{postedAgo(req.created_at, "Requested")}</p>
                )}
                <Button asChild variant="outline" className={`${lists.above} ${kind === "requests" ? styles.solid : ""}`}>
                  <Link href={chat}>
                    <MessageCircle aria-hidden="true" />
                    {kind === "requests" ? "Discuss & respond" : "View in chat"}
                  </Link>
                </Button>
              </footer>
            </article>
          );
        })}
      </div>
    );
  }

  return (
    <div className={styles.bookings}>
      <Tabs value={filter} onValueChange={onFilter} className={lists.filters}>
        <TabsList aria-label="Show bookings that are">
          {BOOKING_FILTERS.map((f) => (
            <TabsTrigger key={f.value} value={f.value}>
              {f.label}
              {!query.isLoading && <span className={styles.filterCount}>{count(f.value)}</span>}
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>
      {list}
    </div>
  );
}
