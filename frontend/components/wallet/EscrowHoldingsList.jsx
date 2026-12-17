"use client";

import { formatMoney } from "@/lib/utils";
import { apiPost } from "@/lib/api";
import ReleaseCodeDialog from "@/components/milestones/ReleaseCodeDialog";
import { popupClassName } from "@/components/wallet/WalletCard";
import { Flag, ShieldCheck } from "lucide-react";
import styles from "@/app/wallet/wallet.module.css";

const SCOPE_META = {
  milestone: { label: "Milestone", icon: Flag },
};

// Why a payment can't be refunded right now, if it can't.
function blockedBy(h) {
  if (h.moving) return { tone: "moving", text: h.moving === "refund" ? "Refund on its way" : "On its way to the talent" };
  if (h.disputed) return { tone: "disputed", text: "Under dispute" };
  if (h.refundable === false) return { text: "Part released" };
  return null;
}

export default function EscrowHoldingsList({ holdings, onRequestRefund }) {
  if (!holdings.length) {
    return <p className={styles.quiet}>Nothing held right now — money moves into escrow the moment you hire someone or fund a milestone.</p>;
  }

  return (
    <div>
      {holdings.map((h) => {
        const meta = SCOPE_META[h.scope_type] || { label: h.scope_type, icon: ShieldCheck };
        const Icon = meta.icon;
        const blocked = blockedBy(h);
        return (
          <div key={h.reference_id} className={`${styles.row} ${styles.holding}`}>
            <span className={styles.icon}>
              <Icon aria-hidden="true" />
            </span>
            <div>
              <p className={styles.name}>{h.title}</p>
              <p className={styles.about}>
                {meta.label}
                {h.counterparty_name && ` · with ${h.counterparty_name}`}
              </p>
            </div>
            <p className={styles.amount}>{formatMoney(h.amount)}</p>
            {blocked ? (
              <p className={styles.status} data-tone={blocked.tone}>
                {blocked.text}
              </p>
            ) : (
              <ReleaseCodeDialog
                dialogClassName={popupClassName}
                title="Request a refund?"
                description={`${formatMoney(h.refund_amount ?? h.amount)} for '${h.title}' goes back to the bank account saved on this page. GigPurse emails you a code to confirm it. PayPetal doesn't refund its own processing fee.`}
                confirmLabel="Request refund"
                successMessage={`Your refund for '${h.title}' is on its way to your bank.`}
                onSendCode={() => apiPost("/wallet/escrow/code", { reference_id: h.reference_id })}
                onConfirm={(code) => onRequestRefund(h.reference_id, code)}
                trigger={
                  <button type="button" className={styles.text}>
                    Refund
                  </button>
                }
              />
            )}
          </div>
        );
      })}
    </div>
  );
}
