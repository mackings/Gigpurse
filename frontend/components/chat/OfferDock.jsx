"use client";

import { useState } from "react";
import OfferButtons from "@/components/milestones/OfferButtons";
import { popupClassName } from "@/components/chat/popup";
import { formatMoney } from "@/lib/utils";
import styles from "./chat.module.css";

// Which offer sits on the message box. Offers the reader can answer are cards
// in the thread, marked data-offer. Scrolling up, a card that leaves through
// the bottom of the thread lands on the message box; scrolling down, it goes
// back into the thread and the next one takes over. With none below, it's the
// latest.
export function useOfferDock(threadRef, dockRef, offers, messages) {
  const [docked, setDocked] = useState({ id: null, from: "below" });
  const waiting = new Map(offers.map((m) => [m.id, m]));
  const inThread = [...new Set((messages || []).map((m) => m.milestone_id).reverse())].filter((id) => waiting.has(id));
  const latest = waiting.get(inThread[0]) || offers.at(-1);

  function follow() {
    const thread = threadRef.current;
    // Someone is typing a counter-offer to the one that's there: leave it.
    if (!thread || dockRef.current?.querySelector('[data-state="open"]')) return;
    const edge = thread.getBoundingClientRect().bottom + 1;
    const passed = [...thread.querySelectorAll("[data-offer]")].find((card) => card.getBoundingClientRect().bottom > edge);
    const id = passed?.dataset.offer || null;
    setDocked((now) => {
      if (now.id === id) return now;
      const place = (x) => (x ? inThread.indexOf(x) : 0);
      return { id, from: place(id) > place(now.id) ? "above" : "below" };
    });
  }

  return {
    offer: waiting.get(docked.id) || latest,
    from: docked.from,
    follow,
    hold: (id) => setDocked((now) => ({ ...now, id })),
  };
}

export default function OfferDock({ ref, offer, from, count, name, onHold, ...actions }) {
  return (
    <section ref={ref} className={styles.dock} aria-label="Offer waiting for your answer" onClickCapture={() => onHold(offer.id)}>
      <div key={offer.id} data-from={from}>
        <div className={styles.dockText}>
          <h3>{offer.title}</h3>
          <p>
            {name} proposed this{offer.due_date && `, due ${new Date(offer.due_date).toLocaleDateString()}`}.{count > 1 && ` ${count} offers waiting.`}
          </p>
        </div>
        <p className={styles.price}>{formatMoney(offer.amount)}</p>
        <div className={styles.buttons}>
          <OfferButtons milestone={offer} dialogClassName={popupClassName} {...actions} />
        </div>
      </div>
    </section>
  );
}
