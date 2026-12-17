"use client";

import { useState } from "react";
import Link from "next/link";
import { useQueryClient } from "@tanstack/react-query";
import { useCurrentUser } from "@/hooks/use-current-user";
import { useUserInfo } from "@/hooks/use-user-info";
import { useDirectHires, useDirectHire } from "@/hooks/use-direct-hire";
import { Button } from "@/components/ui/button";
import StatusBadge from "@/components/ui/status-badge";
import CounterOfferModal from "@/components/booking/CounterOfferModal";
import BookingModal from "@/components/booking/BookingModal";
import { formatMoney } from "@/lib/utils";
import { payWithPopup } from "@/lib/payment-popup";
import { hirePaymentURL, hireErrorMessage } from "@/lib/hire-payment";
import { ChevronDown, ChevronUp, MapPin, Calendar, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { popupClassName } from "@/components/chat/popup";
import lists from "@/app/profile/tabs.module.css";
import styles from "@/components/chat/chat.module.css";

function formatEventDate(iso) {
  if (!iso) return null;
  return new Date(iso).toLocaleString([], { dateStyle: "medium", timeStyle: "short" });
}

export default function BookingRequestPanel({ otherUserId, bookingId }) {
  const { user } = useCurrentUser();
  const otherUser = useUserInfo(otherUserId);
  const queryClient = useQueryClient();
  const [expanded, setExpanded] = useState(true);
  const [pendingAction, setPendingAction] = useState(null);

  // Resolve which booking to show: an explicit id from the URL (arrived via
  // notification), or the latest pending one between us and this chat
  // partner (organically opened chat that happens to have one).
  const { requests } = useDirectHires();
  const resolvedId =
    bookingId ||
    requests.find((r) => (r.client_id === otherUserId || r.musician_id === otherUserId) && r.status === "pending")?.id;

  const { request, accept, decline, counter } = useDirectHire(resolvedId);

  // No pending booking with this partner yet — only a client can kick one
  // off (from right here, or from a talent profile page); talent can only
  // respond to a booking a client sends, not originate one.
  if (!resolvedId || !request) {
    if (!otherUserId) return null;
    if (user?.role !== "client") return null;
    return (
      <section className={styles.section}>
        <div className={styles.sectionHead}>
          <h3>Booking</h3>
        </div>
        <div className={styles.card}>
          <p>No active booking with {otherUser?.name || "this user"}.</p>
          <div className={styles.buttons}>
            <BookingModal
              targetUserId={otherUserId}
              targetName={otherUser?.name || "them"}
              contentClassName={popupClassName}
              onSent={() => queryClient.invalidateQueries({ queryKey: ["direct-hires"] })}
              trigger={<Button>Propose a booking</Button>}
            />
          </div>
        </div>
      </section>
    );
  }
  if (!user) return null;

  const isProposer = request.proposed_by === user.id;
  const isClient = user.id === request.client_id;

  // The client accepting a counter-offer goes straight to paying it; the
  // talent accepting leaves the client to pay.
  async function acceptBooking() {
    setPendingAction("accept");
    let stage = "hire";
    try {
      if (!isClient) {
        await accept();
        toast.success("Booking accepted. We've asked the client to pay, and we'll tell you when it's in escrow.");
        return;
      }
      await payWithPopup(
        async () => {
          const accepted = await accept();
          stage = "pay";
          return hirePaymentURL(accepted.contract_id);
        },
        { onClose: () => queryClient.invalidateQueries({ queryKey: ["direct-hires"] }) }
      );
    } catch (err) {
      toast.error(hireErrorMessage(err, stage));
    } finally {
      setPendingAction(null);
    }
  }
  const canRespond = request.status === "pending" && !isProposer;

  async function run(action, name, successMsg) {
    setPendingAction(name);
    try {
      await action();
      toast.success(successMsg);
    } catch (err) {
      toast.error(err.message);
    } finally {
      setPendingAction(null);
    }
  }

  return (
    <section className={styles.section} data-closed={expanded ? undefined : ""}>
      <button type="button" onClick={() => setExpanded((v) => !v)} aria-expanded={expanded} className={styles.sectionHead}>
        <h3>Booking request</h3>
        <span className={lists.tags}>
          <StatusBadge status={request.status} className="rounded-none" />
        </span>
        {expanded ? <ChevronUp aria-hidden="true" /> : <ChevronDown aria-hidden="true" />}
      </button>
      {expanded && (
        <article className={styles.card}>
          <div className={styles.cardTop}>
            <h4>{request.title}</h4>
            <p className={styles.price}>{formatMoney(request.price)}</p>
          </div>
          {request.description && <p>{request.description}</p>}
          {(request.location || request.event_date) && (
            <ul className={styles.facts}>
              {request.location && (
                <li>
                  <MapPin aria-hidden="true" />
                  {request.location}
                </li>
              )}
              {request.event_date && (
                <li>
                  <Calendar aria-hidden="true" />
                  {formatEventDate(request.event_date)}
                </li>
              )}
            </ul>
          )}
          {request.history?.length > 1 && (
            <div className={styles.history}>
              <h4>Offer history</h4>
              {request.history.map((entry, idx) => (
                <p key={idx}>
                  {entry.proposed_by === user.id ? "You" : "They"} offered {formatMoney(entry.price)}
                </p>
              ))}
            </div>
          )}
          {request.status === "pending" && (
            <p>
              {isProposer
                ? "Waiting for their response."
                : isClient
                  ? "They made this offer. Accepting takes you to payment; the money stays in escrow until you release it."
                  : "They made this offer. Once you accept, the client pays into escrow before you start."}
            </p>
          )}
          {request.status === "accepted" && request.contract_id && (
            <Link href={`/contracts/${request.contract_id}`} className={styles.link}>
              {isClient ? "View contract and payment" : "View contract"}
            </Link>
          )}
          {canRespond && (
            <div className={styles.buttons}>
              <Button variant="outline" disabled={!!pendingAction} onClick={() => run(decline, "decline", "Booking declined.")}>
                {pendingAction === "decline" && <Loader2 className="animate-spin" />}
                Decline
              </Button>
              <CounterOfferModal
                current={request}
                dialogClassName={popupClassName}
                onCounter={(terms) => counter(terms)}
                trigger={
                  <Button variant="outline" disabled={!!pendingAction}>
                    Counter-offer
                  </Button>
                }
              />
              <Button disabled={!!pendingAction} onClick={acceptBooking}>
                {pendingAction === "accept" && <Loader2 className="animate-spin" />}
                {isClient ? "Accept & pay" : "Accept"}
              </Button>
            </div>
          )}
        </article>
      )}
    </section>
  );
}
