"use client";

import { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { apiGet } from "@/lib/api";
import { useCurrentUser } from "@/hooks/use-current-user";
import { useRealtime } from "@/lib/RealtimeProvider";
import { useMilestonesForContracts } from "@/hooks/use-milestones";
import { useUserInfo } from "@/hooks/use-user-info";
import { useUserStatus } from "@/hooks/use-user-status";
import PresenceDot from "@/components/ui/presence-dot";
import { formatMessageTime, formatDayDivider } from "@/lib/format-time";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import MilestoneList from "@/components/milestones/MilestoneList";
import CreateMilestonesModal from "@/components/milestones/CreateMilestonesModal";
import BookingRequestPanel from "@/components/booking/BookingRequestPanel";
import FirstMessageDialog from "@/components/chat/FirstMessageDialog";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetDescription } from "@/components/ui/sheet";
import { ArrowLeft, ChevronDown, ChevronUp, Info, Plus, Send } from "lucide-react";
import PendingApplicationsBar from "@/components/chat/PendingApplicationsBar";
import { LogoLoader } from "@/components/ui/logo-loader";

function MilestonePanel({ contractId, contractIds }) {
  const { user } = useCurrentUser();
  const [expanded, setExpanded] = useState(true);

  const { data: contracts } = useQuery({
    queryKey: ["contracts", "detail", contractId],
    queryFn: () => apiGet(`/contracts?id=${contractId}`),
    enabled: !!contractId,
  });
  const contract = Array.isArray(contracts) ? contracts[0] : contracts;
  const role = contract && user ? (user.id === contract.client_id ? "client" : "musician") : null;

  const { milestones, propose, accept, reject, withdraw, counter, fund, release, cancel, requestRelease, refresh } = useMilestonesForContracts(contractIds);
  // A new milestone has to be proposed against one specific contract —
  // default to whichever one is currently "primary" (active, or the only one).
  const proposeToContract = (items) => propose(contractId, items);

  if (!contractId || !contract || !user) return null;

  return (
    <div className="border-b border-border bg-muted/30">
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        className="w-full flex items-center justify-between px-4 py-2.5 text-sm font-medium text-foreground"
      >
        <span>Milestones {milestones.length > 0 && `(${milestones.length})`}</span>
        {expanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
      </button>
      {expanded && (
        <div className="px-4 pb-4 space-y-3">
          <div className="flex justify-end">
            <CreateMilestonesModal
              trigger={
                <Button size="sm" variant="outline" className="gap-1.5">
                  <Plus className="w-3.5 h-3.5" />
                  Add milestone
                </Button>
              }
              onCreate={proposeToContract}
            />
          </div>
          <MilestoneList
            milestones={milestones}
            role={role}
            currentUserId={user.id}
            onAccept={accept}
            onReject={reject}
            onWithdraw={withdraw}
            onCounter={counter}
            onFund={fund}
            onRelease={release}
            onCancel={cancel}
            onRequestRelease={requestRelease}
            onRefresh={(m) => refresh(m.contract_id)}
          />
        </div>
      )}
    </div>
  );
}

// Booking/milestone updates used to sit stacked directly above the message
// scroll area — fine when empty, but a long milestone history or offer
// negotiation would push the whole conversation down and eat the visible
// chat area. This is shared by the always-on desktop rail and the mobile
// Sheet so both stay in sync off the same markup.
function ConversationDetails({ otherUserId, contractId, contractIds, bookingId }) {
  return (
    <>
      <BookingRequestPanel otherUserId={otherUserId} bookingId={bookingId} />
      <MilestonePanel contractId={contractId} contractIds={contractIds} />
    </>
  );
}

export default function ChatWindow({ otherUserId, contractId, contractIds, bookingId, onBack }) {
  const { user } = useCurrentUser();
  const queryClient = useQueryClient();
  const { connected, sendChatMessage, pendingSendCount, clearUnreadForPartner } = useRealtime();
  const otherUser = useUserInfo(otherUserId);
  const otherUserLabel = otherUser?.name || (otherUserId ? `User ${otherUserId.slice(-6)}` : "");
  const otherUserStatus = useUserStatus(otherUserId);
  const [draft, setDraft] = useState("");
  const [showSafetyDialog, setShowSafetyDialog] = useState(false);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const bottomRef = useRef(null);

  // Shares a cache entry (and role derivation) with MilestonePanel below —
  // needed here too so a milestone-proposed system message can render as an
  // actual actionable card (accept/reject/counter) inline in the thread
  // instead of just pointing at the Booking & escrow panel.
  const { data: contracts } = useQuery({
    queryKey: ["contracts", "detail", contractId],
    queryFn: () => apiGet(`/contracts?id=${contractId}`),
    enabled: !!contractId,
  });
  const contract = Array.isArray(contracts) ? contracts[0] : contracts;
  const role = contract && user ? (user.id === contract.client_id ? "client" : "musician") : null;
  const { milestones, accept, reject, withdraw, counter, fund, release, cancel, requestRelease, refresh } = useMilestonesForContracts(contractIds);
  // Drives the mobile trigger button's label/state below (lg:hidden — on
  // desktop the milestone panel is an always-visible rail, so there's
  // nothing to point at) — "Booking & escrow" never told either side what
  // they were actually there to do. Each milestone status maps to exactly
  // one clear next step per role, checked in priority order: something I
  // need to act on outranks something merely informational, and a fresh
  // "funded" outranks the "awaiting" state it just replaced.
  const milestoneStatusBadge = (() => {
    const needsMyReview = milestones.some((m) => m.status === "proposed" && m.proposed_by !== user?.id);
    if (needsMyReview) return { label: "Review milestone", tone: "action" };
    const needsMyFunding = role === "client" && milestones.some((m) => m.status === "accepted");
    if (needsMyFunding) return { label: "Pay into escrow", tone: "action" };
    if (milestones.some((m) => m.status === "funded")) return { label: "In escrow", tone: "done" };
    if (milestones.some((m) => m.status === "releasing")) return { label: "Payment on its way", tone: "waiting" };
    if (milestones.some((m) => m.status === "refunding")) return { label: "Refund on its way", tone: "waiting" };
    if (role === "musician" && milestones.some((m) => m.status === "accepted")) return { label: "Awaiting payment", tone: "waiting" };
    if (milestones.some((m) => m.status === "proposed" && m.proposed_by === user?.id)) return { label: "Awaiting response", tone: "waiting" };
    return null;
  })();

  // The RealtimeProvider's shared socket appends live messages straight into
  // this query's cache (queryKey ["chat-history", otherUserId]), so this is
  // the single source of truth — no local socket, no local message state.
  //
  // A background refetch can land here too (e.g. RealtimeProvider re-syncs
  // on socket reconnect after the machine sleeps). Union it with whatever's
  // already cached instead of replacing outright — a refetch must only ever
  // be able to add messages, never drop ones already on screen, in case a
  // read races a replica/commit lag right after reconnecting.
  const { data: messages, isLoading } = useQuery({
    queryKey: ["chat-history", otherUserId],
    queryFn: async () => {
      const fresh = await apiGet(`/chats/history?user_id=${otherUserId}`);
      const cached = queryClient.getQueryData(["chat-history", otherUserId]) || [];
      const byId = new Map(cached.map((m) => [m.id, m]));
      for (const m of fresh) byId.set(m.id, m);
      return Array.from(byId.values()).sort((a, b) => new Date(a.timestamp) - new Date(b.timestamp));
    },
    enabled: !!otherUserId,
  });

  useEffect(() => {
    if (otherUserId) clearUnreadForPartner(otherUserId);
  }, [otherUserId, clearUnreadForPartner]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages?.length]);

  function actuallySend() {
    if (sendChatMessage(otherUserId, draft)) {
      setDraft("");
    }
  }

  function handleSend(e) {
    e.preventDefault();
    if (!draft.trim() || isLoading) return;
    // "First message to this contact" is just "no chat history exists yet" —
    // once one message goes out, history is non-empty and this never fires
    // again. Guard against both [] and a null/undefined response.
    if (!messages || messages.length === 0) {
      setShowSafetyDialog(true);
      return;
    }
    actuallySend();
  }

  if (!otherUserId) {
    return (
      <div className="hidden sm:flex flex-1 items-center justify-center text-muted-foreground bg-muted/20">
        Select a conversation to start messaging
      </div>
    );
  }

  let lastDay = null;

  return (
    <div className="flex-1 flex h-full min-w-0">
    <div className="flex-1 flex flex-col h-full bg-background min-w-0">
      <div className="p-3 sm:p-4 border-b border-border flex items-center gap-3 justify-between bg-background">
        <div className="flex items-center gap-3 min-w-0">
          <Button variant="ghost" size="icon" className="sm:hidden shrink-0 -ml-1" onClick={onBack}>
            <ArrowLeft className="w-5 h-5" />
          </Button>
          <div className="relative shrink-0">
            <div className="w-9 h-9 rounded-full bg-primary flex items-center justify-center text-primary-foreground text-xs font-semibold">
              {otherUserLabel.charAt(0).toUpperCase()}
            </div>
            <PresenceDot status={otherUserStatus} className="absolute -bottom-0.5 -right-0.5 bg-background rounded-full p-0.5" />
          </div>
          <h2 className="font-semibold text-foreground truncate">{otherUserLabel}</h2>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <Button
            variant="outline"
            size="sm"
            className={`lg:hidden gap-1.5 ${
              milestoneStatusBadge?.tone === "action"
                ? "border-primary text-primary"
                : milestoneStatusBadge?.tone === "done"
                  ? "border-violet-500 text-violet-600 dark:text-violet-400"
                  : ""
            }`}
            onClick={() => setDetailsOpen(true)}
          >
            {milestoneStatusBadge ? (
              <>
                <span
                  className={`w-1.5 h-1.5 rounded-full ${
                    milestoneStatusBadge.tone === "action"
                      ? "bg-primary animate-pulse"
                      : milestoneStatusBadge.tone === "done"
                        ? "bg-violet-500"
                        : "bg-muted-foreground"
                  }`}
                />
                {milestoneStatusBadge.label}
              </>
            ) : (
              <>
                <Info className="w-3.5 h-3.5" />
                Booking &amp; escrow
              </>
            )}
          </Button>
          <span className={`text-xs px-2 py-0.5 rounded-full ${connected ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400" : "bg-muted text-muted-foreground"}`}>
            {connected ? "Live" : pendingSendCount > 0 ? `Reconnecting — ${pendingSendCount} message${pendingSendCount > 1 ? "s" : ""} queued` : "Connecting..."}
          </span>
        </div>
      </div>

      <PendingApplicationsBar otherUserId={otherUserId} />

      <div className="flex-1 overflow-y-auto p-3 sm:p-4 space-y-1 bg-muted/10">
        {isLoading ? (
          <div className="flex justify-center py-12">
            <LogoLoader size="sm" />
          </div>
        ) : messages?.length ? (
          messages.map((msg, idx) => {
            const isMine = msg.sender_id === user?.id;
            const day = msg.timestamp ? new Date(msg.timestamp).toDateString() : null;
            const showDivider = day && day !== lastDay;
            lastDay = day;
            return (
              <div key={msg.id || idx}>
                {showDivider && (
                  <div className="flex justify-center my-3">
                    <span className="text-[11px] font-medium text-muted-foreground bg-muted px-2.5 py-1 rounded-full">
                      {formatDayDivider(msg.timestamp)}
                    </span>
                  </div>
                )}
                {msg.is_system ? (
                  msg.milestone_id && contractIds?.includes(msg.contract_id) && milestones.some((m) => m.id === msg.milestone_id) ? (
                    <div className="max-w-[92%] sm:max-w-[420px] mx-auto my-2">
                      <MilestoneList
                        milestones={milestones.filter((m) => m.id === msg.milestone_id)}
                        role={role}
                        currentUserId={user?.id}
                        onAccept={accept}
                        onReject={reject}
                        onWithdraw={withdraw}
                        onCounter={counter}
                        onFund={fund}
                        onRelease={release}
                        onCancel={cancel}
                        onRequestRelease={requestRelease}
                        onRefresh={(m) => refresh(m.contract_id)}
                      />
                    </div>
                  ) : (
                    <div className="flex justify-center my-2">
                      <span className="text-[11px] text-center max-w-[85%] text-muted-foreground bg-muted px-3 py-1.5 rounded-full">
                        {msg.content}
                      </span>
                    </div>
                  )
                ) : (
                  <div className={`flex ${isMine ? "justify-end" : "justify-start"} mb-1.5`}>
                    <div
                      className={`max-w-[78%] sm:max-w-[65%] rounded-2xl px-3.5 py-2 text-sm flex items-end gap-2 flex-wrap ${
                        isMine ? "bg-primary text-primary-foreground font-medium" : "bg-muted text-foreground"
                      }`}
                    >
                      <span className="break-words">{msg.content}</span>
                      <span className={`text-[10px] shrink-0 ml-auto ${isMine ? "text-primary-foreground/70" : "text-muted-foreground"}`}>
                        {formatMessageTime(msg.timestamp)}
                      </span>
                    </div>
                  </div>
                )}
              </div>
            );
          })
        ) : (
          <p className="text-center text-muted-foreground text-sm py-12">No messages yet. Say hello!</p>
        )}
        <div ref={bottomRef} />
      </div>

      {otherUserStatus === "disabled" ? (
        <div className="p-3 sm:p-4 border-t border-border text-sm text-center text-muted-foreground bg-muted/30">
          This account is currently disabled and can&apos;t receive messages.
        </div>
      ) : (
        <form onSubmit={handleSend} className="p-3 sm:p-4 border-t border-border flex gap-2 bg-background">
          <Input value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="Type a message..." className="rounded-full" />
          <Button type="submit" size="icon" className="shrink-0 rounded-full" disabled={isLoading}>
            <Send className="w-4 h-4" />
          </Button>
        </form>
      )}

      <FirstMessageDialog
        open={showSafetyDialog}
        onOpenChange={setShowSafetyDialog}
        onConfirm={actuallySend}
        recipientName={otherUserLabel}
      />
    </div>

    {/* Desktop: an always-on right rail so a long milestone/offer history
        scrolls on its own instead of pushing the chat down. Below lg,
        there's no room for a third column, so the same content moves into
        the "Booking & escrow" button's bottom sheet instead. */}
    <aside className="hidden lg:flex lg:flex-col w-80 shrink-0 border-l border-border overflow-y-auto bg-background">
      <ConversationDetails otherUserId={otherUserId} contractId={contractId} contractIds={contractIds} bookingId={bookingId} />
    </aside>

    <Sheet open={detailsOpen} onOpenChange={setDetailsOpen}>
      <SheetContent className="lg:hidden">
        <SheetHeader className="sr-only">
          <SheetTitle>Booking &amp; escrow</SheetTitle>
          <SheetDescription>Booking request and milestone details for this conversation</SheetDescription>
        </SheetHeader>
        <div className="overflow-y-auto">
          <ConversationDetails otherUserId={otherUserId} contractId={contractId} contractIds={contractIds} bookingId={bookingId} />
        </div>
      </SheetContent>
    </Sheet>
    </div>
  );
}
