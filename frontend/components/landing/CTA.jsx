"use client";

import { useRef } from "react";
import { useInView } from "framer-motion";
import { Sparkles } from "lucide-react";
import SplitButton from "./SplitButton";
import styles from "./landing.module.css";

export default function CTA() {
  const ref = useRef(null);
  const inView = useInView(ref, { once: true, amount: 0.5 });

  return (
    <section ref={ref} className={styles.cta} data-in-view={inView || undefined}>
      <span className={styles.ctaMark} aria-hidden="true" />
      <span className={styles.ctaCrowd} aria-hidden="true" />

      <div className={styles.ctaCopy}>
        <p className={styles.tag}>
          <Sparkles aria-hidden="true" />
          Join thousands of happy users
        </p>
        <h2 className={styles.title}>Ready to find your perfect match?</h2>
        <p className={styles.lede}>
          Whether you need to hire talent for your event or you&apos;re ready to showcase your own talent, our platform
          connects you with the right people.
        </p>
        <SplitButton talentLabel="Join as Talent" />
      </div>
    </section>
  );
}
