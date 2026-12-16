"use client";

import { useRef } from "react";
import { useInView } from "framer-motion";
import { Search, Send, MessageCircle, PartyPopper, UserPlus, Radar, CalendarCheck, Wallet } from "lucide-react";
import styles from "./landing.module.css";

const clientSteps = [
  { icon: Search, title: "Browse talent", description: "Search through our curated list of verified talent by genre, instrument, or location." },
  { icon: Send, title: "Request booking", description: "Send a booking request with your event details, date, and budget." },
  { icon: MessageCircle, title: "Agree & pay", description: "Agree the price in chat, then pay it into escrow. The talent is paid when you release it." },
  { icon: PartyPopper, title: "Enjoy & review", description: "Have an amazing event and leave a review for the community." },
];

const talentSteps = [
  { icon: UserPlus, title: "Create profile", description: "Build your professional profile showcasing your skills, experience, and portfolio." },
  { icon: Radar, title: "Get discovered", description: "Appear in search results and get found by clients looking for your talent." },
  { icon: CalendarCheck, title: "Receive bookings", description: "Review booking requests and communicate with potential clients." },
  { icon: Wallet, title: "Get paid", description: "Complete gigs and receive payments securely through our platform." },
];

function StepList({ steps, title, className }) {
  return (
    <div className={`${styles.steps} ${className}`}>
      <h3>{title}</h3>
      <ol>
        {steps.map((step, index) => (
          <li key={step.title} style={{ "--i": index }}>
            <span className={styles.stepIcon} aria-hidden="true">
              <step.icon />
            </span>
            <div>
              <h4>{step.title}</h4>
              <p>{step.description}</p>
            </div>
          </li>
        ))}
      </ol>
    </div>
  );
}

export default function HowItWorks() {
  const ref = useRef(null);
  const inView = useInView(ref, { once: true, amount: 0.15 });

  return (
    <section ref={ref} className={styles.how} data-in-view={inView || undefined}>
      <div className={styles.howSeam} aria-hidden="true" />
      <div className={styles.howGrid}>
        <h2 className={styles.title}>How it works</h2>
        <p className={styles.howIntro}>
          Whether you&apos;re hiring talent or showcasing your skills, our platform makes it simple.
        </p>
        <StepList steps={clientSteps} title="For clients" className={styles.forClients} />
        <StepList steps={talentSteps} title="For talent" className={styles.forTalent} />
      </div>
    </section>
  );
}
