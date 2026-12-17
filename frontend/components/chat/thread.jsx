import { formatDayDivider } from "@/lib/format-time";
import styles from "./chat.module.css";

// The pieces every conversation shares, dispute rooms included.
export function DayDivider({ timestamp }) {
  return <p className={styles.day}>{formatDayDivider(timestamp)}</p>;
}

export function SystemNote({ children }) {
  return <p className={styles.system}>{children}</p>;
}
