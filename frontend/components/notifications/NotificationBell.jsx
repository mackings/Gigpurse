"use client";

import { useRef, useState } from "react";
import { useRouter, usePathname } from "next/navigation";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Bell, CheckCheck, BellRing, BellOff, Loader2 } from "lucide-react";
import { useNotifications } from "@/hooks/use-notifications";
import { usePushNotifications } from "@/hooks/use-push-notifications";
import { toast } from "sonner";
import { useQueryClient } from "@tanstack/react-query";
import { refreshScreen } from "@/lib/query-client";
import { posterFont } from "@/lib/poster-font";
import styles from "@/components/SideRail.module.css";

function unit(n, label) {
  return `${n} ${label}${n === 1 ? "" : "s"} ago`;
}

export function timeAgo(dateStr) {
  const date = new Date(dateStr);
  const diffMs = Date.now() - date.getTime();
  // Guards against bad/missing timestamps (e.g. an unset date) rendering as
  // "NaN sec ago" or a many-thousand-day count — fall back to a real date.
  if (!Number.isFinite(diffMs) || diffMs < 0) return date.toLocaleDateString();
  const secs = Math.floor(diffMs / 1000);
  if (secs < 10) return "just now";
  if (secs < 60) return unit(secs, "sec");
  const mins = Math.floor(secs / 60);
  if (mins < 60) return unit(mins, "min");
  const hours = Math.floor(mins / 60);
  if (hours < 24) return unit(hours, "hour");
  const days = Math.floor(hours / 24);
  if (days < 7) return unit(days, "day");
  return date.toLocaleDateString();
}

export default function NotificationBell({ className }) {
  const { notifications, unreadCount, markAsRead } = useNotifications();
  const { supported: pushSupported, subscribed: pushSubscribed, isLoading: pushLoading, subscribe: pushSubscribe, unsubscribe: pushUnsubscribe } = usePushNotifications();
  const router = useRouter();
  const queryClient = useQueryClient();
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  // Radix's MenuItem closes the whole dropdown synchronously, in the same
  // click handler, as part of selecting an item — which unmounts the menu
  // (and anything inside it, link or not) before a browser gets to process
  // that click's default navigate action, silently cancelling it. The fix
  // is to not navigate from the item's own handler at all: record what to
  // do, and only actually navigate from onOpenChange once Radix confirms
  // the menu has fully closed.
  const pendingNavRef = useRef(null);
  // Separately: re-navigating to a URL you're already on (same path, same
  // hash) is a Next.js router no-op — and pushing the same hash again can
  // even produce a malformed doubled-hash URL. For "already here" cases
  // with a target section, scroll straight to it instead of routing.
  const pendingScrollRef = useRef(null);

  function selectNotification(n) {
    if (!n.is_read) markAsRead(n.id);
    const target = n.link || (n.contract_id ? `/messages?contract=${n.contract_id}` : null);
    if (!target) return;

    const [targetPathAndQuery, targetHash] = target.split("#");
    const targetPath = targetPathAndQuery.split("?")[0];

    if (targetPath === pathname) {
      pendingNavRef.current = null;
      if (targetHash) {
        pendingScrollRef.current = targetHash;
      } else {
        toast.success("You're already on this page — it's up to date.");
      }
      return;
    }
    pendingScrollRef.current = null;
    pendingNavRef.current = target;
  }

  async function togglePush(e) {
    e.preventDefault();
    try {
      if (pushSubscribed) {
        await pushUnsubscribe();
        toast.success("Push notifications turned off for this device.");
      } else {
        await pushSubscribe();
        toast.success("Push notifications enabled for this device.");
      }
    } catch (err) {
      toast.error(err.message);
    }
  }

  function handleOpenChange(nextOpen) {
    setOpen(nextOpen);
    if (nextOpen) return;
    if (pendingNavRef.current) {
      const target = pendingNavRef.current;
      pendingNavRef.current = null;
      router.push(target);
      // Clicking through to the page you're already on doesn't reload it.
      refreshScreen(queryClient);
    } else if (pendingScrollRef.current) {
      const hash = pendingScrollRef.current;
      pendingScrollRef.current = null;
      document.getElementById(hash)?.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }

  return (
    <DropdownMenu open={open} onOpenChange={handleOpenChange}>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" aria-label={unreadCount ? `Notifications, ${unreadCount} unread` : "Notifications"} className={`relative ${className || ""}`}>
          <Bell className="w-4 h-4" />
          {unreadCount > 0 && (
            <span className={styles.bellBadge} aria-hidden="true">
              {unreadCount > 9 ? "9+" : unreadCount}
            </span>
          )}
        </Button>
      </DropdownMenuTrigger>
      {/* The same list as the side rail's Alerts, in the rail's own styles. */}
      <DropdownMenuContent align="end" collisionPadding={16} className={`${styles.menu} ${posterFont.className}`}>
        <header className={styles.alertsHead}>
          <strong>Notifications</strong>
          {unreadCount > 0 && <span>{unreadCount} unread</span>}
        </header>
        {pushSupported && (
          <DropdownMenuItem onSelect={(e) => e.preventDefault()} onClick={togglePush} disabled={pushLoading} className={styles.pushToggle}>
            {pushLoading ? <Loader2 className="animate-spin" aria-hidden="true" /> : pushSubscribed ? <BellOff aria-hidden="true" /> : <BellRing aria-hidden="true" />}
            {pushSubscribed ? "Turn off push notifications" : "Enable push notifications"}
          </DropdownMenuItem>
        )}
        {notifications.length === 0 ? (
          <p className={styles.caughtUp}>You&apos;re all caught up.</p>
        ) : (
          <div className={styles.notes}>
            {notifications.map((n) => (
              <DropdownMenuItem key={n.id} asChild onSelect={() => selectNotification(n)}>
                <button type="button" data-unread={!n.is_read || undefined}>
                  <strong>{n.title}</strong>
                  {n.message && <span>{n.message}</span>}
                  <time dateTime={n.created_at}>{timeAgo(n.created_at)}</time>
                </button>
              </DropdownMenuItem>
            ))}
          </div>
        )}
        {unreadCount > 0 && (
          <DropdownMenuItem onSelect={() => notifications.filter((n) => !n.is_read).forEach((n) => markAsRead(n.id))} className={styles.pushToggle}>
            <CheckCheck aria-hidden="true" />
            Mark all as read
          </DropdownMenuItem>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
