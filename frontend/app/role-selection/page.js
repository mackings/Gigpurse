"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import Image from "next/image";
import { posterFont } from "@/lib/poster-font";
import styles from "./role-selection.module.css";

const roles = [
  {
    id: "client",
    side: styles.hire,
    title: "Hire",
    description: "Find and book performers for your weddings, parties and events.",
    action: "Sign up to hire",
  },
  {
    id: "musician",
    side: styles.play,
    title: "Talent",
    description: "Show what you can do, get discovered and book gigs.",
    action: "Sign up as Talent",
  },
  {
    // Not open yet: it can be picked to see what it is, but never continued.
    id: "organization",
    side: styles.organization,
    title: "Organization",
    description: "Recurring hiring plans with vetted talent.",
    action: "Coming soon",
    comingSoon: true,
  },
];

export default function RoleSelection() {
  const router = useRouter();
  const [selectedRole, setSelectedRole] = useState(null);
  const selected = roles.find((role) => role.id === selectedRole);
  const canContinue = Boolean(selected) && !selected.comingSoon;

  function handleContinue(e) {
    e.preventDefault();
    if (!canContinue) return;
    router.push(`/signup?role=${selectedRole}`);
  }

  return (
    <form
      className={`${styles.stage} ${posterFont.className}`}
      data-role={selectedRole ?? undefined}
      action="/signup"
      onSubmit={handleContinue}
    >
      {/* Full-size layers clipped along the same two slanted cuts. The first two
          hold the same mark in swapped colours, so moving the cut re-colours
          the G exactly where it crosses. The artwork is drawn as CSS masks so
          light and dark mode can each ink it in their own colours. */}
      <div className={`${styles.layer} ${styles.playLayer}`} aria-hidden="true">
        <span className={styles.mark} />
        <span className={`${styles.art} ${styles.performers}`} />
      </div>
      <div className={`${styles.layer} ${styles.hireLayer}`} aria-hidden="true">
        <span className={styles.mark} />
        <span className={`${styles.art} ${styles.crowd}`} />
      </div>
      <div className={`${styles.layer} ${styles.organizationLayer}`} aria-hidden="true">
        <span className={`${styles.art} ${styles.choir}`} />
      </div>

      <header className={styles.top}>
        <Link href="/" className={styles.brand}>
          <Image className={styles.onCream} src="/brand/gigpurse-wordmark-teal.webp" alt="GigPurse" width={1825} height={502} loading="eager" unoptimized />
          <Image className={styles.onDark} src="/brand/gigpurse-wordmark-white.webp" alt="GigPurse" width={1825} height={502} loading="eager" unoptimized />
        </Link>
        <Link href="/login" className={styles.login}>
          Log in
        </Link>
      </header>

      <main>
        <fieldset className={styles.sides}>
          <legend className={styles.question}>
            <h1>Which side of the stage are you on?</h1>
          </legend>
          {roles.map((role) => (
            <label key={role.id} className={`${styles.side} ${role.side}`}>
              <input
                type="radio"
                name="role"
                value={role.id}
                checked={selectedRole === role.id}
                onChange={() => setSelectedRole(role.id)}
                aria-describedby={`${role.id}-description`}
              />
              <span className={styles.word}>
                <span className={styles.wordText}>{role.title}</span>
                <span className={styles.slash} aria-hidden="true" />
              </span>
              <span className={styles.description} id={`${role.id}-description`}>
                {role.description}
              </span>
            </label>
          ))}
        </fieldset>

        <div className={styles.go}>
          <button type="submit" disabled={!canContinue}>
            {selected?.action ?? "Pick a side"}
          </button>
        </div>
      </main>
    </form>
  );
}
