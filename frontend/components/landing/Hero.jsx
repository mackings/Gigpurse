import { ArrowUpRight, Star } from "lucide-react";
import SplitButton from "./SplitButton";
import styles from "./landing.module.css";

const stats = [
  { value: "500+", label: "Verified talent" },
  { value: "1,200+", label: "Bookings made" },
  { value: "4.9", label: "Average rating" },
];

export default function Hero() {
  return (
    <section className={styles.hero}>
      {/* Two full-size layers hold the same artwork in swapped colours. The top
          one is clipped along a straight line, so moving the line re-colours
          the G and the performers exactly where it crosses them. */}
      <div className={`${styles.heroLayer} ${styles.heroBack}`} aria-hidden="true">
        <span className={styles.heroMark} />
        <span className={styles.heroBand} />
      </div>
      <div className={`${styles.heroLayer} ${styles.heroFront}`} aria-hidden="true">
        <span className={styles.heroMark} />
        <span className={styles.heroBand} />
      </div>

      <div className={styles.heroCopy}>
        <p className={styles.tag}>
          <ArrowUpRight aria-hidden="true" />
          The #1 talent marketplace
        </p>

        <h1 className={styles.headline}>
          <span>Find the perfect</span> <span className={styles.slab}>musical talent</span> <span>for your event</span>
        </h1>

        <p className={styles.lede}>
          Connect with exceptional singers, instrumentalists, bands, and producers. Book verified talent for weddings,
          concerts, church events, and more.
        </p>

        <SplitButton talentLabel="Become a Talent" />

        <dl className={styles.stats}>
          {stats.map((stat) => (
            <div key={stat.label}>
              <dt>{stat.label}</dt>
              <dd>{stat.value}</dd>
            </div>
          ))}
        </dl>
      </div>

      <div className={styles.rating}>
        <div className={styles.initials} aria-hidden="true">
          {["JP", "AD", "KO"].map((initials) => (
            <span key={initials}>{initials}</span>
          ))}
        </div>
        <p>
          <Star aria-hidden="true" />
          <strong>4.9</strong> from 800+ bookings
        </p>
      </div>
    </section>
  );
}
