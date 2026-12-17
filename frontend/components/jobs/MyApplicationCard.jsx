"use client";

import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { apiPost, apiPut } from "@/lib/api";
import { refreshScreen } from "@/lib/query-client";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import CurrencyInput from "@/components/ui/currency-input";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { formatMoney } from "@/lib/utils";
import { Loader2, Pencil, Undo2 } from "lucide-react";
import { toast } from "sonner";

// A talent's application still waiting on the client can be changed or
// taken back. The client is notified either way.
export function canChangeApplication(app) {
  return !!app && (app.status === "pending" || app.status === "shortlisted") && (!app.job || app.job.status === "open");
}

export function ApplicationActions({ application, size = "sm", onChanged, dialogClassName }) {
  const queryClient = useQueryClient();
  const [editing, setEditing] = useState(false);
  const [confirmWithdraw, setConfirmWithdraw] = useState(false);
  const [form, setForm] = useState({ proposal: application.proposal, price_bid: String(application.price_bid) });
  const [busy, setBusy] = useState(null);

  function done(message) {
    toast.success(message);
    refreshScreen(queryClient);
    onChanged?.();
  }

  async function save(e) {
    e.preventDefault();
    setBusy("save");
    try {
      await apiPut("/jobs/applications/mine", {
        application_id: application.id,
        proposal: form.proposal,
        price_bid: parseFloat(form.price_bid) || 0,
      });
      setEditing(false);
      done("Application updated. The client has been told.");
    } catch (err) {
      toast.error(err.message);
    } finally {
      setBusy(null);
    }
  }

  async function withdraw() {
    setBusy("withdraw");
    try {
      await apiPost("/jobs/applications/withdraw", { application_id: application.id });
      setConfirmWithdraw(false);
      done("Application withdrawn.");
    } catch (err) {
      toast.error(err.message);
    } finally {
      setBusy(null);
    }
  }

  return (
    <>
      <div className="flex gap-2 flex-wrap">
        <Button
          type="button"
          size={size}
          variant="outline"
          className="gap-1.5"
          onClick={() => {
            setForm({ proposal: application.proposal, price_bid: String(application.price_bid) });
            setEditing(true);
          }}
        >
          <Pencil className="w-3.5 h-3.5" />
          Edit application
        </Button>
        <Button type="button" size={size} variant="outline" className="gap-1.5 text-destructive hover:text-destructive" onClick={() => setConfirmWithdraw(true)}>
          <Undo2 className="w-3.5 h-3.5" />
          Withdraw
        </Button>
      </div>

      <Dialog open={editing} onOpenChange={setEditing}>
        <DialogContent className={dialogClassName}>
          <DialogHeader>
            <DialogTitle>Edit your application</DialogTitle>
            <DialogDescription>
              {application.job?.title ? `For "${application.job.title}". ` : ""}The client is told you&apos;ve changed it.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={save} className="space-y-4">
            <div>
              <Label htmlFor={`edit-proposal-${application.id}`}>Your pitch</Label>
              <Textarea
                id={`edit-proposal-${application.id}`}
                required
                value={form.proposal}
                onChange={(e) => setForm({ ...form, proposal: e.target.value })}
                className="mt-1.5"
              />
            </div>
            <div>
              <Label htmlFor={`edit-bid-${application.id}`}>Your price bid (₦)</Label>
              <CurrencyInput
                id={`edit-bid-${application.id}`}
                required
                value={form.price_bid}
                onChange={(v) => setForm({ ...form, price_bid: v })}
                className="mt-1.5"
              />
            </div>
            <DialogFooter>
              <Button type="submit" disabled={busy === "save"} className="gap-1.5">
                {busy === "save" && <Loader2 className="w-4 h-4 animate-spin" />}
                Save changes
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <AlertDialog open={confirmWithdraw} onOpenChange={setConfirmWithdraw}>
        <AlertDialogContent className={dialogClassName}>
          <AlertDialogHeader>
            <AlertDialogTitle>Withdraw your application?</AlertDialogTitle>
            <AlertDialogDescription>
              The client will no longer see it, and they&apos;re told you withdrew. You can apply again while the gig is open.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep it</AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => {
                e.preventDefault();
                withdraw();
              }}
              disabled={busy === "withdraw"}
              className="gap-1.5"
            >
              {busy === "withdraw" && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              Withdraw
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

// The talent's application at a glance, with the actions above.
export default function MyApplicationCard({ application, onChanged }) {
  const shortlisted = application.status === "shortlisted";
  return (
    <div className="rounded-xl border border-border bg-muted/40 p-4 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <p className="font-semibold text-foreground">Your application</p>
        <span className="text-sm text-muted-foreground">
          Bid <span className="font-semibold text-foreground tabular-nums">{formatMoney(application.price_bid)}</span>
        </span>
      </div>
      <p className="text-sm text-foreground whitespace-pre-line line-clamp-4">{application.proposal}</p>
      <p className="text-xs text-muted-foreground">
        {shortlisted ? "The client has shortlisted you." : "Waiting for the client to decide."}
        {application.edited_at ? " Edited." : ""}
      </p>
      {canChangeApplication(application) && <ApplicationActions application={application} onChanged={onChanged} />}
    </div>
  );
}
