"use client";

import { useState } from "react";
import { apiPost } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import StagesEditor, { defaultStages, stagesForApi, stagesProblem } from "@/components/milestones/StagesEditor";
import { cn, formatMoney } from "@/lib/utils";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";

// Split an agreed, unpaid payment into stages, or put it back as one. Only
// before paying: PayPetal fixes the stages when the checkout opens.
export default function SplitStagesDialog({ milestone, trigger, onSaved, dialogClassName }) {
  const [open, setOpen] = useState(false);
  const [stages, setStages] = useState([]);
  const [busy, setBusy] = useState(false);
  const staged = milestone.stages?.length > 0;

  function openWith(next) {
    if (next) {
      setStages(
        staged ? milestone.stages.map((s) => ({ title: s.title, amount: String(s.amount) })) : defaultStages(milestone.amount)
      );
    }
    setOpen(next);
  }

  async function save(list) {
    setBusy(true);
    try {
      await apiPost("/milestones/stages", { contract_id: milestone.contract_id, milestone_id: milestone.id, stages: list });
      toast.success(list.length ? "Payment split into stages. The talent has been told." : "Back to one payment.");
      setOpen(false);
      onSaved?.();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setBusy(false);
    }
  }

  const problem = stagesProblem(stages, milestone.amount);
  return (
    <Dialog open={open} onOpenChange={openWith}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent className={cn("sm:max-w-lg", dialogClassName)}>
        <DialogHeader>
          <DialogTitle>Pay in stages</DialogTitle>
          <DialogDescription>
            You pay the full {formatMoney(milestone.amount)}{" "}
            into escrow once, then release it a stage at a time as each part of
            the work is done. Stages are released in order. Once one has been released, the rest can&apos;t be refunded,
            only released.
          </DialogDescription>
        </DialogHeader>
        <StagesEditor total={milestone.amount} value={stages} onChange={setStages} />
        <DialogFooter className="gap-2">
          {staged && (
            <Button type="button" variant="outline" disabled={busy} onClick={() => save([])}>
              Pay as one instead
            </Button>
          )}
          <Button type="button" disabled={busy || !!problem} onClick={() => save(stagesForApi(stages))} className="gap-1.5">
            {busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            Save stages
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
