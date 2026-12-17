"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import MilestoneCounterModal from "@/components/milestones/MilestoneCounterModal";
import { Check, Loader2, RefreshCw, X } from "lucide-react";
import { toast } from "sonner";

// The three answers to a milestone the other side proposed.
export default function OfferButtons({ milestone, onAccept, onReject, onCounter, dialogClassName }) {
  const [pending, setPending] = useState(null);

  async function run(action, name, successMsg) {
    setPending(name);
    try {
      await action(milestone);
      toast.success(successMsg);
    } catch (err) {
      toast.error(err.message);
    } finally {
      setPending(null);
    }
  }

  return (
    <>
      <Button size="sm" variant="outline" disabled={!!pending} onClick={() => run(onReject, "reject", "Milestone rejected.")} className="gap-1.5">
        {pending === "reject" ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <X className="w-3.5 h-3.5" />}
        Reject
      </Button>
      <MilestoneCounterModal
        dialogClassName={dialogClassName}
        current={milestone}
        onCounter={(terms) => onCounter(milestone, terms)}
        trigger={
          <Button size="sm" variant="outline" disabled={!!pending} className="gap-1.5">
            <RefreshCw className="w-3.5 h-3.5" />
            Counter-offer
          </Button>
        }
      />
      <Button size="sm" disabled={!!pending} onClick={() => run(onAccept, "accept", "Milestone accepted.")} className="gap-1.5">
        {pending === "accept" ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
        Accept
      </Button>
    </>
  );
}
