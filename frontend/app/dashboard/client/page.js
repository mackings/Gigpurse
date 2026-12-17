"use client";

import { Suspense, useEffect } from "react";
import Link from "next/link";
import { useRouter, usePathname, useSearchParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { apiGet } from "@/lib/api";
import { useCurrentUser } from "@/hooks/use-current-user";
import ClientJobCard from "@/components/jobs/ClientJobCard";
import ClientBookings, { BOOKING_FILTERS } from "@/components/booking/ClientBookings";
import { useDirectHires } from "@/hooks/use-direct-hire";
import JobIcon from "@/components/jobs/JobIcon";
import JobLoadError from "@/components/jobs/JobLoadError";
import StatusBadge from "@/components/ui/status-badge";
import { excerpt, formatMoney, postedAgo } from "@/lib/utils";
import { posterFont } from "@/lib/poster-font";
import { ArrowRight, Briefcase, Handshake, Plus, Search, UserRound } from "lucide-react";
import { LogoLoader } from "@/components/ui/logo-loader";
import account from "@/components/account/account.module.css";
import lists from "@/app/profile/tabs.module.css";
import jobs from "@/app/jobs/jobs.module.css";
import styles from "./dashboard.module.css";

// One list on the dashboard: loading, failed (with a retry), empty, or its cards.
function Listing({ query, count, empty, failTitle, children }) {
  if (query.isLoading) {
    return (
      <div className={styles.loading}>
        <LogoLoader size="sm" />
      </div>
    );
  }
  if (query.isError && !count) {
    if (!failTitle) return null;
    return (
      <JobLoadError title={failTitle} onRetry={query.refetch} retrying={query.isFetching}>
        Check your connection, then try again.
      </JobLoadError>
    );
  }
  if (!count) return <p className={lists.empty}>{empty}</p>;
  return <div className={`${lists.list} ${styles.cards}`}>{children}</div>;
}

function ContractCard({ contract }) {
  const started = postedAgo(contract.created_at, "Started");
  return (
    <article className={`${lists.card} ${jobs.card}`}>
      <header className={jobs.cardTop}>
        <JobIcon icon={contract.source === "direct_hire" ? Handshake : Briefcase} />
        <div>
          <h3>
            <Link href={`/contracts/${contract.id}`} className={lists.cover}>
              {contract.title || "Contract"}
            </Link>
          </h3>
          <p className={jobs.budget}>{formatMoney(contract.price)}</p>
        </div>
        <div className={lists.tags}>
          <StatusBadge status={contract.status} className="rounded-none" />
        </div>
      </header>
      {contract.description && <p className={jobs.about}>{excerpt(contract.description, 140)}</p>}
      <footer className={lists.foot}>
        <p>{started}</p>
        <span className={lists.more}>
          View contract
          <ArrowRight aria-hidden="true" />
        </span>
      </footer>
    </article>
  );
}

const VIEWS = ["jobs", "bookings", "active", "completed"];

function ClientDashboard() {
  const { user, isLoading: userLoading, signedOut, refetch: refetchUser } = useCurrentUser();
  const router = useRouter();
  const pathname = usePathname();

  // A refused session goes to the login page rather than an error.
  useEffect(() => {
    if (signedOut) router.replace(`/login?next=${encodeURIComponent(pathname)}`);
  }, [signedOut, router, pathname]);
  const searchParams = useSearchParams();
  // Which list shows lives in the address
  // (?show=bookings&filter=requests), so Back, links and the side menu keep it.
  const view = VIEWS.includes(searchParams.get("show")) ? searchParams.get("show") : "jobs";
  const bookingFilter = BOOKING_FILTERS.some((f) => f.value === searchParams.get("filter")) ? searchParams.get("filter") : "all";
  const show = (next, filter) => {
    const query = new URLSearchParams();
    if (next !== "jobs") query.set("show", next);
    if (filter && filter !== "all") query.set("filter", filter);
    router.replace(query.size ? `${pathname}?${query}` : pathname, { scroll: false });
  };

  const bookings = useDirectHires();

  const jobsQuery = useQuery({
    queryKey: ["client-jobs", user?.id],
    queryFn: () => apiGet(`/jobs?client_id=${user.id}`),
    enabled: !!user?.id,
  });

  const contractsQuery = useQuery({
    queryKey: ["contracts"],
    queryFn: () => apiGet("/contracts"),
  });

  const myJobs = jobsQuery.data || [];
  const contracts = contractsQuery.data || [];
  const activeContracts = contracts.filter((c) => c.status === "active");
  const completedContracts = contracts.filter((c) => c.status === "completed");
  const page = `${account.page} ${posterFont.className}`;

  if (!user) {
    return (
      <div className={page}>
        <div className={`${account.hero} ${styles.hero}`} />
        <div className={styles.body}>
          {userLoading || signedOut ? (
            <div className={account.loading}>
              <LogoLoader />
            </div>
          ) : (
            <JobLoadError title="Your dashboard didn't load" onRetry={refetchUser}>
              Check your connection, then try again.
            </JobLoadError>
          )}
        </div>
      </div>
    );
  }

  // Each count is also the tab for its list. Counts wait for their data
  // rather than showing a 0 that isn't true; an
  // empty list can arrive as null.
  const views = [
    { id: "jobs", label: "Jobs posted", value: jobsQuery.isSuccess ? myJobs.length : null },
    { id: "bookings", label: "Bookings", value: bookings.isLoading || bookings.isError ? null : bookings.requests.length },
    { id: "active", label: "Active contracts", value: contractsQuery.isSuccess ? activeContracts.length : null },
    { id: "completed", label: "Completed", value: contractsQuery.isSuccess ? completedContracts.length : null },
  ];

  return (
    <div className={page}>
      <section className={`${account.hero} ${styles.hero}`}>
        <div className={account.art} aria-hidden="true">
          <span className={`${account.mark} ${styles.mark}`} />
          <span className={`${account.performers} ${jobs.crowd}`} />
        </div>
        <div className={`${account.intro} ${styles.intro}`}>
          <h1>Welcome back, {user.name}</h1>
          <p>Manage your gigs and bookings.</p>
        </div>
        <div className={styles.actions}>
          <Link href="/jobs/post" className={`${styles.action} ${styles.primary}`}>
            <Plus aria-hidden="true" />
            Post a gig
          </Link>
          <Link href="/browse" className={styles.action}>
            <Search aria-hidden="true" />
            Browse Talent
          </Link>
          <Link href="/profile" className={styles.action}>
            <UserRound aria-hidden="true" />
            Edit profile
          </Link>
        </div>
      </section>
      <div className={styles.stats} role="tablist" aria-label="Show">
        {views.map((v) => (
          <button
            key={v.id}
            type="button"
            role="tab"
            id={`tab-${v.id}`}
            aria-selected={view === v.id}
            aria-controls="dashboard-panel"
            onClick={() => show(v.id)}
          >
            <strong>{v.value ?? "–"}</strong>
            <span>{v.label}</span>
          </button>
        ))}
      </div>

      <div className={styles.body} id="dashboard-panel" role="tabpanel" aria-labelledby={`tab-${view}`}>
        {view === "jobs" && (
          <Listing query={jobsQuery} count={myJobs.length} empty="You haven't posted any jobs yet." failTitle="Your gigs didn't load">
            {myJobs.map((job) => (
              <ClientJobCard key={job.id} job={job} />
            ))}
          </Listing>
        )}
        {view === "bookings" && <ClientBookings filter={bookingFilter} onFilter={(f) => show("bookings", f)} contracts={contractsQuery.data} />}
        {view === "active" && (
          <Listing query={contractsQuery} count={activeContracts.length} empty="No active contracts." failTitle="Your contracts didn't load">
            {activeContracts.map((c) => (
              <ContractCard key={c.id} contract={c} />
            ))}
          </Listing>
        )}
        {view === "completed" && (
          <Listing query={contractsQuery} count={completedContracts.length} empty="No completed contracts yet." failTitle="Your contracts didn't load">
            {completedContracts.map((c) => (
              <ContractCard key={c.id} contract={c} />
            ))}
          </Listing>
        )}
      </div>
    </div>
  );
}

// useSearchParams needs a boundary to render while the address is read.
export default function ClientDashboardPage() {
  return (
    <Suspense>
      <ClientDashboard />
    </Suspense>
  );
}
