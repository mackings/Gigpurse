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
