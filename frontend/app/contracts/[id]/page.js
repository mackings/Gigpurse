"use client";

import { useState, useEffect } from "react";
import { useParams, usePathname, useSearchParams, useRouter } from "next/navigation";
import Link from "next/link";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { apiGet, apiPost } from "@/lib/api";
import { useCurrentUser } from "@/hooks/use-current-user";
import { usePressLock } from "@/hooks/use-press-lock";
import { useMilestones } from "@/hooks/use-milestones";
import { useUserInfo } from "@/hooks/use-user-info";
import JobLoadError from "@/components/jobs/JobLoadError";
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
import { ArrowLeft, Ban, CircleCheck, Loader2, MessageCircle, Plus, ShieldAlert, Star } from "lucide-react";
import { toast } from "sonner";
import { refreshScreen } from "@/lib/query-client";
import { LogoLoader } from "@/components/ui/logo-loader";
import { posterFont } from "@/lib/poster-font";
import { popupClassName } from "@/components/chat/popup";
import account from "@/components/account/account.module.css";
import cards from "@/components/chat/chat.module.css";
import lists from "@/app/profile/tabs.module.css";
import styles from "./contract.module.css";

function Page({ title, subtitle, back, children }) {
  return (
    <div className={`${account.page} ${posterFont.className}`}>
      <section className={`${account.hero} ${styles.hero}`}>
        <div className={account.art} aria-hidden="true">
          <span className={`${account.mark} ${styles.mark}`} />
        </div>
        <Link href={back.href} className={account.back}>
          <ArrowLeft aria-hidden="true" />
          {back.label}
        </Link>
        <div className={`${account.intro} ${styles.intro}`}>
          <h1>{title}</h1>
          {subtitle && <p>{subtitle}</p>}
        </div>
      </section>
      {children}
    </div>
  );
}

export default function ContractDetailPage() {
  const lock = usePressLock();
  const { id } = useParams();
  const searchParams = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const { user, isLoading: userLoading, signedOut, refetch: refetchUser } = useCurrentUser();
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

  // A refused session goes to the login page rather than an error.
  useEffect(() => {
    if (signedOut) router.replace(`/login?next=${encodeURIComponent(pathname)}`);
  }, [signedOut, router, pathname]);

  const contractQuery = useQuery({
    queryKey: ["contracts", "detail", id],
    queryFn: () => apiGet(`/contracts?id=${id}`),
    enabled: !!id,
  });
  const contract = Array.isArray(contractQuery.data) ? contractQuery.data[0] : contractQuery.data;
  const counterpartId = contract && user && (user.id === contract.client_id ? contract.musician_id : contract.client_id);
  const counterpart = useUserInfo(counterpartId);

  const { milestones, query: milestonesQuery, propose, accept, reject, withdraw, counter, fund, release, cancel, requestRelease, refresh } = useMilestones(id);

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
      refreshScreen(queryClient);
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
      refreshScreen(queryClient);
    } catch (err) {
      toast.error(err.message);
    } finally {
      setIsEnding(false);
    }
  }

  if (!contract || !user) {
    const waiting = userLoading || signedOut || contractQuery.isLoading;
    // Refused or gone, as opposed to not reaching the server.
    const notFound = !!user && (contractQuery.isSuccess || [403, 404].includes(contractQuery.error?.status));
    return (
      <Page
        title="Contract"
        back={user?.role === "musician" ? { href: "/profile/contracts", label: "Back to contracts" } : { href: "/dashboard/client", label: "Back to dashboard" }}
      >
        <div className={account.body}>
          {waiting ? (
            <div className={account.loading}>
              <LogoLoader />
            </div>
          ) : notFound ? (
            <JobLoadError title="Contract not found">It may have been removed, or it belongs to another account.</JobLoadError>
          ) : (
            <JobLoadError
              title="This contract didn't load"
              onRetry={() => (user ? contractQuery.refetch() : refetchUser())}
              retrying={contractQuery.isFetching}
            >
              Check your connection, then try again.
            </JobLoadError>
          )}
        </div>
      </Page>
    );
  }

  const role = user.id === contract.client_id ? "client" : "musician";
  const isActive = contract.status === "active";

  return (
    <Page
      title={contract.title || "Contract"}
      subtitle={counterpart?.name && `With ${counterpart.name}`}
      back={role === "client" ? { href: "/dashboard/client", label: "Back to dashboard" } : { href: "/profile/contracts", label: "Back to contracts" }}
    >
      <div className={styles.body}>
        <section className={`${cards.card} ${styles.details}`} aria-label="Contract details">
          <div className={lists.tags}>
            <StatusBadge status={contract.status} className="rounded-none" />
          </div>
          <div>
            <p className={styles.total}>{formatMoney(contract.price)}</p>
            <p className={styles.label}>Total contract value</p>
          </div>
          <p>{contract.source === "direct_hire" ? "Direct hire" : "Job-sourced contract"}</p>

          <div className={cards.buttons}>
            <Link href={`/messages?with=${counterpartId}&contract=${contract.id}`} className={cards.link}>
              <MessageCircle aria-hidden="true" />
              Message
            </Link>
            {role === "client" && isActive && !unpaidHire && (
              <button type="button" disabled={isCompleting || !!heldMilestone || milestonesQuery.data === undefined} onClick={lock(handleComplete)}>
                {isCompleting ? <Loader2 className="animate-spin" aria-hidden="true" /> : <CircleCheck aria-hidden="true" />}
                Mark complete
              </button>
            )}
            {contract.status === "completed" && (
              <ReviewFormModal
                contractId={contract.id}
                subjectLabel={role === "client" ? "the Talent" : "the client"}
                dialogClassName={popupClassName}
                starsClassName={styles.stars}
                trigger={
                  <button type="button">
                    <Star aria-hidden="true" />
                    Leave a review
                  </button>
                }
              />
            )}
            {isActive && (
              <AlertDialog>
                <AlertDialogTrigger asChild>
                  <button type="button" data-variant="outline" disabled={isEnding}>
                    {isEnding ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Ban aria-hidden="true" />}
                    {unpaidHire ? "Cancel hire" : "End contract"}
                  </button>
                </AlertDialogTrigger>
                <AlertDialogContent className={popupClassName}>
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
                    <AlertDialogAction onClick={handleEndContract}>{unpaidHire ? "Cancel hire" : "End contract"}</AlertDialogAction>
                  </AlertDialogFooter>
                </AlertDialogContent>
              </AlertDialog>
            )}
            {!unpaidHire && (
              <DisputeModal
                contractId={contract.id}
                dialogClassName={popupClassName}
                onOpened={() => queryClient.invalidateQueries({ queryKey: ["milestones", id] })}
                trigger={
                  <button type="button" data-variant="outline">
                    <ShieldAlert aria-hidden="true" />
                    Open dispute
                  </button>
                }
              />
            )}
          </div>

          {role === "client" && isActive && heldMilestone && (
            <p className={styles.label}>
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

          {contract.description && (
            <div className={styles.about}>
              <h2>About this contract</h2>
              <p>{contract.description}</p>
            </div>
          )}
        </section>

        <div className={styles.main}>
          {unpaidHire && isActive && (
            <section className={styles.notice}>
              <div>
                <h2>{role === "client" ? "Pay to confirm this hire" : "Waiting for the client to pay"}</h2>
                <p>
                  {role === "client"
                    ? `The talent starts once ${formatMoney(unpaidHire.amount)} is in escrow. It stays there until you release it, and you can cancel the hire any time before paying.`
                    : "Don't start work yet. We'll tell you as soon as the client's payment is in escrow."}
                </p>
              </div>
              {role === "client" && (
                <button type="button" className={styles.button} onClick={lock(handlePayHire)} disabled={isPaying}>
                  {isPaying && <Loader2 className="animate-spin" aria-hidden="true" />}
                  Pay now
                </button>
              )}
            </section>
          )}

          <section className={styles.section}>
            <header>
              <h2>Milestones</h2>
              {role === "client" && (
                <CreateMilestonesModal
                  dialogClassName={popupClassName}
                  trigger={
                    <button type="button" className={styles.button}>
                      <Plus aria-hidden="true" />
                      Add milestone
                    </button>
                  }
                  onCreate={propose}
                  defaultOpen={shouldAutoProposeMilestone}
                />
              )}
            </header>
            {milestonesQuery.isLoading ? (
              <div className={account.loading}>
                <LogoLoader size="sm" />
              </div>
            ) : milestonesQuery.isError && !milestonesQuery.data ? (
              <JobLoadError title="The payments didn't load" onRetry={milestonesQuery.refetch} retrying={milestonesQuery.isFetching}>
                Check your connection, then try again.
              </JobLoadError>
            ) : (
              <div className={`${cards.cards} ${styles.payments}`}>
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
                  dialogClassName={popupClassName}
                />
              </div>
            )}
            <p className={styles.note}>
              {role === "client"
                ? "Add a milestone for more work: the talent accepts, declines or counters it, then you pay it into escrow and release it when that work is done."
                : "The client proposes each extra milestone. You can accept, decline or counter it. Money is only released to your bank by the client, or by a moderator in a dispute."}
            </p>
          </section>
        </div>
      </div>
    </Page>
  );
}
