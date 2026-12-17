import { clsx } from "clsx";
import { twMerge } from "tailwind-merge"

export function cn(...inputs) {
  return twMerge(clsx(inputs));
}

// Every price/budget/bid/balance in the app is a raw Naira number from the
// API (e.g. 23000) — format it consistently as "₦23,000" everywhere instead
// of dumping the bare number. Pass decimals for ledger values (wallet
// balances) that should always show cents.
export function formatMoney(amount, { decimals } = {}) {
  const n = Number(amount);
  if (!Number.isFinite(n)) return amount ?? "";
  const opts =
    decimals != null
      ? { minimumFractionDigits: decimals, maximumFractionDigits: decimals }
      : { maximumFractionDigits: 2 };
  return `₦${n.toLocaleString("en-NG", opts)}`;
}

// Shared "Posted 3 days ago" phrasing used by every job card/detail view —
// pass a different verb (e.g. "Opened") for non-job relative-date labels.
export function postedAgo(dateStr, verb = "Posted") {
  if (!dateStr) return null;
  const diffMs = Date.now() - new Date(dateStr).getTime();
  if (!Number.isFinite(diffMs) || diffMs < 0) return null;
  const days = Math.floor(diffMs / 86400000);
  if (days < 1) return `${verb} today`;
  if (days === 1) return `${verb} yesterday`;
  if (days < 30) return `${verb} ${days} days ago`;
  return `${verb} ${new Date(dateStr).toLocaleDateString()}`;
}

// "IG" from "Igewere" / "John Smith" — used for avatar circles wherever a
// person doesn't have a photo (moderator rows, applicant lists).
// "1 review", "3 reviews".
export function plural(n, word, many = `${word}s`) {
  return `${n} ${n === 1 ? word : many}`;
}

// The start of a long text, ending on a whole word. For cards, which grow to
// fit what they show instead of cutting it off.
export function excerpt(value, limit) {
  const text = (value || "").trim().replace(/\s+/g, " ");
  if (text.length <= limit) return text;
  const cut = text.slice(0, limit + 1);
  const end = cut.lastIndexOf(" ");
  return `${cut.slice(0, end > 0 ? end : limit).replace(/[\s.,;:!?–—-]+$/, "")}…`;
}

export function initials(name) {
  const parts = (name || "").trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return "?";
  return (parts[0][0] + (parts[1]?.[0] || "")).toUpperCase();
}

export const JOB_DURATION_LABELS = {
  less_than_1_week: "Less than 1 week",
  "1_to_2_weeks": "1 to 2 weeks",
  "1_to_4_weeks": "1 to 4 weeks",
  "1_to_3_months": "1 to 3 months",
  "3_plus_months": "3+ months",
};

export const JOB_EXPERIENCE_LABELS = {
  entry: "Entry level",
  intermediate: "Intermediate",
  expert: "Expert",
};

export const JOB_PROJECT_TYPE_LABELS = {
  one_time: "One-time gig",
  ongoing: "Ongoing",
};

// What a client sees a gig's status called.
export const JOB_STATUS_LABELS = {
  pending_funding: "Draft",
  open: "Hiring",
  pending_hire_funding: "Awaiting your payment",
  active: "In progress",
  completed: "Completed",
  disputed: "On hold",
  closed: "Closed",
};
