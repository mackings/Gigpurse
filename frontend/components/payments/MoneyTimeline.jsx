import { cn } from "@/lib/utils";
import { Check, X, Pause } from "lucide-react";

// Where the money is, as steps: done steps are filled, the current one is
// ringed, and later ones are hollow. `mode` says what the current step is
// doing: waiting on someone, moving (money in transit), held (a dispute), or
// stopped (cancelled). `finalTone` colours the last step once it's done.
export default function MoneyTimeline({ steps, done, mode = "waiting", finalTone = "success", className }) {
  const stopped = mode === "stopped";
  return (
    <ol className={cn("flex items-start w-full", className)} aria-label="Payment progress">
      {steps.map((label, i) => {
        const isDone = !stopped && i < done;
        const isCurrent = !stopped && i === done;
        const isLast = i === steps.length - 1;
        const tone =
          isDone && isLast && finalTone === "success"
            ? "success"
            : isDone
              ? "primary"
              : isCurrent && mode === "held"
                ? "critical"
                : isCurrent
                  ? "current"
                  : "future";
        return (
          <li
            key={label}
            className="relative flex-1 flex flex-col items-center text-center min-w-0"
            aria-current={isCurrent ? "step" : undefined}
          >
            {i > 0 && (
              <span
                aria-hidden
                className={cn("absolute top-[9px] -left-1/2 w-full h-0.5", i <= done && !stopped ? "bg-primary" : "bg-border")}
              />
            )}
            <span
              className={cn(
                "relative z-10 flex items-center justify-center w-5 h-5 rounded-full border-2 transition-colors",
                tone === "primary" && "bg-primary border-primary text-primary-foreground",
                tone === "success" && "bg-status-success border-status-success text-white",
                tone === "critical" && "bg-status-critical/15 border-status-critical text-status-critical",
                tone === "current" && "bg-card border-primary",
                tone === "future" && "bg-card border-border"
              )}
            >
              {(tone === "primary" || tone === "success") && <Check className="w-3 h-3" strokeWidth={3} />}
              {tone === "critical" && <Pause className="w-2.5 h-2.5" strokeWidth={3} />}
              {tone === "current" && (
                <>
                  <span className="w-2 h-2 rounded-full bg-primary" />
                  {mode === "moving" && (
                    <span className="absolute inset-0 rounded-full border-2 border-primary animate-ping motion-reduce:animate-none" />
                  )}
                </>
              )}
              {stopped && isLast && <X className="w-3 h-3 text-muted-foreground" strokeWidth={3} />}
            </span>
            <span
              className={cn(
                "mt-1.5 text-[11px] leading-tight font-medium px-0.5 truncate max-w-full",
                isDone || isCurrent ? "text-foreground" : "text-muted-foreground",
                tone === "critical" && "text-status-critical"
              )}
            >
              {label}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

// milestoneTimeline maps a payment's status to its steps. The last step is
// "Refunded" when the money is going back to the client.
export function milestoneTimeline(status) {
  const refund = status === "refunding" || status === "refunded";
  const steps = ["Agreed", "In escrow", refund ? "Refunded" : "Paid out"];
  switch (status) {
    case "proposed":
      return { steps, done: 0, mode: "waiting" };
    case "accepted":
      return { steps, done: 1, mode: "waiting" };
    case "funded":
      return { steps, done: 2, mode: "waiting" };
    case "releasing":
    case "refunding":
      return { steps, done: 2, mode: "moving" };
    case "released":
      return { steps, done: 3, mode: "waiting" };
    case "refunded":
      return { steps, done: 3, mode: "waiting", finalTone: "primary" };
    case "disputed":
      return { steps: ["Agreed", "In escrow", "On hold"], done: 2, mode: "held" };
    case "rejected":
      return { steps: ["Proposed", "Declined"], done: 0, mode: "stopped" };
    default:
      return { steps: ["Agreed", "Cancelled"], done: 0, mode: "stopped" };
  }
}

// jobTimeline is a gig's progress from the client's side: posted, someone
// hired, their payment in escrow, work done.
export function jobTimeline(status) {
  const steps = ["Posted", "Hired", "Paid", "Done"];
  switch (status) {
    case "pending_funding":
      return { steps, done: 0, mode: "waiting" };
    case "open":
      return { steps, done: 1, mode: "waiting" };
    case "pending_hire_funding":
      return { steps, done: 2, mode: "waiting" };
    case "active":
      return { steps, done: 3, mode: "waiting" };
    case "completed":
      return { steps, done: 4, mode: "waiting" };
    case "disputed":
      return { steps: ["Posted", "Hired", "Paid", "On hold"], done: 3, mode: "held" };
    default:
      return { steps: ["Posted", "Closed"], done: 0, mode: "stopped" };
  }
}
