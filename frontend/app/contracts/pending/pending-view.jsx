"use client";

import { useEffect } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { apiPost } from "@/lib/api";
import StepTrack from "@/components/payments/StepTrack";
import { Button } from "@/components/ui/button";
import { LogoLoader } from "@/components/ui/logo-loader";
import { posterFont } from "@/lib/poster-font";
import account from "@/components/account/account.module.css";
import styles from "./pending.module.css";

const POLL_INTERVAL_MS = 4000;
// PayPetal's confirmation can take a while. After this many checks the page
// slows down and offers a "Check again" button too. Our server also hears from
// PayPetal directly, so the payment is confirmed even if this page is closed.
const QUICK_CHECKS = 8;
const SLOW_POLL_INTERVAL_MS = 15000;

// Outcomes that aren't simply "not confirmed yet". The message comes from the
// backend.
const PROBLEM_TITLE = {
  payment_failed: "Payment didn't go through",
  payment_refunded: "Your payment is being refunded",
  payment_held: "We're checking your payment",
};

const STEPS = ["Checkout", "Confirming", "In escrow"];

// Landing page a client/musician returns to after PayPetal's hosted
// checkout — for both a job hire and a milestone payment (both use the same
// "?reference=" redirect shape). Polls the matching finalize endpoint via
// React Query's refetchInterval, which re-fetches the agreement from
// PayPetal itself rather than trusting anything in the URL.
export default function PendingPaymentView({ reference: referenceProp } = {}) {
  const searchParams = useSearchParams();
  const reference = referenceProp || searchParams.get("reference");

  const finalizeQuery = useQuery({
    queryKey: ["finalize-payment", reference],
    queryFn: () => apiPost("/milestones/fund/finalize", { reference }),
    enabled: !!reference,
    retry: false,
    refetchInterval: (query) => {
      if (query.state.data) return false;
      return query.state.errorUpdateCount >= QUICK_CHECKS ? SLOW_POLL_INTERVAL_MS : POLL_INTERVAL_MS;
    },
  });

  const contractId = finalizeQuery.data?.contract_id;
  const status = !reference
    ? "missing"
    : finalizeQuery.data
      ? "confirmed"
      : finalizeQuery.isLoading
        ? "checking"
        : "pending";
  const problemTitle = status === "pending" ? PROBLEM_TITLE[finalizeQuery.error?.code] : undefined;
  const waiting = status === "checking" || (status === "pending" && !problemTitle);
  const canCheckAgain = status === "pending" && (!!problemTitle || finalizeQuery.errorUpdateCount >= QUICK_CHECKS);

  const title = { confirmed: "Payment confirmed", missing: "Nothing to confirm" }[status] || problemTitle || "Confirming your payment";
  const text =
    status === "confirmed"
      ? "Your money is in escrow. It's held safely until the work is done."
      : status === "missing"
        ? "This page needs a payment reference. You may have landed here directly."
        : problemTitle
          ? `${finalizeQuery.error.message}.`
          : status === "checking"
            ? "Checking with PayPetal..."
            : "PayPetal hasn't confirmed this payment yet. This can take a moment.";

  // If this page loaded inside the payment popup (see lib/payment-popup.js),
  // let the opener know as soon as payment's confirmed and close itself —
  // the user should never have to notice they were in a separate window.
  useEffect(() => {
    if (status !== "confirmed" || !window.opener) return;
    window.opener.postMessage({ source: "gigpurse-payment", status: "confirmed" }, window.location.origin);
    const timer = setTimeout(() => window.close(), 1200);
    return () => clearTimeout(timer);
  }, [status]);

  return (
    <div className={`${account.page} ${posterFont.className}`}>
      <section className={`${account.hero} ${styles.hero}`}>
        <div className={account.art} aria-hidden="true">
          <span className={`${account.mark} ${styles.mark}`} />
        </div>
        <div className={`${account.intro} ${styles.intro}`} role="status">
          <h1>{title}</h1>
          <p>{text}</p>
        </div>
      </section>

      <section className={styles.body} aria-label="Your payment">
        {(waiting || status === "confirmed") && <StepTrack steps={STEPS} done={status === "confirmed" ? STEPS.length : 1} />}

        {waiting && (
          <div className={styles.waiting}>
            <LogoLoader size="sm" />
            <p>We&apos;ll keep checking while this page is open. You can also leave: we&apos;ll notify you the moment it&apos;s confirmed.</p>
          </div>
        )}

        <div className={styles.actions}>
          {status === "confirmed" ? (
            <Link href={contractId ? `/contracts/${contractId}` : "/dashboard/client"} className={styles.button}>
              View contract
            </Link>
          ) : (
            <>
              {canCheckAgain && (
                <Button variant="outline" className={styles.button} onClick={() => finalizeQuery.refetch()}>
                  Check again
                </Button>
              )}
              <Link href="/dashboard/client" className={styles.button}>
                {waiting ? "I'll check back later" : "Go to dashboard"}
              </Link>
            </>
          )}
        </div>
      </section>
    </div>
  );
}
