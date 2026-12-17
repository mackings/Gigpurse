import { Fragment } from "react";
import { ArrowDownLeft, ArrowUpRight, Lock, Unlock, Receipt } from "lucide-react";
import { formatMoney } from "@/lib/utils";
import styles from "@/app/wallet/wallet.module.css";

const typeMeta = {
  deposit: { label: "Deposit", icon: ArrowDownLeft, sign: "+" },
  withdrawal: { label: "Withdrawal", icon: ArrowUpRight, sign: "-" },
  escrow_hold: { label: "Escrow funded", icon: Lock, sign: "-" },
  escrow_release: { label: "Escrow released", icon: Unlock, sign: "-" },
  payment_received: { label: "Payment received", icon: ArrowDownLeft, sign: "+" },
  refund: { label: "Refund received", icon: ArrowDownLeft, sign: "+" },
};

const monthOf = (tx) => new Date(tx.created_at).toLocaleDateString([], { month: "long", year: "numeric" });

export default function TransactionList({ transactions }) {
  if (!transactions.length) return <p className={styles.quiet}>No transactions yet.</p>;

  return (
    <div>
      {transactions.map((tx, i) => {
        const meta = typeMeta[tx.type] || { label: tx.type, icon: Receipt, sign: "" };
        const Icon = meta.icon;
        const month = monthOf(tx);
        return (
          <Fragment key={tx.id}>
            {(i === 0 || month !== monthOf(transactions[i - 1])) && <h3 className={styles.month}>{month}</h3>}
            <div className={styles.row}>
              <span className={styles.icon}>
                <Icon aria-hidden="true" />
              </span>
              <div>
                <p className={styles.name}>{meta.label}</p>
                <p className={styles.about}>{tx.description}</p>
              </div>
              <div className={styles.money}>
                <p className={styles.amount} data-in={meta.sign === "+" ? "" : undefined}>
                  {meta.sign}
                  {formatMoney(tx.amount)}
                </p>
                <p className={styles.about}>{new Date(tx.created_at).toLocaleDateString()}</p>
              </div>
            </div>
          </Fragment>
        );
      })}
    </div>
  );
}
