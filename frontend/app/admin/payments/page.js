"use client";

import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { apiGet } from "@/lib/api";
import StatusBadge from "@/components/ui/status-badge";
import { Banknote, AlertTriangle } from "lucide-react";
import { formatMoney } from "@/lib/utils";
import { LogoLoader } from "@/components/ui/logo-loader";

// Every client payment goes through PayPetal TrustCore: the client pays into
// escrow, and on release PayPetal sends the talent's share straight to their
// bank. Nothing here needs an admin to move money. This page is for watching:
// what's stuck and why, and where each payment is.

const STAGE = {
  awaiting_payment: { label: "Awaiting payment", status: "pending" },
  held: { label: "In escrow", status: "funded" },
  releasing: { label: "On its way to talent", status: "releasing" },
  released: { label: "Paid to talent", status: "released" },
  refunding: { label: "Refund on its way", status: "refunding" },
  refunded: { label: "Refunded", status: "refunded" },
};

function formatWhen(iso) {
  const d = new Date(iso);
  return d.toLocaleString([], { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
}

export default function AdminPayments() {
  const { data: attention } = useQuery({
    queryKey: ["admin-escrow-attention"],
    queryFn: () => apiGet("/admin/escrow/attention"),
    refetchInterval: 30000,
  });
  const { data: payments, isLoading } = useQuery({
    queryKey: ["admin-escrow-payments"],
    queryFn: () => apiGet("/admin/escrow/payments?limit=100"),
    refetchInterval: 30000,
  });

  const settled = (payments || []).filter((p) => p.stage === "released");
  const totals = settled.reduce(
    (t, p) => ({ talent: t.talent + p.talent_amount, gigpurse: t.gigpurse + p.gigpurse_fee }),
    { talent: 0, gigpurse: 0 }
  );

  return (
    <div className="space-y-4">
      <div className="p-4 rounded-xl border border-border bg-card text-sm text-muted-foreground">
        Clients pay into PayPetal escrow, and on release PayPetal sends the talent&apos;s share straight to their bank. Failed
        transfers are retried automatically. You only need to step in for payments marked &ldquo;Needs checking&rdquo;.
      </div>

      {attention?.length > 0 && (
        <div className="p-4 rounded-xl border border-border bg-card space-y-3">
          <p className="font-medium text-foreground">Payments that haven&apos;t gone through yet</p>
          {attention.map((item) => (
            <div key={item.reference_id} className="flex items-start justify-between gap-4 flex-wrap border-t border-border pt-3">
              <div className="min-w-0">
                <p className="text-sm font-medium text-foreground">
                  {item.title || "Milestone"}{" "}
                  <span className="text-xs font-normal text-muted-foreground">
                    {item.intent === "refund" ? "Refund to client" : item.intent === "release" ? "Payment to talent" : "Not moving"} ·{" "}
                    {item.reference_id}
                  </span>
                </p>
                <p
                  className={`text-xs mt-1 flex items-start gap-1 ${
                    item.held ? "text-rose-700 dark:text-rose-400" : "text-amber-700 dark:text-amber-400"
                  }`}
                >
                  <AlertTriangle className="w-3.5 h-3.5 mt-px shrink-0" />
                  <span>
                    {item.held && "Needs checking: "}
                    {item.error}
                    {!item.held && item.retry_at && ` Next try ${formatWhen(item.retry_at)}.`}
                  </span>
                </p>
              </div>
              <p className="font-semibold text-foreground tabular-nums">{formatMoney(item.amount, { decimals: 2 })}</p>
            </div>
          ))}
        </div>
      )}

      {settled.length > 0 && (
        <div className="grid grid-cols-2 gap-3">
          <div className="p-4 rounded-xl border border-border bg-card">
            <p className="text-xs uppercase tracking-wide text-muted-foreground">Paid to talent</p>
            <p className="text-lg font-semibold text-foreground tabular-nums">{formatMoney(totals.talent, { decimals: 2 })}</p>
          </div>
          <div className="p-4 rounded-xl border border-border bg-card">
            <p className="text-xs uppercase tracking-wide text-muted-foreground">GigPurse earned</p>
            <p className="text-lg font-semibold text-foreground tabular-nums">{formatMoney(totals.gigpurse, { decimals: 2 })}</p>
          </div>
        </div>
      )}

      {isLoading ? (
        <div className="py-16 flex justify-center">
          <LogoLoader size="sm" />
        </div>
      ) : !payments?.length ? (
        <div className="text-center py-16 text-muted-foreground">
          <Banknote className="w-8 h-8 mx-auto mb-2" />
          <p className="text-sm">No payments yet.</p>
        </div>
      ) : (
        <div className="space-y-2">
          {payments.map((p) => {
            const stage = STAGE[p.stage] || { label: p.stage, status: p.stage };
            return (
              <div key={p.reference_id} className="p-4 rounded-xl border border-border bg-card flex items-start justify-between gap-4 flex-wrap">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <Link href={`/contracts/${p.contract_id}`} className="font-medium text-foreground hover:underline truncate">
                      {p.title || "Milestone"}
                    </Link>
                    <StatusBadge
                      status={p.needs_checking ? "disputed" : stage.status}
                      label={p.needs_checking ? "Needs checking" : stage.label}
                      className="normal-case"
                    />
                  </div>
                  <p className="text-sm text-muted-foreground mt-0.5">
                    {p.client_name || "Client"} → {p.talent_name || "Talent"} · {formatWhen(p.created_at)}
                  </p>
                  <p className="text-xs text-muted-foreground mt-1 tabular-nums">
                    Talent {formatMoney(p.talent_amount, { decimals: 2 })} · GigPurse {formatMoney(p.gigpurse_fee, { decimals: 2 })}
                    {p.paypetal_fee > 0 && ` · PayPetal ${formatMoney(p.paypetal_fee, { decimals: 2 })} (from the talent's share)`}
                    {" · "}
                    {p.reference_id}
                  </p>
                  {p.problem && <p className="text-xs text-amber-700 dark:text-amber-400 mt-1">{p.problem}</p>}
                </div>
                <div className="text-right shrink-0">
                  <p className="font-semibold text-foreground tabular-nums">{formatMoney(p.client_paid, { decimals: 2 })}</p>
                  <p className="text-xs text-muted-foreground">client paid</p>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
