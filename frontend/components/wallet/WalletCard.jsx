"use client";

import { ShieldCheck, ShieldAlert } from "lucide-react";
import AddPayoutAccountModal from "@/components/wallet/AddPayoutAccountModal";
import { LogoLoader } from "@/components/ui/logo-loader";
import { posterFont } from "@/lib/poster-font";
import account from "@/components/account/account.module.css";
import styles from "@/app/wallet/wallet.module.css";

// Popups open outside the page, so they carry its look themselves.
export const popupClassName = `${account.dialog} ${styles.popup} ${posterFont.className}`;

// Replaces the old spendable-balance card — there's no reloadable balance
// with PayPetal, every payment is its own checkout and every payout goes
// straight to a bank account. This is "where does your money land," not
// "how much do you have."
export default function WalletCard({ payoutAccount, query, role = "musician" }) {
  const isClient = role === "client";
  const readyCopy = isClient ? "On file in case a dispute is ever resolved in your favor — a refund can only be paid back here." : "";
  const missingCopy = isClient
    ? "Required before you can post a gig — it's where a dispute refund would be paid back to."
    : "Add a bank account so clients can pay you and escrow can be released to you.";
  const change = (label) => (
    <AddPayoutAccountModal
      role={role}
      contentClassName={popupClassName}
      trigger={
        <button type="button" className={styles.text}>
          {label}
        </button>
      }
    />
  );

  return (
    <section className={styles.account}>
      <h2>Payout account</h2>
      {query.isLoading ? (
        <div className={styles.quiet}>
          <LogoLoader size="sm" />
        </div>
      ) : query.isError && !query.data ? (
        // Saying "no account yet" here could have someone add it twice.
        <div role="alert">
          <p>Your payout account didn&apos;t load.</p>
          <button type="button" className={styles.text} onClick={() => query.refetch()} disabled={query.isFetching}>
            {query.isFetching ? "Trying again..." : "Try again"}
          </button>
        </div>
      ) : payoutAccount ? (
        <>
          <p className={styles.state}>
            <ShieldCheck aria-hidden="true" />
            {isClient ? "On file" : "Ready to receive payouts"}
          </p>
          <div>
            <p className={styles.holder}>{payoutAccount.account_name}</p>
            <p>
              {payoutAccount.bank_name} &middot; ****{payoutAccount.account_number?.slice(-4)}
            </p>
          </div>
          {readyCopy && <p className={styles.soft}>{readyCopy}</p>}
          {change("Change account")}
        </>
      ) : (
        <>
          <p className={styles.state} data-missing="">
            <ShieldAlert aria-hidden="true" />
            No payout account yet
          </p>
          <p className={styles.soft}>{missingCopy}</p>
          {change("Add payout account")}
        </>
      )}
    </section>
  );
}
