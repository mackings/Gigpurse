"use client";

import { Button } from "@/components/ui/button";
import { formatMoney } from "@/lib/utils";
import { apiPost } from "@/lib/api";
import ReleaseCodeDialog, { codeSender } from "@/components/milestones/ReleaseCodeDialog";
import { Flag, ShieldCheck, Undo2 } from "lucide-react";

const SCOPE_META = {
  milestone: { label: "Milestone", icon: Flag },
};

export default function EscrowHoldingsList({ holdings, onRequestRefund }) {
  if (!holdings.length) {
    return (
      <div className="text-center py-12 text-muted-foreground">
        <ShieldCheck className="w-8 h-8 mx-auto mb-2" />
        <p className="text-sm">Nothing currently in escrow.</p>
      </div>
    );
  }

  return (
    <div className="space-y-2">
      {holdings.map((h) => {
        const meta = SCOPE_META[h.scope_type] || { label: h.scope_type, icon: ShieldCheck };
        const Icon = meta.icon;
        return (
          <div
            key={h.reference_id}
            className="flex items-center justify-between gap-3 p-3 rounded-xl bg-muted/40 transition-all duration-200 hover:bg-muted hover:shadow-sm"
          >
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-9 h-9 rounded-lg flex items-center justify-center shrink-0 shadow-sm bg-violet-500">
                <Icon className="w-4 h-4 text-white" />
              </div>
              <div className="min-w-0">
                <p className="text-sm font-medium text-foreground truncate">{h.title}</p>
                <p className="text-xs text-muted-foreground truncate">
                  {meta.label}
                  {h.counterparty_name && ` · with ${h.counterparty_name}`}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-3 shrink-0">
              <p className="text-sm font-semibold text-foreground tabular-nums">{formatMoney(h.amount)}</p>
              {h.moving ? (
                <span className="text-xs font-medium text-sky-700 dark:text-sky-400">
                  {h.moving === "refund" ? "Refund on its way" : "On its way to the talent"}
                </span>
              ) : h.disputed ? (
                <span className="text-xs font-medium text-rose-600 dark:text-rose-400">Under dispute</span>
              ) : (
                <ReleaseCodeDialog
                  title="Request a refund?"
                  description={`${formatMoney(h.refund_amount ?? h.amount)} for '${h.title}' comes back to the bank account saved on this page. ${
                    h.provider === "trustcore" ? "PayPetal" : "GigPurse"
                  } sends it by bank transfer. ${codeSender(h.provider)} emails you a code to confirm. PayPetal doesn't refund its own checkout fee.`}
                  confirmLabel="Request refund"
                  successMessage={
                    h.provider === "trustcore"
                      ? `Your refund for '${h.title}' is on its way to your bank.`
                      : `Refund approved for '${h.title}'. GigPurse will send it to your bank.`
                  }
                  provider={h.provider}
                  onSendCode={() => apiPost("/wallet/escrow/code", { reference_id: h.reference_id })}
                  onConfirm={(code) => onRequestRefund(h.reference_id, code)}
                  trigger={
                    <Button size="sm" variant="outline" className="gap-1.5">
                      <Undo2 className="w-3.5 h-3.5" />
                      Refund
                    </Button>
                  }
                />
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}
