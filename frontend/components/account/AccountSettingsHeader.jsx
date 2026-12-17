"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { useCurrentUser } from "@/hooks/use-current-user";
import styles from "./account.module.css";

export default function AccountSettingsHeader() {
  const pathname = usePathname();
  const { user } = useCurrentUser();
  const isTalent = user?.role === "musician";

  const tabs = isTalent
    ? [
        { href: "/onboarding", label: "Profile" },
        { href: "/profile/portfolio", label: "Portfolio" },
        { href: "/profile/jobs", label: "My Jobs" },
        { href: "/profile/contracts", label: "Contracts" },
        { href: "/profile/bookings", label: "Bookings" },
      ]
    : [
        { href: "/profile", label: "Profile" },
        { href: "/profile/bookings", label: "Bookings" },
      ];

  return (
    <>
      {/* "/" auto-redirects an authenticated visitor to their real dashboard
          (talent → /jobs, client → /dashboard/client), so this is a
          reliable exit without duplicating that role logic here. */}
      <Link href="/" className={styles.back}>
        <ArrowLeft aria-hidden="true" />
        Back to dashboard
      </Link>

      <div className={styles.intro}>
        <h1>Account settings</h1>
        <p>Manage your details, portfolio, bookings, and job activity in one place.</p>
      </div>

      <nav aria-label="Account settings" className={styles.tabs}>
        {tabs.map((tab) => (
          <Link
            key={tab.href}
            href={tab.href}
            aria-current={pathname === tab.href ? "page" : undefined}
            className={pathname === tab.href ? styles.current : undefined}
          >
            {tab.label}
          </Link>
        ))}
      </nav>
    </>
  );
}
