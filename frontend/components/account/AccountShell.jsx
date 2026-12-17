"use client";

import AccountSettingsHeader from "@/components/account/AccountSettingsHeader";
import { posterFont } from "@/lib/poster-font";
import styles from "./account.module.css";

// The frame around every account settings tab. /onboarding is a talent's Profile
// tab but not nested under /profile, so both routes' layouts use this.
export default function AccountShell({ children }) {
  return (
    <div className={`${styles.page} ${posterFont.className}`}>
      <header className={styles.hero}>
        <div className={styles.art} aria-hidden="true">
          <span className={styles.mark} />
          <span className={styles.performers} />
        </div>
        <AccountSettingsHeader />
      </header>
      <div className={styles.body}>{children}</div>
    </div>
  );
}

// For a tab whose Save sends everything on it: an empty form must never stand
// in for a profile that did not load, or saving would wipe the real one.
export function ProfileLoadFailed() {
  return (
    <div className={styles.failed}>
      <h2>We couldn&apos;t load your profile</h2>
      <p>Check your connection, then try again.</p>
      <button type="button" className={styles.save} onClick={() => window.location.reload()}>
        Try again
      </button>
    </div>
  );
}
