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
import { formatMessageTime } from "@/lib/format-time";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import MilestoneList from "@/components/milestones/MilestoneList";
import CreateMilestonesModal from "@/components/milestones/CreateMilestonesModal";
import BookingRequestPanel from "@/components/booking/BookingRequestPanel";
import FirstMessageDialog from "@/components/chat/FirstMessageDialog";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetDescription } from "@/components/ui/sheet";
import { ArrowLeft, ChevronDown, ChevronUp, Send } from "lucide-react";
import OfferDock, { useOfferDock } from "@/components/chat/OfferDock";
import PendingApplicationsBar from "@/components/chat/PendingApplicationsBar";
import { LogoLoader } from "@/components/ui/logo-loader";
import { DayDivider, SystemNote } from "@/components/chat/thread";
import { popupClassName } from "@/components/chat/popup";
import { initials } from "@/lib/utils";
import { posterFont } from "@/lib/poster-font";
import account from "@/components/account/account.module.css";
import styles from "./chat.module.css";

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
    <section className={styles.section} data-closed={expanded ? undefined : ""}>
      <button type="button" onClick={() => setExpanded((v) => !v)} aria-expanded={expanded} className={styles.sectionHead}>
        <h3>Milestones {milestones.length > 0 && `(${milestones.length})`}</h3>
        {expanded ? <ChevronUp aria-hidden="true" /> : <ChevronDown aria-hidden="true" />}
      </button>
      {expanded && (
        <div className={styles.cards}>
          <MilestoneList
            dialogClassName={popupClassName}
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
          <CreateMilestonesModal dialogClassName={popupClassName} trigger={<Button>Add milestone</Button>} onCreate={proposeToContract} />
        </div>
      )}
    </section>
  );
}

// Booking/milestone updates used to sit stacked directly above the message
// scroll area — fine when empty, but a long milestone history or offer
// negotiation would push the whole conversation down and eat the visible
// chat area. This is shared by the always-on desktop rail and the mobile
// Sheet so both stay in sync off the same markup.
function ConversationDetails({ otherUserId, contractId, contractIds, bookingId }) {
  return (
    <div className={styles.sections}>
      <BookingRequestPanel otherUserId={otherUserId} bookingId={bookingId} />
      <MilestonePanel contractId={contractId} contractIds={contractIds} />
      <p className={`${styles.quiet} ${styles.none}`}>Nothing booked yet. Bookings and payments between you two show up here.</p>
    </div>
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
  const threadRef = useRef(null);
  const dockRef = useRef(null);
  const atBottom = useRef(true);
  const openedFor = useRef(null);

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
  // Drives the mobile trigger button's label/state below (hidden on
  // wide screens, where the milestone panel is an always-visible rail, so there's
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
  const { data: messages, isLoading, isError, refetch } = useQuery({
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
  }, [otherUserId, clearUnreadForPartner, messages?.length]);

  // The offers I can answer, one of which is always on the message box.
  const offers = milestones.filter((m) => m.status === "proposed" && m.proposed_by !== user?.id);
  const dock = useOfferDock(threadRef, dockRef, offers, messages);

  // A conversation opens at its newest message; after that, new ones glide in.
  useEffect(() => {
    if (!messages) return;
    const opened = openedFor.current === otherUserId;
    openedFor.current = otherUserId;
    atBottom.current = true;
    bottomRef.current?.scrollIntoView({ behavior: opened ? "smooth" : "auto", block: "nearest" });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [otherUserId, messages?.length]);

  // Payment cards and the offer on the message box arrive after the messages
  // and take up room: stay at the end, unless the reader has scrolled away.
  useEffect(() => {
    if (atBottom.current) bottomRef.current?.scrollIntoView({ block: "nearest" });
  }, [milestones.length, offers.length]);

  function handleScroll(e) {
    const { scrollHeight, scrollTop, clientHeight } = e.currentTarget;
    atBottom.current = scrollHeight - scrollTop - clientHeight < 40;
    dock.follow();
  }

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
      <div className={styles.blank}>
        <span aria-hidden="true" />
        <h2>Pick a conversation</h2>
        <p>Your messages, bookings and payments open here.</p>
      </div>
    );
  }

  let lastDay = null;
  // Every offer and counter-offer posts its own message about the same
  // milestone. Only the newest one draws the live card; the earlier ones stay
  // as a line of history, so one milestone never shows as several cards.
  const cardMessage = new Map((messages || []).filter((m) => m.milestone_id).map((m) => [m.milestone_id, m]));

  return (
    <div className={styles.chat}>
      <div className={styles.room}>
        <div className={`${styles.head} ${styles.chatHead}`}>
          <button type="button" className={styles.back} onClick={onBack} aria-label="Back to conversations">
            <ArrowLeft aria-hidden="true" />
          </button>
          <span className={styles.face}>
            {initials(otherUserLabel)}
            <PresenceDot status={otherUserStatus} className={styles.presence} />
          </span>
          <div className={styles.who}>
            <h2>{otherUserLabel}</h2>
            <p className={styles.live} data-on={connected ? "" : undefined}>
              {connected ? "Live" : pendingSendCount > 0 ? `Reconnecting — ${pendingSendCount} message${pendingSendCount > 1 ? "s" : ""} queued` : "Connecting..."}
            </p>
          </div>
          <button type="button" className={`${styles.headButton} ${styles.opener}`} data-tone={milestoneStatusBadge?.tone} onClick={() => setDetailsOpen(true)}>
            {milestoneStatusBadge?.label || "Booking & escrow"}
          </button>
        </div>

        <PendingApplicationsBar otherUserId={otherUserId} />

        <div ref={threadRef} className={styles.thread} onScroll={handleScroll}>
          {isLoading ? (
            <div className={styles.quiet}>
              <LogoLoader size="sm" />
            </div>
          ) : isError && !messages ? (
            <div className={styles.quiet} role="alert">
              <p>This conversation didn&apos;t load.</p>
              <button type="button" className={styles.link} onClick={() => refetch()}>
                Try again
              </button>
            </div>
          ) : messages?.length ? (
            messages.map((msg, idx) => {
              const day = msg.timestamp ? new Date(msg.timestamp).toDateString() : null;
              const showDivider = day && day !== lastDay;
              lastDay = day;
              return (
                <div key={msg.id || idx}>
                  {showDivider && <DayDivider timestamp={msg.timestamp} />}
                  {msg.is_system ? (
                    cardMessage.get(msg.milestone_id) === msg && contractIds?.includes(msg.contract_id) && milestones.some((m) => m.id === msg.milestone_id) ? (
                      <div className={`${styles.cards} ${styles.inline}`} data-offer={offers.some((m) => m.id === msg.milestone_id) ? msg.milestone_id : undefined}>
                        <MilestoneList
                          dialogClassName={popupClassName}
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
                      <SystemNote>{msg.content}</SystemNote>
                    )
                  ) : (
                    <div className={styles.message} data-mine={msg.sender_id === user?.id ? "" : undefined}>
                      <div className={styles.bubble}>
                        {msg.content}
                        <time>{formatMessageTime(msg.timestamp)}</time>
                      </div>
                    </div>
                  )}
                </div>
              );
            })
          ) : (
            <p className={styles.quiet}>No messages yet. Say hello!</p>
          )}
          <div ref={bottomRef} />
        </div>

        {otherUserStatus === "disabled" ? (
          <p className={styles.closed}>This account is currently disabled and can&apos;t receive messages.</p>
        ) : (
          <>
            {dock.offer && (
              <OfferDock
                ref={dockRef}
                offer={dock.offer}
                from={dock.from}
                count={offers.length}
                name={otherUserLabel}
                onHold={dock.hold}
                onAccept={accept}
                onReject={reject}
                onCounter={counter}
              />
            )}
            <form onSubmit={handleSend} className={styles.composer}>
              <Input value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="Type a message..." aria-label="Message" />
              <button type="submit" className={styles.send} disabled={isLoading} aria-label="Send">
                <Send aria-hidden="true" />
              </button>
            </form>
          </>
        )}

        <FirstMessageDialog open={showSafetyDialog} onOpenChange={setShowSafetyDialog} onConfirm={actuallySend} recipientName={otherUserLabel} />
      </div>

      {/* Wide screens: an always-on column, so a long milestone/offer history
          scrolls on its own instead of pushing the chat down. Below that
          there's no room for a third column, so the same content moves into
          the panel the header button opens. */}
      <aside className={styles.details}>
        <div className={styles.head}>
          <h2>Booking &amp; escrow</h2>
        </div>
        <ConversationDetails otherUserId={otherUserId} contractId={contractId} contractIds={contractIds} bookingId={bookingId} />
      </aside>

      <Sheet open={detailsOpen} onOpenChange={setDetailsOpen}>
        <SheetContent className={`${account.sheet} ${styles.sheet} ${posterFont.className}`}>
          <SheetHeader className="sr-only">
            <SheetTitle>Booking &amp; escrow</SheetTitle>
            <SheetDescription>Booking request and milestone details for this conversation</SheetDescription>
          </SheetHeader>
          <div className={styles.head} aria-hidden="true">
            <h2>Booking &amp; escrow</h2>
          </div>
          <ConversationDetails otherUserId={otherUserId} contractId={contractId} contractIds={contractIds} bookingId={bookingId} />
        </SheetContent>
      </Sheet>
    </div>
  );
}
