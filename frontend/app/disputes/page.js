"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { apiGet } from "@/lib/api";
import { useCurrentUser } from "@/hooks/use-current-user";
import { useUserInfo } from "@/hooks/use-user-info";
import JobLoadError from "@/components/jobs/JobLoadError";
import StepTrack from "@/components/payments/StepTrack";
import StatusBadge from "@/components/ui/status-badge";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { LogoLoader } from "@/components/ui/logo-loader";
import { formatMoney, postedAgo } from "@/lib/utils";
import { posterFont } from "@/lib/poster-font";
import account from "@/components/account/account.module.css";
import cards from "@/components/chat/chat.module.css";
import lists from "@/app/profile/tabs.module.css";
import styles from "./disputes.module.css";

function DisputeCard({ dispute, title, userId }) {
  const isClient = dispute.client_id === userId;
  const other = useUserInfo(isClient ? dispute.musician_id : dispute.client_id);
  const isOpen = dispute.status === "open";
  const joined = !!dispute.moderator_id;
  // Staff can settle one without joining its chat first.
  const steps = isOpen || joined ? ["Opened", "Moderator joined", "Settled"] : ["Opened", "Settled"];
  const opener = dispute.opened_by_id === userId ? "you" : "them";

  return (
    <article className={`${cards.card} ${styles.card}`}>
      <header className={styles.name}>
        <div>
          <h2>{title || "Contract dispute"}</h2>
          <p className={styles.soft}>
            {other?.name && `With ${other.name} · `}
            {postedAgo(dispute.created_at, "Opened") || "Opened"} by {opener}
          </p>
        </div>
        <div className={lists.tags}>
          <StatusBadge status={dispute.status} label={isOpen ? "Open" : "Settled"} className="rounded-none" />
        </div>
      </header>

      <p className={styles.text}>{dispute.reason}</p>

      <StepTrack steps={steps} done={isOpen ? (joined ? 2 : 1) : steps.length} label="Dispute progress" />

      {isOpen ? (
        <p className={styles.soft}>
          {joined
            ? "A moderator has joined. Answer them in the chat so they can settle it."
            : "Waiting for a moderator. You can both send messages once they join."}
        </p>
      ) : (
        (dispute.resolution || dispute.talent_amount > 0) && (
          <div className={styles.decision}>
            <h3>The decision</h3>
            {dispute.resolution && <p className={styles.text}>{dispute.resolution}</p>}
            {/* Zero isn't stated: older disputes were settled without an amount. */}
            {dispute.talent_amount > 0 && (
              <p className={styles.soft}>
                {formatMoney(dispute.talent_amount)} was awarded to {isClient ? "the talent" : "you"}.
              </p>
            )}
          </div>
        )
      )}

      <div className={`${cards.buttons} ${styles.actions}`}>
        <Link href={`/messages?dispute=${dispute.id}`} className={cards.link}>
          Open chat
        </Link>
        <Link href={`/contracts/${dispute.contract_id}`} className={cards.link}>
          View contract
        </Link>
      </div>
    </article>
  );
}

export default function DisputesPage() {
  const router = useRouter();
  const pathname = usePathname();
  const { user, isLoading: userLoading, signedOut, refetch: refetchUser } = useCurrentUser();
  const [picked, setPicked] = useState(null);

  const query = useQuery({
    queryKey: ["disputes", "mine"],
    queryFn: () => apiGet("/disputes"),
    enabled: !!user,
  });
  // A dispute only carries its contract's id; the list has the names.
  const { data: contracts } = useQuery({
    queryKey: ["contracts"],
    queryFn: () => apiGet("/contracts"),
    enabled: !!user,
  });

  // A refused session goes to the login page rather than an error.
  useEffect(() => {
    if (signedOut) router.replace(`/login?next=${encodeURIComponent(pathname)}`);
  }, [signedOut, router, pathname]);

  const disputes = query.data || [];
  const open = disputes.filter((d) => d.status === "open");
  const settled = disputes.filter((d) => d.status !== "open");
  // Starts on the open ones, unless everything is already settled.
  const view = picked || (!open.length && settled.length ? "settled" : "open");
  const shown = view === "open" ? open : settled;
  const tabs = [
    { value: "open", label: "Open", count: open.length },
    { value: "settled", label: "Settled", count: settled.length },
  ];

  const loading = userLoading || signedOut || query.isLoading;
  const failed = !loading && (!user || (query.isError && !query.data));
  const contractsHref = user?.role === "musician" ? "/profile/contracts" : "/dashboard/client?show=active";

  return (
    <div className={`${account.page} ${posterFont.className}`}>
      <section className={`${account.hero} ${styles.hero}`}>
        <div className={account.art} aria-hidden="true">
          <span className={`${account.mark} ${styles.mark}`} />
        </div>
        <div className={`${account.intro} ${styles.intro}`}>
          <h1>Disputes</h1>
          <p>A moderator hears both sides. Money in escrow stays on hold until it&apos;s settled.</p>
        </div>
      </section>

      <section className={styles.body} aria-label="Your disputes" aria-busy={loading}>
        {loading ? (
          <div className={account.loading}>
            <LogoLoader />
          </div>
        ) : failed ? (
          <JobLoadError title="Your disputes didn't load" onRetry={user ? query.refetch : refetchUser} retrying={query.isFetching}>
            Check your connection, then try again.
          </JobLoadError>
        ) : (
          <>
            <div className={styles.top}>
              <p>
                Something wrong with a gig? Open a dispute from{" "}
                <Link href={contractsHref} className={styles.inline}>
                  its contract
                </Link>
                .
              </p>
              {disputes.length > 0 && (
                <Tabs value={view} onValueChange={setPicked} className={lists.filters}>
                  <TabsList aria-label="Show disputes that are">
                    {tabs.map((t) => (
                      <TabsTrigger key={t.value} value={t.value}>
                        {t.label}
                        {t.count > 0 && ` (${t.count})`}
                      </TabsTrigger>
                    ))}
                  </TabsList>
                </Tabs>
              )}
            </div>

            {shown.length ? (
              <div key={view} className={styles.grid}>
                {shown.map((d) => (
                  <DisputeCard key={d.id} dispute={d} userId={user.id} title={contracts?.find((c) => c.id === d.contract_id)?.title} />
                ))}
              </div>
            ) : (
              <p className={lists.empty}>{disputes.length ? `No ${view} disputes.` : "No disputes. That's how it should be."}</p>
            )}
          </>
        )}
      </section>
    </div>
  );
}
