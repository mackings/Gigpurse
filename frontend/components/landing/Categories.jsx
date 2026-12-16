"use client";

import Link from "next/link";
import Image from "next/image";
import { useRef } from "react";
import { useInView } from "framer-motion";
import { Mic2, Guitar, Users, Music2, Headphones, Church, ArrowRight } from "lucide-react";
import styles from "./landing.module.css";

const categories = [
  { icon: Users, name: "Bands", description: "Full bands for any occasion — from wedding sets to full concert lineups", count: "50+", image: "/brand/photos/cat-bands.jpg", type: "band" },
  { icon: Mic2, name: "Vocalists", description: "Solo singers, choirs, backup vocals", count: "120+", image: "/brand/photos/cat-vocalists.jpg", type: "vocalist" },
  { icon: Guitar, name: "Instrumentalists", description: "Pianists, guitarists, drummers & more", count: "200+", image: "/brand/photos/cat-instrumentalists.jpg", type: "instrumentalist" },
  { icon: Church, name: "Church Talent", description: "Worship leaders & church bands", count: "80+", image: "/brand/photos/cat-church.jpg", type: "church_musician" },
  { icon: Music2, name: "Producers", description: "Music producers & composers", count: "40+", image: "/brand/photos/cat-producers.jpg", type: "producer" },
  { icon: Headphones, name: "DJs", description: "Professional DJs for events", count: "60+", image: "/brand/photos/cat-djs.jpg", type: "dj" },
];

export default function Categories() {
  const ref = useRef(null);
  const inView = useInView(ref, { once: true, amount: 0.15 });

  return (
    <section ref={ref} className={styles.categories} data-in-view={inView || undefined}>
      <div className={styles.categoriesHead}>
        <div>
          <h2 className={styles.title}>Explore categories</h2>
          <p>Find the perfect talent for your needs from our diverse categories.</p>
        </div>
        <Link href="/browse" className={styles.allLink}>
          View all talent
          <ArrowRight aria-hidden="true" />
        </Link>
      </div>

      <ul className={styles.wall}>
        {categories.map((category, index) => (
          <li key={category.name} style={{ "--i": index }}>
            <Link href={`/browse?talent_type=${category.type}`} className={styles.poster}>
              <Image
                src={category.image}
                alt=""
                fill
                sizes="(min-width: 960px) 45vw, 100vw"
                className={styles.posterPhoto}
              />
              <span className={styles.posterIcon} aria-hidden="true">
                <category.icon />
              </span>
              <div className={styles.posterText}>
                <span className={styles.posterCount}>{category.count}</span>
                <h3>{category.name}</h3>
                <p className={styles.posterDescription}>{category.description}</p>
              </div>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
