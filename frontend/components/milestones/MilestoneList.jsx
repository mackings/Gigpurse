"use client";

import { useState } from "react";
import { apiPost } from "@/lib/api";
import { usePricing } from "@/hooks/use-pricing";
import { Button } from "@/components/ui/button";
import StatusBadge from "@/components/ui/status-badge";
import MoneyTimeline, { milestoneTimeline } from "@/components/payments/MoneyTimeline";
import {
  AlertDialog,
  AlertDialogTrigger,
  AlertDialogContent,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogAction,
  AlertDialogCancel,
} from "@/components/ui/alert-dialog";
import { Lock, CheckCircle2, Check, X, RefreshCw, Loader2, Undo2, Ban, BellRing, ShieldAlert, Layers } from "lucide-react";
import { toast } from "sonner";
import { formatMoney } from "@/lib/utils";
import { openPaymentPopup } from "@/lib/payment-popup";
import { hireErrorMessage } from "@/lib/hire-payment";
import ReleaseCodeDialog from "@/components/milestones/ReleaseCodeDialog";
import MilestoneCounterModal from "@/components/milestones/MilestoneCounterModal";
import SplitStagesDialog from "@/components/milestones/SplitStagesDialog";

// What each status is called on the card.
const STATUS_LABEL = {
  proposed: "Proposed",
  accepted: "Awaiting payment",
  funded: "In escrow",
  releasing: "Paying out",
  released: "Paid out",
  refunding: "Refunding",
  refunded: "Refunded",
  disputed: "On hold",
  cancelled: "Cancelled",
  rejected: "Declined",
};

const STAGE_LABEL = { held: "In escrow", releasing: "On its way", released: "Paid out", failed: "Retrying", refunded: "Refunded" };
const STAGE_TONE = {
  held: "bg-muted text-muted-foreground",
  releasing: "bg-status-info/10 text-status-info",
  released: "bg-status-success/10 text-status-success",
  failed: "bg-status-warning/10 text-status-warning",
  refunded: "bg-muted text-muted-foreground",
};

// The stages of a payment, in the order they're released.
function StageList({ milestone }) {
  return (
    <ol className="rounded-xl border border-border divide-y divide-border">
      {milestone.stages.map((s, i) => (
        <li key={i} className="flex items-center justify-between gap-3 px-3 py-2.5">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="w-5 h-5 rounded-full bg-muted text-[11px] font-semibold flex items-center justify-center shrink-0 tabular-nums">{i + 1}</span>
            <span className="text-sm text-foreground break-words min-w-0">{s.title}</span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {s.status && <span className={`text-[11px] font-medium rounded-full px-2 py-0.5 ${STAGE_TONE[s.status] || STAGE_TONE.held}`}>{STAGE_LABEL[s.status] || s.status}</span>}
            <span className="text-sm font-semibold text-foreground tabular-nums">{formatMoney(s.amount)}</span>
          </div>
        </li>
      ))}
    </ol>
  );
}

// The next stage the client can release, or why they can't yet.
function nextStage(m) {
  const i = (m.stages || []).findIndex((s) => s.status !== "released");
  if (i < 0) return null;
  return { index: i, stage: m.stages[i], busy: m.stages[i].status === "releasing" || m.stages[i].status === "failed" };
}

// moneyNote says, in one sentence, where this payment's money is and what
// happens next, from the reader's side.
function moneyNote(m, { role, isProposer, isHire, isSettlement, talentShare, clientRate }) {
  const client = role === "client";
  const whose = client ? "the talent's" : "your";
  switch (m.status) {
    case "proposed":
      return isProposer
        ? "Waiting for them to accept, decline or counter it."
        : "They proposed this. Accept it, decline it, or counter with different terms.";
    case "accepted":
      if (isSettlement) {
        return client
          ? `A moderator ordered this payment. You pay ${formatMoney(m.amount)} with no GigPurse fee (PayPetal may add a processing fee at checkout), and it goes straight to the talent.`
          : `A moderator ordered this payment. You'll receive the full ${formatMoney(m.amount)} once the client pays.`;
      }
      if (m.stages?.length && !client) {
        return `Waiting for the client to pay. Don't start until it's in escrow. It's paid to you in ${m.stages.length} stages, ${formatMoney(talentShare)} in all.`;
      }
      return client
        ? `${isHire ? "Pay to confirm the hire. " : ""}${m.stages?.length ? `You'll release it in ${m.stages.length} stages. ` : ""}You pay ${formatMoney(m.amount * (1 + clientRate))} (the agreed price plus GigPurse's ${Math.round(clientRate * 100)}% fee). PayPetal may add a processing fee at checkout. It stays in escrow until you release it.`
        : `Waiting for the client to pay. Don't start until it's in escrow. You'll receive ${formatMoney(talentShare)} when it's released.`;
    case "funded":
      if (m.stages?.length) {
        const left = m.stages.filter((s) => s.status !== "released");
        const held = left.reduce((n, s) => n + (s.paid || 0), 0);
        if (left.length === 1) {
          return client
            ? `${formatMoney(held)} is held in escrow for the last stage. Release it when that part of the work is done; it goes straight to the talent's bank.`
            : `${formatMoney(held)} is held in escrow for you for the last stage. It's paid to your bank when the client releases it.`;
        }
        return client
          ? `${formatMoney(held)} is held in escrow across ${left.length} stages. Release each one when that part of the work is done; it goes straight to the talent's bank.`
          : `${formatMoney(held)} is held in escrow for you across ${left.length} stages. Each is paid to your bank when the client releases it.`;
      }
      return client
        ? `${formatMoney(talentShare)} is held in escrow. Release it when you're happy with the work; it goes straight to the talent's bank.${m.release_requested_at ? " The talent has asked you to release it." : ""}`
        : `${formatMoney(talentShare)} is held in escrow for you. It's paid to your bank when the client releases it.`;
    case "releasing":
      return `${formatMoney(talentShare)} is on its way to ${whose} bank.`;
    case "released":
      return `${formatMoney(talentShare)} was paid to ${whose} bank.`;
    case "refunding":
      return `The money is on its way back to ${client ? "your" : "the client's"} bank.`;
    case "refunded":
      return `Refunded to ${client ? "your" : "the client's"} bank.`;
    case "disputed":
      return "On hold while a moderator settles the dispute. Nobody can move this money until then.";
    case "rejected":
      return "Declined. No money was paid.";
    default:
      return "Cancelled. No money was paid.";
  }
}

export default function MilestoneList({
  milestones,
  role,
  currentUserId,
  onAccept,
  onReject,
  onWithdraw,
  onCounter,
  onFund,
  onRelease,
  onCancel,
  onRequestRelease,
  onRefresh,
}) {
  // Tracks "<milestoneId>:<action>" for whichever single button is mid-request,
  // so only that button shows a spinner — its siblings on the same card are
  // merely disabled (not spinning) to block a double-submit race.
  const [pendingKey, setPendingKey] = useState(null);
  const { talentRate, clientRate } = usePricing();

  if (!milestones.length) {
    return <p className="text-sm text-muted-foreground">No payments yet.</p>;
  }

  async function run(action, milestone, actionName, successMsg) {
    const key = `${milestone.id}:${actionName}`;
    setPendingKey(key);
    try {
      await action(milestone);
      toast.success(successMsg);
    } catch (err) {
      toast.error(err.message);
    } finally {
      setPendingKey(null);
    }
  }

  // Funding now means paying — open PayPetal's hosted checkout in a popup
  // rather than navigating away, so the client never actually leaves
  // GigPurse. The milestone doesn't flip to "funded" until that payment is
  // confirmed (see FinalizeFund, triggered by the webhook or the popup's own
  // poll) — once the popup closes, re-sync so the new status shows up
  // without the user needing to manually refresh.
  async function handleFund(milestone) {
    const key = `${milestone.id}:fund`;
    setPendingKey(key);
    try {
      const result = await onFund(milestone);
      if (result?.payment_url) {
        openPaymentPopup(result.payment_url, { onClose: () => onRefresh?.(milestone) });
        return;
      }
    } catch (err) {
      toast.error(hireErrorMessage(err, "pay"));
    } finally {
      setPendingKey(null);
    }
  }

  return (
    <div className="space-y-3">
      {milestones.map((m) => {
        const isProposer = m.proposed_by === currentUserId;
        const cardPending = pendingKey?.startsWith(`${m.id}:`);
        const isPending = (action) => pendingKey === `${m.id}:${action}`;
        const sendCode = () => apiPost("/milestones/release/code", { contract_id: m.contract_id, milestone_id: m.id });
        // A settlement a moderator ordered has no fee. (A disputed milestone
        // also has a dispute_id, but its own fee still applies.)
        const isSettlement = !!m.dispute_id && m.title === "Dispute settlement";
        // The first payment on a hire confirms it, so it can't be pulled on
        // its own: ending the contract calls the whole hire off.
        const isHire = !!m.confirms_hire;
        // Once it's paid, escrow_amount is exactly what's held for the talent.
        const talentShare = m.escrow_amount || (isSettlement ? m.amount : m.amount * (1 - talentRate));
        const timeline = milestoneTimeline(m.status);
        const quiet = ["cancelled", "rejected"].includes(m.status);
        return (
          <article
            key={m.id}
            className={`rounded-2xl border bg-card p-4 sm:p-5 space-y-4 transition-shadow duration-200 hover:shadow-md hover:shadow-black/5 ${
              m.status === "accepted" && role === "client" ? "border-primary/40" : "border-border"
            } ${quiet ? "opacity-70" : ""}`}
          >
            <header className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <h3 className="font-semibold text-foreground truncate">{m.title}</h3>
                  {isHire && (
                    <span className="text-[11px] font-medium rounded-full bg-primary/10 text-primary px-2 py-0.5">
                      {m.status === "accepted" ? "Confirms the hire" : "Hire payment"}
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-2 flex-wrap mt-1">
                  <StatusBadge status={m.status} label={STATUS_LABEL[m.status]} className="normal-case" />
                  {m.due_date && <span className="text-xs text-muted-foreground">Due {new Date(m.due_date).toLocaleDateString()}</span>}
                </div>
              </div>
              <div className="text-right shrink-0">
                <p className="text-xl font-bold text-foreground tabular-nums leading-tight">{formatMoney(m.amount)}</p>
                <p className="text-[11px] text-muted-foreground">agreed price</p>
              </div>
            </header>

            <MoneyTimeline {...timeline} />

            {m.stages?.length > 0 && <StageList milestone={m} />}

            <p className="text-sm text-muted-foreground leading-relaxed">
              {moneyNote(m, { role, isProposer, isHire, isSettlement, talentShare, clientRate })}
            </p>

            <footer className="flex items-center justify-end gap-2 flex-wrap empty:hidden">
              {m.status === "proposed" && !isProposer && (
                <>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={cardPending}
                    onClick={() => run(onReject, m, "reject", "Milestone rejected.")}
                    className="gap-1.5"
                  >
                    {isPending("reject") ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <X className="w-3.5 h-3.5" />}
                    Reject
                  </Button>
                  <MilestoneCounterModal
                    current={m}
                    onCounter={(terms) => onCounter(m, terms)}
                    trigger={
                      <Button size="sm" variant="outline" disabled={cardPending} className="gap-1.5">
                        <RefreshCw className="w-3.5 h-3.5" />
                        Counter-offer
                      </Button>
                    }
                  />
                  <Button size="sm" disabled={cardPending} onClick={() => run(onAccept, m, "accept", "Milestone accepted.")} className="gap-1.5">
                    {isPending("accept") ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
                    Accept
                  </Button>
                </>
              )}
              {m.status === "proposed" && isProposer && (
                <Button
                  size="sm"
                  variant="outline"
                  disabled={cardPending}
                  onClick={() => run(onWithdraw, m, "withdraw", "Milestone withdrawn.")}
                  className="gap-1.5"
                  title="Made a mistake? Withdraw it and send a corrected one."
                >
                  {isPending("withdraw") ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Undo2 className="w-3.5 h-3.5" />}
                  Withdraw
                </Button>
              )}
              {role === "client" && m.status === "accepted" && m.can_split && (
                <SplitStagesDialog
                  milestone={m}
                  onSaved={() => onRefresh?.(m)}
                  trigger={
                    <Button size="sm" variant="outline" disabled={cardPending} className="gap-1.5">
                      <Layers className="w-3.5 h-3.5" />
                      {m.stages?.length ? "Change stages" : "Split into stages"}
                    </Button>
                  }
                />
              )}
              {role === "client" && m.status === "accepted" && (
                <Button
                  size="sm"
                  disabled={cardPending}
                  onClick={() => handleFund(m)}
                  className="gap-1.5"
                >
                  {isPending("fund") ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Lock className="w-3.5 h-3.5" />}
                  {isHire ? "Pay to confirm hire" : "Pay into escrow"}
                </Button>
              )}
              {role === "client" && m.status === "funded" && m.stages?.length > 0 && (() => {
                const next = nextStage(m);
                if (!next) return null;
                if (next.busy) {
                  return <span className="text-xs font-medium text-status-info">Stage {next.index + 1} is on its way to the talent&apos;s bank</span>;
                }
                return (
                  <ReleaseCodeDialog
                    title={`Release stage ${next.index + 1} of ${m.stages.length}?`}
                    description={`${formatMoney(next.stage.paid)} for '${next.stage.title}' goes straight to the talent's bank account. GigPurse emails you a code to confirm it. This can't be undone, and once a stage is released the rest of this payment can't be refunded.`}
                    confirmLabel="Release stage"
                    successMessage={`Stage ${next.index + 1} released. It's on its way to the talent's bank.`}
                    onSendCode={() => apiPost("/milestones/stages/code", { contract_id: m.contract_id, milestone_id: m.id })}
                    onConfirm={async (code) => {
                      await apiPost("/milestones/stages/release", { contract_id: m.contract_id, milestone_id: m.id, code });
                      onRefresh?.(m);
                    }}
                    trigger={
                      <Button size="sm" disabled={cardPending} className="gap-1.5">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        Release stage {next.index + 1}
                      </Button>
                    }
                  />
                );
              })()}
              {role === "client" && m.status === "funded" && !(m.stages?.length > 0) && (
                <ReleaseCodeDialog
                  title="Release this payment?"
                  description={`${formatMoney(talentShare)} goes straight to the talent's bank account for '${m.title}'. GigPurse emails you a code to confirm it. This can't be undone.`}
                  confirmLabel="Release payment"
                  successMessage="Payment released. It's on its way to the talent's bank."
                  onSendCode={sendCode}
                  onConfirm={(code) => onRelease(m, code)}
                  trigger={
                    <Button size="sm" disabled={cardPending} className="gap-1.5">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      Release payment
                    </Button>
                  }
                />
              )}
              {role === "musician" && m.status === "funded" && !m.dispute_id && (
                <Button
                  size="sm"
                  variant="outline"
                  disabled={cardPending || !!m.release_requested_at}
                  onClick={() => run(onRequestRelease, m, "request-release", "Release requested. The client has been asked to confirm.")}
                  className="gap-1.5"
                  title={
                    m.release_requested_at
                      ? "Already requested. If the client doesn't respond, open a dispute."
                      : "Ask the client to release this payment"
                  }
                >
                  {isPending("request-release") ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <BellRing className="w-3.5 h-3.5" />}
                  {m.release_requested_at ? "Release requested" : "Request release"}
                </Button>
              )}
              {(m.status === "accepted" || m.status === "funded") && !m.dispute_id && !(isHire && m.status === "accepted") && (
                <AlertDialog>
                  <AlertDialogTrigger asChild>
                    <Button size="sm" variant="outline" disabled={cardPending} className="gap-1.5 text-muted-foreground hover:text-destructive">
                      <Ban className="w-3.5 h-3.5" />
                      Cancel
                    </Button>
                  </AlertDialogTrigger>
                  <AlertDialogContent>
                    <AlertDialogHeader>
                      <AlertDialogTitle>Cancel this milestone?</AlertDialogTitle>
                      <AlertDialogDescription>
                        {m.status === "funded"
                          ? `'${m.title}' is already funded — cancelling it opens a dispute instead of cancelling outright. A moderator will decide how the ${formatMoney(m.amount)} held in escrow gets settled.`
                          : `'${m.title}' hasn't been funded yet, so this cancels it outright — no dispute, just a notification to the other party.`}
                      </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                      <AlertDialogCancel>Never mind</AlertDialogCancel>
                      <AlertDialogAction
                        onClick={() =>
                          run(onCancel, m, "cancel", m.status === "funded" ? "Milestone cancelled — a dispute has been opened." : "Milestone cancelled.")
                        }
                        className="gap-1.5"
                      >
                        {m.status === "funded" ? "Cancel & open dispute" : "Cancel milestone"}
                      </AlertDialogAction>
                    </AlertDialogFooter>
                  </AlertDialogContent>
                </AlertDialog>
              )}
              {m.dispute_id && m.status === "disputed" && (
                <span className="text-xs font-medium text-status-critical flex items-center gap-1">
                  <ShieldAlert className="w-3.5 h-3.5" />
                  Pending dispute resolution
                </span>
              )}
            </footer>
          </article>
        );
      })}
    </div>
  );
}
