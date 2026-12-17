"use client";

import { useRouter, usePathname } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { Bell, BellOff, BellRing, CheckCheck, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { useNotifications } from "@/hooks/use-notifications";
import { usePushNotifications } from "@/hooks/use-push-notifications";
import { refreshScreen } from "@/lib/query-client";
import { timeAgo } from "@/components/notifications/NotificationBell";
import styles from "./SideRail.module.css";

// Alerts in the side rail: the same list and actions as the top bar's bell,
// in a popup that opens on hover (or focus) and scrolls on its own.
export default function RailAlerts() {
  const { notifications, unreadCount, markAsRead } = useNotifications();
  const push = usePushNotifications();
  const router = useRouter();
  const pathname = usePathname();
  const queryClient = useQueryClient();

  function close(e) {
    const item = e.currentTarget.closest(`.${styles.item}`);
    item?.setAttribute("data-closed", "");
    document.activeElement?.blur();
  }

  function open(n, e) {
    if (!n.is_read) markAsRead(n.id);
    const target = n.link || (n.contract_id ? `/messages?contract=${n.contract_id}` : null);
    if (!target) return;
    close(e);
    const [pathAndQuery, hash] = target.split("#");
    // Going to the page you're already on doesn't reload it: scroll to the
    // part it names, or say it's up to date.
    if (pathAndQuery.split("?")[0] === pathname) {
      if (hash) document.getElementById(hash)?.scrollIntoView({ behavior: "smooth", block: "start" });
      else toast.success("You're already on this page — it's up to date.");
      return;
    }
    router.push(target);
    refreshScreen(queryClient);
  }

  async function togglePush() {
    try {
      if (push.subscribed) {
        await push.unsubscribe();
        toast.success("Push notifications turned off for this device.");
      } else {
        await push.subscribe();
        toast.success("Push notifications enabled for this device.");
      }
    } catch (err) {
      toast.error(err.message);
    }
  }

  return (
    <div className={`${styles.item} ${styles.alerts}`} onMouseLeave={(e) => e.currentTarget.removeAttribute("data-closed")}>
      <button type="button" className={styles.link} aria-label={unreadCount ? `Alerts, ${unreadCount} unread` : "Alerts"}>
        <span className={styles.icon}>
          <Bell aria-hidden="true" />
          {unreadCount > 0 && (
            <span className={styles.badge} aria-hidden="true">
              {unreadCount > 9 ? "9+" : unreadCount}
            </span>
          )}
        </span>
        Alerts
      </button>
      <div className={`${styles.flyout} ${styles.up}`} role="group" aria-label="Notifications">
        <header className={styles.alertsHead}>
          <strong>Notifications</strong>
          {unreadCount > 0 && <span>{unreadCount} unread</span>}
        </header>
        {push.supported && (
          <button type="button" className={styles.pushToggle} onClick={togglePush} disabled={push.isLoading}>
            {push.isLoading ? (
              <Loader2 className="animate-spin" aria-hidden="true" />
            ) : push.subscribed ? (
              <BellOff aria-hidden="true" />
            ) : (
              <BellRing aria-hidden="true" />
            )}
            {push.subscribed ? "Turn off push notifications" : "Enable push notifications"}
          </button>
        )}
        {notifications.length === 0 ? (
          <p className={styles.caughtUp}>You&apos;re all caught up.</p>
        ) : (
          <ul className={styles.notes}>
            {notifications.map((n) => (
              <li key={n.id}>
                <button type="button" data-unread={!n.is_read || undefined} onClick={(e) => open(n, e)}>
                  <strong>{n.title}</strong>
                  {n.message && <span>{n.message}</span>}
                  <time dateTime={n.created_at}>{timeAgo(n.created_at)}</time>
                </button>
              </li>
            ))}
          </ul>
        )}
        {unreadCount > 0 && (
          <button
            type="button"
            className={styles.pushToggle}
            onClick={() => notifications.filter((n) => !n.is_read).forEach((n) => markAsRead(n.id))}
          >
            <CheckCheck aria-hidden="true" />
            Mark all as read
          </button>
        )}
      </div>
    </div>
  );
}
