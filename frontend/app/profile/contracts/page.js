"use client";

import { useState } from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { apiGet } from "@/lib/api";
import StatusBadge from "@/components/ui/status-badge";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { formatMoney, postedAgo } from "@/lib/utils";
import { ArrowRight } from "lucide-react";
import { LogoLoader } from "@/components/ui/logo-loader";
import account from "@/components/account/account.module.css";
import styles from "../tabs.module.css";

const tabs = [
  { value: "active", label: "Active" },
  { value: "completed", label: "Completed" },
];

export default function ProfileContracts() {
  const [status, setStatus] = useState("active");
  const { data: contracts, isLoading } = useQuery({
    queryKey: ["contracts"],
    queryFn: () => apiGet("/contracts"),
  });

  // Direct-hire-sourced contracts (i.e. bookings) live under Bookings
  // instead, where they render alongside the booking's own negotiation
  // history — this tab is job-postings-only.
  const jobContracts = contracts?.filter((c) => c.source !== "direct_hire") || [];
  const shown = jobContracts.filter((c) => c.status === status);

  return (
    <div className={account.step}>
      <div className={styles.side}>
        <div className={account.heading}>
          <h2>Contracts</h2>
          <p>Work you were hired for through a job post. Direct hires are under Bookings.</p>
        </div>
        <Tabs value={status} onValueChange={setStatus} className={styles.filters}>
          <TabsList aria-label="Show contracts that are">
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
      ) : shown.length ? (
        <div key={status} className={styles.grid}>
          {shown.map((contract) => {
            const started = postedAgo(contract.created_at, "Started");
            return (
              <article key={contract.id} className={styles.card}>
                <div className={styles.top}>
                  <h3>
                    <Link href={`/contracts/${contract.id}`} className={styles.cover}>
                      {contract.title || "Contract"}
                    </Link>
                  </h3>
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
        <p className={styles.empty}>No {status} contracts yet.</p>
      )}
    </div>
  );
}
