"use client";

import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { apiGet } from "@/lib/api";
import StatusBadge from "@/components/ui/status-badge";
import { formatMoney, postedAgo } from "@/lib/utils";
import { ArrowRight } from "lucide-react";
import { LogoLoader } from "@/components/ui/logo-loader";
import account from "@/components/account/account.module.css";
import styles from "../tabs.module.css";

export default function ProfileContracts() {
  const { data: contracts, isLoading } = useQuery({
    queryKey: ["contracts"],
    queryFn: () => apiGet("/contracts"),
  });

  // Direct-hire-sourced contracts (i.e. bookings) live under Bookings
  // instead, where they render alongside the booking's own negotiation
  // history — this tab is job-postings-only.
  const jobContracts = contracts?.filter((c) => c.source !== "direct_hire") || [];
  const groups = [
    { title: "Active contracts", empty: "No active contracts.", items: jobContracts.filter((c) => c.status === "active") },
    { title: "Completed contracts", empty: "No completed contracts yet.", items: jobContracts.filter((c) => c.status === "completed") },
  ];

  return (
    <div className={account.step}>
      <div className={styles.side}>
        <div className={account.heading}>
          <h2>Contracts</h2>
          <p>Work you were hired for through a job post. Direct hires are under Bookings.</p>
        </div>
      </div>

      {isLoading ? (
        <div className={styles.loading}>
          <LogoLoader />
        </div>
      ) : (
        <div>
          {groups.map(({ title, empty, items }) => (
            <section key={title} className={styles.group}>
              <h3>{title}</h3>
              {items.length ? (
                <div className={styles.grid}>
                  {items.map((contract) => {
                    const started = postedAgo(contract.created_at, "Started");
                    return (
                      <article key={contract.id} className={styles.card}>
                        <div className={styles.top}>
                          <h4>
                            <Link href={`/contracts/${contract.id}`} className={styles.cover}>
                              {contract.title || "Contract"}
                            </Link>
                          </h4>
                          <p className={styles.price}>{formatMoney(contract.price)}</p>
                        </div>
                        <div className={styles.tags}>
                          <StatusBadge status={contract.status} className="rounded-none" />
                        </div>
                        {contract.description && <p className={styles.about}>{contract.description}</p>}
                        <div className={styles.foot}>
                          <p>{started}</p>
                          <span className={styles.more}>
                            View contract
                            <ArrowRight aria-hidden="true" />
                          </span>
                        </div>
                      </article>
                    );
                  })}
                </div>
              ) : (
                <p className={styles.empty}>{empty}</p>
              )}
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
