"use client";

import { useEffect } from "react";
import { usePathname, useRouter } from "next/navigation";
import { useCurrentUser } from "@/hooks/use-current-user";
import { useWallet, useEscrowHoldings } from "@/hooks/use-wallet";
import WalletCard from "@/components/wallet/WalletCard";
import TransactionList from "@/components/wallet/TransactionList";
import EscrowHoldingsList from "@/components/wallet/EscrowHoldingsList";
import JobLoadError from "@/components/jobs/JobLoadError";
import { LogoLoader } from "@/components/ui/logo-loader";
import { formatMoney, plural } from "@/lib/utils";
import { posterFont } from "@/lib/poster-font";
import account from "@/components/account/account.module.css";
import styles from "./wallet.module.css";

function Page({ intro, totals, children }) {
  return (
    <div className={`${account.page} ${posterFont.className}`}>
      <section className={`${account.hero} ${styles.hero}`}>
        <div className={account.art} aria-hidden="true">
          <span className={`${account.mark} ${styles.mark}`} />
        </div>
        <div className={`${account.intro} ${styles.intro}`}>
          <h1>Wallet</h1>
          <p>{intro}</p>
        </div>
      </section>
      {totals && (
        <dl className={styles.totals}>
          {totals.map(([label, value]) => (
            <div key={label}>
              <dt>{label}</dt>
              {/* A dash until it's known, rather than a ₦0 that isn't true. */}
              <dd>{value == null ? "–" : formatMoney(value, { decimals: 2 })}</dd>
            </div>
          ))}
        </dl>
      )}
      {children}
    </div>
  );
}

// A titled list that says so when it's still loading or didn't load.
function Section({ title, note, query, failed, children }) {
  return (
    <section className={styles.section}>
      <header>
        <h2>{title}</h2>
        {note && <p>{note}</p>}
      </header>
      {query.isLoading ? (
        <div className={styles.quiet}>
          <LogoLoader size="sm" />
        </div>
      ) : query.isError && !query.data ? (
        <div className={styles.quiet} role="alert">
          <p>{failed}</p>
          <button type="button" className={styles.text} onClick={() => query.refetch()} disabled={query.isFetching}>
            {query.isFetching ? "Trying again..." : "Try again"}
          </button>
        </div>
      ) : (
        children
      )}
    </section>
  );
}

// A client never receives a *payout*, so the musician's "total earned" stat
// is meaningless here — but a client does need a payout account on file now
// too (see requirePayoutAccount in PostJob), purely so a dispute refund has
// somewhere to land. This is "how much of your money is currently tied up
// in escrow, and can I get it back," plus that one prerequisite.
function ClientWallet() {
  const { wallet, transactions, walletQuery, transactionsQuery } = useWallet();
  const { holdings, requestRefund, query } = useEscrowHoldings();
  const totalInEscrow = query.data !== undefined ? holdings.reduce((sum, h) => sum + h.amount, 0) : null;

  return (
    <Page
      intro="Money you currently have in escrow, and your payment history."
      totals={[
        ["Currently in escrow", totalInEscrow],
        ["Total spent", wallet ? wallet.total_spent || 0 : null],
      ]}
    >
      <div className={styles.body}>
        <WalletCard payoutAccount={wallet?.payout_account} query={walletQuery} role="client" />
        <div className={styles.lists}>
          <Section
            title="In escrow"
            note={holdings.length > 0 && `Held across ${plural(holdings.length, "payment")} until work is delivered or you request a refund.`}
            query={query}
            failed="Your escrow payments didn't load."
          >
            <EscrowHoldingsList holdings={holdings} onRequestRefund={requestRefund} />
          </Section>
          <Section title="Transaction history" query={transactionsQuery} failed="Your history didn't load.">
            <TransactionList transactions={transactions} />
          </Section>
        </div>
      </div>
    </Page>
  );
}

function MusicianWallet() {
  const { wallet, transactions, walletQuery, transactionsQuery } = useWallet();

  return (
    <Page
      intro="Your payout account and payment history."
      totals={[
        ["Total earned", wallet ? wallet.total_earned || 0 : null],
        ["Total spent", wallet ? wallet.total_spent || 0 : null],
      ]}
    >
      <div className={styles.body}>
        <WalletCard payoutAccount={wallet?.payout_account} query={walletQuery} />
        <div className={styles.lists}>
          <Section title="Transaction history" query={transactionsQuery} failed="Your history didn't load.">
            <TransactionList transactions={transactions} />
          </Section>
        </div>
      </div>
    </Page>
  );
}

export default function WalletPage() {
  const { user, isLoading, signedOut, refetch } = useCurrentUser();
  const router = useRouter();
  const pathname = usePathname();

  // A refused session goes to the login page rather than an error.
  useEffect(() => {
    if (signedOut) router.replace(`/login?next=${encodeURIComponent(pathname)}`);
  }, [signedOut, router, pathname]);

  if (!user) {
    return (
      <Page intro="Your payout account and payment history.">
        <div className={account.body}>
          {isLoading || signedOut ? (
            <div className={account.loading}>
              <LogoLoader />
            </div>
          ) : (
            <JobLoadError title="Your wallet didn't load" onRetry={refetch}>
              Check your connection, then try again.
            </JobLoadError>
          )}
        </div>
      </Page>
    );
  }

  return user.role === "client" ? <ClientWallet /> : <MusicianWallet />;
}
