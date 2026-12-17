import { Check, Pause, X } from "lucide-react";
import lists from "@/app/profile/tabs.module.css";

// Where the money is, as a bar in chunks, for the redesigned pages: done steps
// filled, the current one marked. Takes what jobTimeline / milestoneTimeline
// return. `mode` is "held" (a dispute pauses the current step) or "stopped"
// (cancelled: nothing counts as done, and the last step is crossed out).
export default function StepTrack({ steps, done, mode = "waiting", label = "Payment progress" }) {
  const stopped = mode === "stopped";
  return (
    <ol className={lists.track} aria-label={label}>
      {steps.map((step, i) => {
        const isDone = !stopped && i < done;
        const isCurrent = !stopped && i === done;
        const isStopped = stopped && i === steps.length - 1;
        return (
          <li key={step} data-state={isDone ? "done" : isStopped ? "lost" : undefined} aria-current={isCurrent ? "step" : undefined}>
            {isDone && <Check role="img" aria-label="Done" />}
            {isCurrent && mode === "held" && <Pause role="img" aria-label="On hold" />}
            {isStopped && <X role="img" aria-label="Stopped" />}
            {step}
          </li>
        );
      })}
    </ol>
  );
}
