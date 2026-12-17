"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, usePathname, useSearchParams } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { useTheme } from "next-themes";
import { useRealtime } from "@/lib/RealtimeProvider";
import { signOut } from "@/lib/client-session";
import { isJobBoardRoute } from "@/lib/job-routes";
import RailAlerts from "@/components/RailAlerts";
import { initials } from "@/lib/utils";
import { posterFont } from "@/lib/poster-font";
import {
  Briefcase,
  CalendarCheck,
  ChevronDown,
  CircleHelp,
  LifeBuoy,
  Mail,
  ClipboardList,
  FolderOpen,
  Handshake,
  LayoutDashboard,
  LogOut,
  MessageCircle,
  Moon,
  Plus,
  Search,
  ShieldAlert,
  Sun,
  Tag,
  UserCog,
  Wallet,
} from "lucide-react";
import styles from "./SideRail.module.css";

// Where each signed-in account goes, as a rail of icons down the left on
// wider screens. Hovering (or tabbing onto) an item opens its quick menu.
// Phones keep the top bar and its menu. A menu entry with `sub` has an arrow
// that lists its parts, each a link straight to it.
const DASH = "/dashboard/client";
const dashView = (show, filter) => `${DASH}?show=${show}${filter ? `&filter=${filter}` : ""}`;

function railItems(isTalent, unread) {
  const work = (p) => ["/profile/contracts", "/profile/bookings", "/disputes"].some((x) => p.startsWith(x)) || p.startsWith("/contracts");
  const messages = { label: "Messages", href: "/messages", icon: MessageCircle, badge: unread, match: (p) => p.startsWith("/messages") };
  const wallet = { label: "Wallet", href: "/wallet", icon: Wallet, match: (p) => p.startsWith("/wallet") };
  if (isTalent) {
    return [
      {
        label: "Find Gigs",
        href: "/jobs",
        icon: Briefcase,
        match: isJobBoardRoute,
        menu: [
          { label: "Best matches", href: "/jobs" },
          { label: "Most recent", href: "/jobs?tab=recent" },
          { label: "Saved jobs", href: "/jobs?tab=saved" },
          { label: "Invites", href: "/jobs?tab=invites" },
          { label: "Proposals", href: "/jobs?tab=proposals" },
        ],
      },
      {
        label: "My Work",
        href: "/profile/contracts",
        icon: ClipboardList,
        match: work,
        menu: [
          { label: "Contracts", href: "/profile/contracts", icon: Handshake },
          { label: "Bookings", href: "/profile/bookings", icon: CalendarCheck },
          { label: "Disputes", href: "/disputes", icon: ShieldAlert },
        ],
      },
      messages,
      wallet,
      { label: "Browse Talent", href: "/browse", icon: Search, match: (p) => p === "/browse" || p.startsWith("/talent/") },
    ];
  }
  return [
    {
      label: "Dashboard",
      href: DASH,
      icon: LayoutDashboard,
      match: (p, show) => (p === DASH && show !== "bookings") || p === "/jobs/post",
      menu: [
        {
          label: "Overview",
          href: DASH,
          icon: LayoutDashboard,
          sub: [
            { label: "Jobs posted", href: DASH },
            { label: "Bookings", href: dashView("bookings") },
            { label: "Active contracts", href: dashView("active") },
            { label: "Completed", href: dashView("completed") },
          ],
        },
        { label: "Post a gig", href: "/jobs/post", icon: Plus },
      ],
    },
    { label: "Browse Talent", href: "/browse", icon: Search, match: (p) => p === "/browse" || p.startsWith("/talent/") },
    {
      label: "Bookings",
      href: dashView("bookings"),
      icon: CalendarCheck,
      match: (p, show) => (p === DASH && show === "bookings") || p.startsWith("/contracts"),
      menu: [
        {
          label: "Bookings",
          href: dashView("bookings"),
          icon: CalendarCheck,
          sub: [
            { label: "Active", href: dashView("bookings", "active") },
            { label: "Pending", href: dashView("bookings", "pending") },
            { label: "Completed", href: dashView("bookings", "completed") },
            { label: "Requests", href: dashView("bookings", "requests") },
          ],
        },
      ],
    },
    messages,
    wallet,
  ];
}

// Help, under Alerts. Contact us and Support have no page of their own yet:
// point these at them once they exist (the footer's links are "#" too).
const CONTACT_HREF = "#";
const SUPPORT_HREF = "#";
const helpItems = [
  { label: "Disputes", href: "/disputes", icon: ShieldAlert },
  { label: "Contact us", href: CONTACT_HREF, icon: Mail },
  { label: "Support", href: SUPPORT_HREF, icon: LifeBuoy },
];

function MenuEntry({ entry, isHere }) {
  const [open, setOpen] = useState(() => entry.sub?.some(isHere) && !isHere(entry));
  const link = (
    <Link href={entry.href} aria-current={isHere(entry) ? "page" : undefined}>
      {entry.icon && <entry.icon aria-hidden="true" />}
      {entry.label}
    </Link>
  );
  if (!entry.sub) return <li>{link}</li>;
  return (
    <li>
      <div className={styles.withSub}>
        {link}
        <button type="button" className={styles.expand} aria-expanded={open} aria-label={`${open ? "Hide" : "Show"} ${entry.label} options`} onClick={() => setOpen(!open)}>
          <ChevronDown aria-hidden="true" />
        </button>
      </div>
      {open && (
        <ul className={styles.sub}>
          {entry.sub.map((m) => (
            <li key={m.href}>
              <Link href={m.href} aria-current={isHere(m) ? "page" : undefined}>
                {m.label}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}

function Flyout({ label, items, isHere, children, footer, up }) {
  return (
    <div className={`${styles.flyout} ${up ? styles.up : ""}`} role="group" aria-label={label}>
      {children}
      {items?.length > 0 && (
        <ul>
          {items.map((m) => (
            <MenuEntry key={m.href + m.label} entry={m} isHere={isHere} />
          ))}
        </ul>
      )}
      {footer}
    </div>
  );
}

export default function SideRail({ user }) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const router = useRouter();
  const queryClient = useQueryClient();
  const { resolvedTheme, setTheme } = useTheme();
  const { unreadMessageCount } = useRealtime();
  const railRef = useRef(null);

  const isTalent = user.role === "musician";
  const home = isTalent ? "/jobs" : "/dashboard/client";
  const profileHref = isTalent ? "/onboarding" : "/profile";
  const items = railItems(isTalent, unreadMessageCount);
  // The page and the part of it showing, written the way menu links are.
  const query = new URLSearchParams();
  for (const key of ["show", "filter", "tab"]) if (searchParams.get(key)) query.set(key, searchParams.get(key));
  const current = query.size ? `${pathname}?${query}` : pathname;
  const isHere = (m) => m.href === current;

  // A menu opened by keyboard stays open while focus is in it; moving to a
  // new page closes it.
  useEffect(() => {
    const active = document.activeElement;
    if (railRef.current?.contains(active)) active.blur();
  }, [current]);

  function onKeyDown(e) {
    if (e.key !== "Escape") return;
    const item = e.target.closest(`.${styles.item}`);
    item?.querySelector(`.${styles.link}`)?.focus();
    item?.setAttribute("data-closed", "");
  }

  async function logOut() {
    await signOut(queryClient);
    router.push("/");
  }

  const isDark = resolvedTheme === "dark";
  const role = isTalent ? "Talent" : "Client";

  return (
    <aside ref={railRef} className={`${styles.rail} ${posterFont.className}`} aria-label="Main menu" onKeyDown={onKeyDown}>
      <Link href={home} className={styles.logo} aria-label="GigPurse home">
        <span aria-hidden="true" />
      </Link>

      <nav aria-label="Pages">
        <ul className={styles.items}>
          {items.map((item) => {
            const here = item.match(pathname, searchParams.get("show"));
            return (
              <li key={item.label} className={styles.item} onMouseLeave={(e) => e.currentTarget.removeAttribute("data-closed")}>
                <Link href={item.href} className={styles.link} aria-current={here ? "page" : undefined}>
                  <span className={styles.icon}>
                    <item.icon aria-hidden="true" />
                    {item.badge > 0 && (
                      <span className={styles.badge} aria-label={`${item.badge} unread`}>
                        {item.badge > 9 ? "9+" : item.badge}
                      </span>
                    )}
                  </span>
                  {item.label}
                </Link>
                {item.menu && <Flyout label={item.label} items={item.menu} isHere={isHere} />}
              </li>
            );
          })}
        </ul>
      </nav>

      <div className={styles.bottom}>
        <div className={`${styles.item} ${styles.account}`} onMouseLeave={(e) => e.currentTarget.removeAttribute("data-closed")}>
          <Link
            href={profileHref}
            className={`${styles.link} ${styles.me}`}
            aria-label={`Your account: ${user.name}`}
            aria-current={pathname === profileHref ? "page" : undefined}
          >
            {user.avatar_url ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={user.avatar_url} alt="" />
            ) : (
              <span aria-hidden="true">{initials(user.name || "?")}</span>
            )}
          </Link>
          <Flyout
            label="Your account"
            isHere={isHere}
            up
            items={[
              { label: "Profile", href: profileHref, icon: UserCog },
              ...(isTalent ? [{ label: "Portfolio", href: "/profile/portfolio", icon: FolderOpen }] : []),
              { label: "Pricing", href: "/pricing", icon: Tag },
            ]}
            footer={
              <div className={styles.actions}>
                <button type="button" onClick={() => setTheme(isDark ? "light" : "dark")}>
                  {isDark ? <Sun aria-hidden="true" /> : <Moon aria-hidden="true" />}
                  {isDark ? "Light mode" : "Dark mode"}
                </button>
                <button type="button" onClick={logOut} className={styles.logout}>
                  <LogOut aria-hidden="true" />
                  Log out
                </button>
              </div>
            }
          >
            <div className={styles.who}>
              <strong>{user.name}</strong>
              {user.email && <span>{user.email}</span>}
              <em>{role}</em>
            </div>
          </Flyout>
        </div>
        <RailAlerts />
        <div className={styles.item} onMouseLeave={(e) => e.currentTarget.removeAttribute("data-closed")}>
          <button type="button" className={styles.link} aria-current={pathname.startsWith("/disputes") ? "page" : undefined}>
            <span className={styles.icon}>
              <CircleHelp aria-hidden="true" />
            </span>
            Help
          </button>
          <Flyout label="Help" items={helpItems} isHere={isHere} up />
        </div>
      </div>
    </aside>
  );
}
