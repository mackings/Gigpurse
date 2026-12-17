"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter, usePathname, useSearchParams } from "next/navigation";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { apiGet } from "@/lib/api";
import { useCurrentUser } from "@/hooks/use-current-user";
import { useDirectHires } from "@/hooks/use-direct-hire";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetDescription } from "@/components/ui/sheet";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import JobBoardCard, { JobCardSkeleton } from "@/components/jobs/JobBoardCard";
import JobDetailContent from "@/components/jobs/JobDetailContent";
import JobIcon from "@/components/jobs/JobIcon";
import JobLoadError from "@/components/jobs/JobLoadError";
import Proposals from "@/components/jobs/Proposals";
import StatusBadge from "@/components/ui/status-badge";
import { excerpt, formatMoney } from "@/lib/utils";
import { posterFont } from "@/lib/poster-font";
import { ClipboardList, Search, SlidersHorizontal, Clock3, Heart, Mail, Handshake, CalendarClock, X } from "lucide-react";
import { LogoLoader } from "@/components/ui/logo-loader";
import account from "@/components/account/account.module.css";
import browse from "../browse/browse.module.css";
import lists from "../profile/tabs.module.css";
import styles from "./jobs.module.css";

const TABS = [
  { value: "best", label: "Best matches" },
  { value: "recent", label: "Most recent", icon: Clock3 },
  { value: "saved", label: "Saved jobs", icon: Heart },
  { value: "invites", label: "Invites", icon: Mail },
  { value: "proposals", label: "Proposals", icon: ClipboardList },
];

const EMPTY_FILTERS = { query: "", genre: "", instrument: "", location: "", min_budget: "", max_budget: "", sort_by: "newest" };

function activeFilterCount(filters) {
  return ["genre", "instrument", "location", "min_budget", "max_budget"].filter((k) => filters[k]).length;
}

function buildQuery(filters, extra) {
  const params = new URLSearchParams();
  if (filters.query) params.set("query", filters.query);
  if (filters.genre) params.set("genre", filters.genre);
  if (filters.instrument) params.set("instrument", filters.instrument);
  if (filters.location) params.set("location", filters.location);
  if (filters.min_budget) params.set("min_budget", filters.min_budget);
  if (filters.max_budget) params.set("max_budget", filters.max_budget);
  Object.entries(extra || {}).forEach(([k, v]) => params.set(k, v));
  return params.toString();
}

export default function JobsView() {
  const { user, isAuthenticated, isLoading: userLoading } = useCurrentUser();
  const queryClient = useQueryClient();
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const isMusician = user?.role === "musician";
  const [filters, setFilters] = useState(EMPTY_FILTERS);
  const [filterPopoverOpen, setFilterPopoverOpen] = useState(false);

  // The open job panel lives in the URL (?job=<id>) — shareable, and the
  // browser back button naturally closes it, matching how Upwork's own job
  // detail panel behaves.
  const openJobId = searchParams.get("job");
  // The tab lives there too (?tab=saved), so the side menu can link to one.
  const tab = TABS.some((t) => t.value === searchParams.get("tab")) ? searchParams.get("tab") : "best";
  const urlFor = (nextTab, job) => {
    const query = new URLSearchParams();
    if (nextTab !== "best") query.set("tab", nextTab);
    if (job) query.set("job", job);
    return query.size ? `${pathname}?${query}` : pathname;
  };
  const setTab = (next) => router.replace(urlFor(next), { scroll: false });
  const openJob = (id) => router.push(urlFor(tab, id), { scroll: false });
  const closeJob = () => router.push(urlFor(tab), { scroll: false });

  // Non-musicians (or an unauthenticated visitor) never see the tab bar, so
  // silently treat them as if "Most recent" were selected — "Best matches"
  // is a musician-only, profile-personalized endpoint.
  const effectiveTab = isMusician ? tab : "recent";
  const searchableTab = effectiveTab === "best" || effectiveTab === "recent";

  const best = useQuery({
    queryKey: ["jobs", "recommended", filters],
    queryFn: () => apiGet(`/jobs/recommended?${buildQuery(filters)}`),
    enabled: effectiveTab === "best",
    // Keep the last results up while typing, instead of flashing.
    placeholderData: keepPreviousData,
  });

  const recent = useQuery({
    queryKey: ["jobs", "recent", filters],
    queryFn: () => apiGet(`/jobs?${buildQuery(filters, { status: "open", sort_by: filters.sort_by || "newest" })}`),
    enabled: effectiveTab === "recent" && !userLoading,
    placeholderData: keepPreviousData,
  });

  const savedQuery = useQuery({
    queryKey: ["saved-jobs"],
    queryFn: () => apiGet("/jobs/saved"),
    enabled: isMusician,
  });

  const inviteQuery = useDirectHires();
  const invites = inviteQuery.requests.filter((r) => r.musician_id === user?.id && r.proposed_by !== user?.id);

  const { data: myApplications } = useQuery({
    queryKey: ["applications", "mine"],
    queryFn: () => apiGet("/jobs/applications"),
    enabled: isMusician,
  });

  const openJobQuery = useQuery({
    queryKey: ["job", openJobId],
    queryFn: () => apiGet(`/jobs?id=${openJobId}`),
    enabled: !!openJobId,
  });
  const openJobDetail = openJobQuery.data;

  const savedJobs = savedQuery.data;
  // A withdrawn application doesn't count: the talent can apply again.
  const liveApplications = (myApplications || []).filter((a) => a.status !== "withdrawn");
  const appliedJobIds = new Set(liveApplications.map((a) => a.job_id));
  const savedJobIds = new Set((savedJobs || []).map((j) => j.id));
  const onApplied = () => queryClient.invalidateQueries({ queryKey: ["applications", "mine"] });

  // Proposals loads its own list.
  const showProposals = effectiveTab === "proposals";
  const current = { best, recent, saved: savedQuery, invites: inviteQuery }[effectiveTab] || {};
  const list = effectiveTab === "invites" ? invites : current.data;
  const loading = userLoading || current.isLoading;
  const failed = !loading && current.isError && !list?.length;
  const filterCount = activeFilterCount(filters);
  const isFiltered = filters.query || filterCount > 0;
  const setFilter = (key) => (e) => setFilters({ ...filters, [key]: e.target.value });

  const emptyText = {
    best: isFiltered ? "No gigs match your search." : "No recommendations yet. Complete your profile to get matched with gigs.",
    recent: isFiltered ? "No gigs match your search." : "No open gigs right now. Check back soon!",
    saved: "No saved jobs yet. Tap the heart on a gig to save it for later.",
    invites: "No invites yet. Clients can invite you directly from your talent profile.",
  }[effectiveTab];

  return (
    <div className={`${account.page} ${posterFont.className}`}>
      <section className={`${account.hero} ${styles.hero}`}>
        <div className={account.art} aria-hidden="true">
          <span className={`${account.mark} ${styles.mark}`} />
        </div>
        <div className={`${account.intro} ${styles.intro}`}>
          <h1>Find Gigs</h1>
          <p>Browse, save, and apply to gigs posted by clients.</p>
        </div>

        {isMusician && (
          <Tabs value={tab} onValueChange={setTab} className={styles.tabs}>
            <TabsList aria-label="Show gigs that are">
              {TABS.map((t) => (
                <TabsTrigger key={t.value} value={t.value}>
                  {t.icon && <t.icon aria-hidden="true" />}
                  <span>
                    {t.label}
                    {t.value === "saved" && savedJobs?.length > 0 && ` (${savedJobs.length})`}
                    {t.value === "invites" && invites.length > 0 && ` (${invites.length})`}
                  </span>
                </TabsTrigger>
              ))}
            </TabsList>
          </Tabs>
        )}
      </section>

      <section className={styles.body} aria-label="Gigs" aria-busy={loading}>
        {isMusician && searchableTab && (
          <div className={styles.controls}>
            <label className={styles.search}>
              <Search aria-hidden="true" />
              <input aria-label="Search gigs by title or description" placeholder="Search for gigs" value={filters.query} onChange={setFilter("query")} />
            </label>
            <Popover open={filterPopoverOpen} onOpenChange={setFilterPopoverOpen}>
              <PopoverTrigger className={styles.filtersButton}>
                <SlidersHorizontal aria-hidden="true" />
                Filters
                {filterCount > 0 && <span className={styles.count}>{filterCount}</span>}
              </PopoverTrigger>
              <PopoverContent align="end" sideOffset={8} className={`${browse.popover} ${styles.popover} ${posterFont.className}`}>
                <div className={browse.popoverHead}>
                  <p>Filters</p>
                  {filterCount > 0 && (
                    <button type="button" onClick={() => setFilters({ ...EMPTY_FILTERS, query: filters.query })}>
                      <X aria-hidden="true" />
                      Clear
                    </button>
                  )}
                </div>
                <div>
                  <Label htmlFor="filter-genre">Genre</Label>
                  <Input id="filter-genre" placeholder="e.g. Afrobeats" value={filters.genre} onChange={setFilter("genre")} />
                </div>
                <div>
                  <Label htmlFor="filter-instrument">Instrument</Label>
                  <Input id="filter-instrument" placeholder="e.g. Guitar" value={filters.instrument} onChange={setFilter("instrument")} />
                </div>
                <div>
                  <Label htmlFor="filter-location">Location</Label>
                  <Input id="filter-location" placeholder="e.g. Lagos" value={filters.location} onChange={setFilter("location")} />
                </div>
                <div className={styles.pair}>
                  <div>
                    <Label htmlFor="filter-min">Min budget (₦)</Label>
                    <Input id="filter-min" type="number" min="0" value={filters.min_budget} onChange={setFilter("min_budget")} />
                  </div>
                  <div>
                    <Label htmlFor="filter-max">Max budget (₦)</Label>
                    <Input id="filter-max" type="number" min="0" value={filters.max_budget} onChange={setFilter("max_budget")} />
                  </div>
                </div>
                {tab === "recent" && (
                  <div>
                    <Label htmlFor="filter-sort">Sort by</Label>
                    <Select value={filters.sort_by} onValueChange={(v) => setFilters({ ...filters, sort_by: v })}>
                      <SelectTrigger id="filter-sort" className="w-full">
                        <SelectValue placeholder="Sort by" />
                      </SelectTrigger>
                      <SelectContent className={`${browse.options} ${posterFont.className}`}>
                        <SelectItem value="newest">Newest</SelectItem>
                        <SelectItem value="budget">Highest Budget</SelectItem>
                        <SelectItem value="applications">Fewest Applicants</SelectItem>
                        <SelectItem value="popularity">Most Popular</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                )}
                <button type="button" className={browse.show} onClick={() => setFilterPopoverOpen(false)}>
                  Show results
                </button>
              </PopoverContent>
            </Popover>
          </div>
        )}

        {showProposals ? (
          <Proposals />
        ) : loading ? (
          <div className={styles.grid}>
            {Array.from({ length: 4 }).map((_, i) => (
              <JobCardSkeleton key={i} />
            ))}
          </div>
        ) : failed ? (
          <JobLoadError title={effectiveTab === "invites" ? "Your invites didn't load" : "The gigs didn't load"} onRetry={current.refetch} retrying={current.isFetching}>
            Check your connection, then try again.
          </JobLoadError>
        ) : !list?.length ? (
          <p className={lists.empty}>{emptyText}</p>
        ) : (
          <div key={effectiveTab} className={styles.grid}>
            {effectiveTab === "invites"
              ? list.map((req) => <InviteCard key={req.id} req={req} />)
              : list.map((job) => (
                  <JobBoardCard
                    key={job.id}
                    job={job}
                    saved={savedJobIds.has(job.id)}
                    alreadyApplied={appliedJobIds.has(job.id)}
                    onOpen={openJob}
                    showSaveButton={isMusician}
                  />
                ))}
          </div>
        )}
      </section>

      <Sheet open={!!openJobId} onOpenChange={(v) => !v && closeJob()}>
        <SheetContent className={`${account.sheet} ${styles.sheet} ${posterFont.className}`}>
          <SheetHeader className="sr-only">
            <SheetTitle>{openJobDetail?.title || "Gig"}</SheetTitle>
            <SheetDescription>Gig details</SheetDescription>
          </SheetHeader>
          {openJobDetail ? (
            <JobDetailContent
              job={openJobDetail}
              currentUser={user}
              isAuthenticated={isAuthenticated}
              alreadyApplied={appliedJobIds.has(openJobDetail.id)}
              myApplication={liveApplications.find((a) => a.job_id === openJobDetail.id)}
              saved={savedJobIds.has(openJobDetail.id)}
              onApplied={onApplied}
              showOpenInNewWindow
            />
          ) : openJobQuery.isError ? (
            <div className={styles.sheetMessage}>
              {openJobQuery.error.status === 404 ? (
                <JobLoadError title="Gig not found">It may have been taken down by the client.</JobLoadError>
              ) : (
                <JobLoadError title="This gig didn't load" onRetry={openJobQuery.refetch} retrying={openJobQuery.isFetching}>
                  Check your connection, then try again.
                </JobLoadError>
              )}
            </div>
          ) : (
            <div className={styles.sheetMessage}>
              <LogoLoader />
            </div>
          )}
        </SheetContent>
      </Sheet>
    </div>
  );
}

// A client asking this talent directly. Opens the chat about it.
function InviteCard({ req }) {
  return (
    <article className={`${lists.card} ${styles.card}`}>
      <header className={styles.cardTop}>
        <JobIcon icon={Handshake} />
        <div>
          <h2>
            <Link href={`/messages?with=${req.client_id}&booking=${req.id}`} className={lists.cover}>
              {req.title}
            </Link>
          </h2>
          <p className={styles.budget}>{formatMoney(req.price)}</p>
        </div>
        <div className={lists.tags}>
          <StatusBadge status={req.status} className="rounded-none" />
        </div>
      </header>
      {req.description && <p className={styles.about}>{excerpt(req.description, 140)}</p>}
      {req.event_date && (
        <div className={lists.meta}>
          <span>
            <CalendarClock aria-hidden="true" />
            {new Date(req.event_date).toLocaleDateString()}
          </span>
        </div>
      )}
    </article>
  );
}
