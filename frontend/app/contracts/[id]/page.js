"use client";

import { useState, useEffect } from "react";
import { useParams, useSearchParams, useRouter } from "next/navigation";
import Link from "next/link";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { apiGet, apiPost } from "@/lib/api";
import { useCurrentUser } from "@/hooks/use-current-user";
import { useMilestones } from "@/hooks/use-milestones";
import { Button } from "@/components/ui/button";
import StatusBadge from "@/components/ui/status-badge";
import {
  AlertDialog,
  AlertDialogTrigger,
  AlertDialogContent,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogAction,
  AlertDialogCancel,
} from "@/components/ui/alert-dialog";
import MilestoneList from "@/components/milestones/MilestoneList";
import CreateMilestonesModal from "@/components/milestones/CreateMilestonesModal";
import DisputeModal from "@/components/disputes/DisputeModal";
import ReviewFormModal from "@/components/reviews/ReviewFormModal";
import { formatMoney } from "@/lib/utils";
import { payWithPopup } from "@/lib/payment-popup";
import { hireErrorMessage } from "@/lib/hire-payment";
import { ArrowLeft, Ban, Hourglass, Loader2, Lock, MessageCircle, Plus, ShieldAlert } from "lucide-react";
import { toast } from "sonner";

export default function ContractDetailPage() {
  const { id } = useParams();
  const searchParams = useSearchParams();
  const router = useRouter();
  const { user } = useCurrentUser();
  const queryClient = useQueryClient();
  const [isCompleting, setIsCompleting] = useState(false);
  const [isEnding, setIsEnding] = useState(false);
  const [isPaying, setIsPaying] = useState(false);
  // Captured once at mount, independent of `searchParams` — the page's own
  // loading gate below delays CreateMilestonesModal's actual mount until
  // after the contract/user data resolves, by which point the cleanup
  // effect may have already stripped the query param. Deriving this from
  // searchParams directly would race that and lose the flag.
  const [shouldAutoProposeMilestone] = useState(() => searchParams.get("propose") === "1");

  // Consume the ?propose=1 flag once so a refresh doesn't keep reopening
  // the modal — the modal itself keeps its own open state from here on.
  useEffect(() => {
    if (shouldAutoProposeMilestone) {
      router.replace(`/contracts/${id}`);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const { data: contracts, isLoading } = useQuery({
    queryKey: ["contracts", "detail", id],
    queryFn: () => apiGet(`/contracts?id=${id}`),
    enabled: !!id,
  });
  const contract = Array.isArray(contracts) ? contracts[0] : contracts;

  const { milestones, propose, accept, reject, withdraw, counter, fund, release, cancel, requestRelease, refresh } = useMilestones(id);

  // Completing a contract doesn't move money, so it waits until nothing paid
  // is still held in escrow (the backend enforces the same rule).
  const heldMilestone = milestones.find((m) => ["funded", "disputed", "releasing", "refunding"].includes(m.status));
  // A hire isn't confirmed until its first payment is in escrow.
  const unpaidHire = milestones.find((m) => m.confirms_hire && m.status === "accepted");

  async function handlePayHire() {
    setIsPaying(true);
    try {
      await payWithPopup(
        async () => (await fund(unpaidHire))?.payment_url,
        { onClose: () => refresh(unpaidHire) }
      );
    } catch (err) {
      toast.error(hireErrorMessage(err, "pay"));
    } finally {
      setIsPaying(false);
    }
  }

  async function handleComplete() {
    setIsCompleting(true);
    try {
      await apiPost("/contracts/complete", { contract_id: id });
      toast.success("Contract marked completed.");
      queryClient.invalidateQueries({ queryKey: ["contracts", "detail", id] });
    } catch (err) {
      toast.error(err.message);
    } finally {
      setIsCompleting(false);
    }
  }

  async function handleEndContract() {
    setIsEnding(true);
    try {
      const result = await apiPost("/contracts/end", { contract_id: id });
      toast.success(
        result.status === "disputed"
          ? "Contract ended — a dispute has been opened for the funded milestone(s)."
          : unpaidHire
            ? "Hire cancelled. Nothing was paid."
            : "Contract ended."
      );
      queryClient.invalidateQueries({ queryKey: ["contracts", "detail", id] });
      queryClient.invalidateQueries({ queryKey: ["milestones", id] });
    } catch (err) {
      toast.error(err.message);
    } finally {
      setIsEnding(false);
    }
  }

  if (isLoading || !user) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center">
        <Loader2 className="w-8 h-8 animate-spin text-primary" />
      </div>
    );
  }

  if (!contract) {
    return <div className="min-h-screen bg-background flex items-center justify-center text-muted-foreground">Contract not found.</div>;
  }

  const role = user.id === contract.client_id ? "client" : "musician";
  const backHref = role === "client" ? "/dashboard/client" : "/profile/contracts";
  const counterpartId = role === "client" ? contract.musician_id : contract.client_id;

  return (
    <div className="min-h-screen bg-background py-12 px-4">
      <div className="max-w-3xl mx-auto space-y-6">
        <Link href={backHref} className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
          <ArrowLeft className="w-4 h-4" />
          {role === "client" ? "Back to dashboard" : "Back to contracts"}
        </Link>

        <div className="bg-card rounded-2xl border border-border p-6">
          <div className="flex items-start justify-between gap-4 flex-wrap">
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-xl font-bold text-foreground">{contract.title || "Contract"}</h1>
                <StatusBadge status={contract.status} />
              </div>
              <p className="text-muted-foreground text-sm mt-1">
                {contract.description || (contract.source === "direct_hire" ? "Direct hire" : "Job-sourced contract")}
              </p>
            </div>
            <div className="text-right">
              <p className="text-2xl font-bold text-foreground tabular-nums">{formatMoney(contract.price)}</p>
              <p className="text-xs text-muted-foreground">Total contract value</p>
            </div>
          </div>

          <div className="flex flex-wrap gap-2 mt-6">
            <Link href={`/messages?with=${counterpartId}&contract=${contract.id}`}>
              <Button size="sm" variant="outline" className="gap-1.5">
                <MessageCircle className="w-3.5 h-3.5" />
                Message
              </Button>
            </Link>
            {role === "client" && contract.status === "active" && !unpaidHire && (
              <Button size="sm" disabled={isCompleting || !!heldMilestone} onClick={handleComplete} className="gap-1.5">
                {isCompleting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                Mark complete
              </Button>
            )}
            {contract.status === "active" && (
              <AlertDialog>
                <AlertDialogTrigger asChild>
                  <Button size="sm" variant="outline" disabled={isEnding} className="gap-1.5 text-muted-foreground hover:text-destructive">
                    <Ban className="w-3.5 h-3.5" />
                    {unpaidHire ? "Cancel hire" : "End contract"}
                  </Button>
                </AlertDialogTrigger>
                <AlertDialogContent>
                  <AlertDialogHeader>
                    <AlertDialogTitle>{unpaidHire ? "Cancel this hire?" : "End this contract?"}</AlertDialogTitle>
                    <AlertDialogDescription>
                      {unpaidHire
                        ? "Nothing has been paid yet, so this simply calls the hire off and the other party is told. If it came from a gig, the gig goes back on the board."
                        : "The other party will be notified. If any payment is in escrow, this opens a dispute instead of ending it outright, and a moderator decides how that money is settled. Payments not made yet are cancelled with no dispute."}
                    </AlertDialogDescription>
                  </AlertDialogHeader>
                  <AlertDialogFooter>
                    <AlertDialogCancel>Never mind</AlertDialogCancel>
                    <AlertDialogAction onClick={handleEndContract} className="gap-1.5">
                      {unpaidHire ? "Cancel hire" : "End contract"}
                    </AlertDialogAction>
                  </AlertDialogFooter>
                </AlertDialogContent>
              </AlertDialog>
            )}
            {contract.status === "completed" && (
              <ReviewFormModal
                contractId={contract.id}
                subjectLabel={role === "client" ? "the Talent" : "the client"}
                trigger={<Button size="sm" variant="outline">Leave a review</Button>}
              />
            )}
{!unpaidHire && (
            <DisputeModal
              contractId={contract.id}
              onOpened={() => queryClient.invalidateQueries({ queryKey: ["milestones", id] })}
              trigger={
                <Button size="sm" variant="outline" className="gap-1.5">
                  <ShieldAlert className="w-3.5 h-3.5" />
                  Open dispute
                </Button>
              }
            />
            )}
          </div>
          {role === "client" && contract.status === "active" && heldMilestone && (
            <p className="text-xs text-muted-foreground mt-3">
              {["releasing", "refunding"].includes(heldMilestone.status) ? (
                <>You can mark this contract complete once the money for &apos;{heldMilestone.title}&apos; has arrived.</>
              ) : (
                <>
                  Release or settle &apos;{heldMilestone.title}&apos; before marking this contract complete. Completing it doesn&apos;t
                  pay the talent.
                </>
              )}
            </p>
          )}
        </div>

        {unpaidHire && contract.status === "active" && (
          <div className="rounded-2xl border border-primary/40 bg-primary/5 p-5 flex items-start gap-4 flex-wrap">
            <span className="w-10 h-10 rounded-xl bg-primary/15 text-primary flex items-center justify-center shrink-0">
              {role === "client" ? <Lock className="w-5 h-5" /> : <Hourglass className="w-5 h-5" />}
            </span>
            <div className="min-w-0 flex-1">
              <p className="font-semibold text-foreground">
                {role === "client" ? "Pay to confirm this hire" : "Waiting for the client to pay"}
              </p>
              <p className="text-sm text-muted-foreground mt-0.5">
                {role === "client"
                  ? `The talent starts once ${formatMoney(unpaidHire.amount)} is in escrow. It stays there until you release it, and you can cancel the hire any time before paying.`
                  : "Don't start work yet. We'll tell you as soon as the client's payment is in escrow."}
              </p>
            </div>
            {role === "client" && (
              <Button onClick={handlePayHire} disabled={isPaying} className="gap-1.5 shrink-0">
                {isPaying ? <Loader2 className="w-4 h-4 animate-spin" /> : <Lock className="w-4 h-4" />}
                Pay now
              </Button>
            )}
          </div>
        )}

        <div className="bg-card rounded-2xl border border-border p-6">
          <div className="flex items-center justify-between mb-4">
            <h2 className="font-semibold text-foreground">Payments</h2>
            {role === "client" && (
              <CreateMilestonesModal
                trigger={
                  <Button size="sm" variant="outline" className="gap-1.5">
                    <Plus className="w-3.5 h-3.5" />
                    Add a payment
                  </Button>
                }
                onCreate={propose}
                defaultOpen={shouldAutoProposeMilestone}
              />
            )}
          </div>
          <MilestoneList
            milestones={milestones}
            role={role}
            currentUserId={user.id}
            onAccept={accept}
            onReject={reject}
            onWithdraw={withdraw}
            onCounter={counter}
            onFund={fund}
            onRelease={release}
            onCancel={cancel}
            onRequestRelease={requestRelease}
            onRefresh={refresh}
          />
          <p className="text-xs text-muted-foreground mt-4">
            {role === "client"
              ? "Add a payment for more work: the talent accepts, declines or counters it, then you pay it into escrow and release it when the work is done."
              : "The client proposes each extra payment. You can accept, decline or counter it. Money is only released to your bank by the client, or by a moderator in a dispute."}
          </p>
        </div>
      </div>
    </div>
  );
}
