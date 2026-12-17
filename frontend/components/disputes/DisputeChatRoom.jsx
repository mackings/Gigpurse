"use client";

import { useEffect, useRef, useState } from "react";
import { useCurrentUser } from "@/hooks/use-current-user";
import { usePressLock } from "@/hooks/use-press-lock";
import { useUserInfo } from "@/hooks/use-user-info";
import { useDisputeChat } from "@/hooks/use-dispute-chat";
import { formatMessageTime } from "@/lib/format-time";
import { formatMoney } from "@/lib/utils";
import { apiUpload } from "@/lib/api";
import { Input } from "@/components/ui/input";
import StatusBadge from "@/components/ui/status-badge";
import ResolveDisputeModal from "@/components/disputes/ResolveDisputeModal";
import { ArrowLeft, Image as ImageIcon, Mic, Square, Send, ShieldCheck, Loader2, AtSign } from "lucide-react";
import { toast } from "sonner";
import { LogoLoader } from "@/components/ui/logo-loader";
import { DayDivider, SystemNote } from "@/components/chat/thread";
import { posterFont } from "@/lib/poster-font";
import account from "@/components/account/account.module.css";
import lists from "@/app/profile/tabs.module.css";
import styles from "@/components/chat/chat.module.css";

// Staff open this room from the admin pages too, so it carries its own look.
const roomClassName = `${account.page} ${styles.room} ${posterFont.className}`;

function useVoiceRecorder(onDone) {
  const [recording, setRecording] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const recorderRef = useRef(null);
  const chunksRef = useRef([]);
  const timerRef = useRef(null);

  async function start() {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      chunksRef.current = [];
      recorder.ondataavailable = (e) => e.data.size > 0 && chunksRef.current.push(e.data);
      recorder.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        clearInterval(timerRef.current);
        const blob = new Blob(chunksRef.current, { type: recorder.mimeType || "audio/webm" });
        setSeconds(0);
        onDone(blob);
      };
      recorder.start();
      recorderRef.current = recorder;
      setRecording(true);
      setSeconds(0);
      timerRef.current = setInterval(() => setSeconds((s) => s + 1), 1000);
    } catch {
      toast.error("Couldn't access your microphone.");
    }
  }

  function stop() {
    recorderRef.current?.stop();
    setRecording(false);
  }

  return { recording, seconds, start, stop };
}

const ROLE_TONE = {
  Moderator: styles.tagged,
  Complainant: "font-medium text-amber-700 dark:text-amber-400",
  Respondent: "font-medium text-sky-700 dark:text-sky-400",
};

function Message({ msg, isMine, senderLabel, senderRole, isMentioned }) {
  if (msg.is_system) return <SystemNote>{msg.content}</SystemNote>;

  return (
    <div className={styles.message} data-mine={isMine ? "" : undefined}>
      {(!isMine || isMentioned) && (
        <p className={styles.by}>
          {!isMine && senderLabel}
          {!isMine && senderRole && (
            <span className={ROLE_TONE[senderRole]}>
              {senderRole === "Moderator" && <ShieldCheck aria-hidden="true" />}
              {senderRole}
            </span>
          )}
          {isMentioned && (
            <span className={styles.tagged}>
              <AtSign aria-hidden="true" />
              tagged for proof
            </span>
          )}
        </p>
      )}
      {/* A screenshot or voice note never carries text with it (they're sent
          as separate messages), so it stands on its own without a bubble. */}
      {msg.attachment_type ? (
        <>
          <div className={styles.media}>
            {msg.attachment_type === "image" && (
              /* eslint-disable-next-line @next/next/no-img-element */
              <img src={msg.attachment_url} alt="Shared screenshot" onClick={() => window.open(msg.attachment_url, "_blank")} />
            )}
            {msg.attachment_type === "audio" && <audio controls src={msg.attachment_url} />}
          </div>
          <time>{formatMessageTime(msg.timestamp)}</time>
        </>
      ) : (
        <div className={styles.bubble}>
          {msg.content}
          <time>{formatMessageTime(msg.timestamp)}</time>
        </div>
      )}
    </div>
  );
}

export default function DisputeChatRoom({ disputeId, onBack }) {
  const lock = usePressLock();
  const { user } = useCurrentUser();
  const { dispute, isLoadingDispute, messages, sendMessage, join, resolve } = useDisputeChat(disputeId);
  const clientInfo = useUserInfo(dispute?.client_id);
  const musicianInfo = useUserInfo(dispute?.musician_id);
  const moderatorInfo = useUserInfo(dispute?.moderator_id);
  const [draft, setDraft] = useState("");
  const [tagTarget, setTagTarget] = useState("");
  const [isJoining, setIsJoining] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [resolveOpen, setResolveOpen] = useState(false);
  const fileInputRef = useRef(null);
  const bottomRef = useRef(null);

  const isModerator = user?.role === "admin" || user?.role === "moderator";
  const isAssignedModerator = dispute?.moderator_id === user?.id;
  const isBlocked = !dispute?.moderator_id && !isModerator;
  const isResolved = dispute?.status === "resolved" || dispute?.status === "closed";

  const recorder = useVoiceRecorder(async (blob) => {
    setIsUploading(true);
    try {
      const file = new File([blob], `voice-note.${blob.type.includes("webm") ? "webm" : "m4a"}`, { type: blob.type });
      const { url, media_type } = await apiUpload("/media/upload", file);
      sendMessage("", { attachmentUrl: url, attachmentType: media_type === "audio" ? "audio" : "audio", mentionedUserId: tagTarget });
      setTagTarget("");
    } catch (err) {
      toast.error(err.message || "Couldn't send that voice note.");
    } finally {
      setIsUploading(false);
    }
  });

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }, [messages?.length]);

  function nameFor(userId) {
    if (userId === dispute?.client_id) return clientInfo?.name || "Client";
    if (userId === dispute?.musician_id) return musicianInfo?.name || "Talent";
    if (userId === dispute?.moderator_id) return moderatorInfo?.name || "Moderator";
    return "Someone";
  }

  // The moderator wasn't there when this started — spell out who actually
  // opened the dispute (Complainant) versus who has to answer for it
  // (Respondent), instead of just "Client"/"Talent" which says nothing
  // about which side of THIS dispute they're on.
  function roleFor(userId) {
    if (!userId || !dispute) return null;
    if (userId === dispute.moderator_id) return "Moderator";
    if (userId === dispute.opened_by_id) return "Complainant";
    if (userId === dispute.client_id || userId === dispute.musician_id) return "Respondent";
    return null;
  }

  async function handleJoin() {
    setIsJoining(true);
    try {
      await join();
      toast.success("You've joined this dispute as moderator.");
    } catch (err) {
      toast.error(err.message);
    } finally {
      setIsJoining(false);
    }
  }

  function handleSend(e) {
    e.preventDefault();
    if (!draft.trim()) return;
    sendMessage(draft.trim(), { mentionedUserId: tagTarget });
    setDraft("");
    setTagTarget("");
  }

  async function handleImagePick(e) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setIsUploading(true);
    try {
      const { url } = await apiUpload("/media/upload", file);
      sendMessage("", { attachmentUrl: url, attachmentType: "image", mentionedUserId: tagTarget });
      setTagTarget("");
    } catch (err) {
      toast.error(err.message || "Couldn't send that image.");
    } finally {
      setIsUploading(false);
    }
  }

  if (isLoadingDispute || !dispute) {
    return (
      <div className={roomClassName}>
        <div className="m-auto">
          <LogoLoader size="sm" />
        </div>
      </div>
    );
  }

  return (
    <div className={roomClassName}>
      <div className={`${styles.head} ${styles.chatHead}`}>
        {onBack && (
          <button type="button" className={styles.back} onClick={onBack} aria-label="Back to conversations">
            <ArrowLeft aria-hidden="true" />
          </button>
        )}
        <div className={styles.who}>
          <h2>Dispute</h2>
          <p>
            {clientInfo?.name || "Client"} ({roleFor(dispute.client_id)}) &amp; {musicianInfo?.name || "Talent"} (
            {roleFor(dispute.musician_id)})
            {dispute.moderator_id && ` · moderated by ${moderatorInfo?.name || "a moderator"}`}
          </p>
        </div>
        <span className={`${lists.tags} ${styles.onBand}`}>
          <StatusBadge status={dispute.status} className="rounded-none" />
        </span>
        {isModerator && dispute.status === "open" && (
          <>
            {!dispute.moderator_id && (
              <button type="button" className={styles.headButton} data-tone="action" onClick={lock(handleJoin)} disabled={isJoining}>
                {isJoining && <Loader2 className="animate-spin" />}
                Join as moderator
              </button>
            )}
            <button type="button" className={styles.headButton} onClick={() => setResolveOpen(true)}>
              Resolve
            </button>
          </>
        )}
      </div>

      <div className={styles.thread}>
        {messages.map((msg, idx) => {
          const day = msg.timestamp ? new Date(msg.timestamp).toDateString() : null;
          const prevDay = idx > 0 && messages[idx - 1].timestamp ? new Date(messages[idx - 1].timestamp).toDateString() : null;
          return (
            <div key={msg.id || idx}>
              {day && day !== prevDay && <DayDivider timestamp={msg.timestamp} />}
              <Message
                msg={msg}
                isMine={msg.sender_id === user?.id}
                senderLabel={nameFor(msg.sender_id)}
                senderRole={roleFor(msg.sender_id)}
                isMentioned={msg.mentioned_user_id === user?.id}
              />
            </div>
          );
        })}
        <div ref={bottomRef} />
      </div>

      {isResolved ? (
        <p className={styles.closed}>
          This dispute is resolved
          {dispute.winner_id
            ? ` in favor of ${nameFor(dispute.winner_id)}`
            : dispute.talent_amount > 0
              ? ` — ${musicianInfo?.name || "the talent"} awarded ${formatMoney(dispute.talent_amount)}`
              : " — client refunded in full"}
          . The conversation is closed.
        </p>
      ) : isBlocked ? (
        <p className={styles.closed}>Waiting for a moderator to join before you two can chat here.</p>
      ) : (
        <>
          {isModerator && (
            <div className={styles.proof}>
              Tag for proof:
              {[
                [dispute.client_id, clientInfo?.name || "Client"],
                [dispute.musician_id, musicianInfo?.name || "Talent"],
              ].map(([id, name]) => (
                <button key={id} type="button" aria-pressed={tagTarget === id} onClick={() => setTagTarget((t) => (t === id ? "" : id))}>
                  {name} ({roleFor(id)})
                </button>
              ))}
            </div>
          )}
          <form onSubmit={handleSend} className={styles.composer}>
            <input ref={fileInputRef} type="file" accept="image/*" className="hidden" onChange={handleImagePick} />
            <button
              type="button"
              className={styles.tool}
              disabled={isUploading || recorder.recording}
              onClick={() => fileInputRef.current?.click()}
              title="Share a screenshot"
              aria-label="Share a screenshot"
            >
              <ImageIcon aria-hidden="true" />
            </button>
            <button
              type="button"
              className={styles.tool}
              data-recording={recorder.recording ? "" : undefined}
              disabled={isUploading}
              onClick={recorder.recording ? recorder.stop : recorder.start}
              title={recorder.recording ? "Stop recording" : "Record a voice note"}
              aria-label={recorder.recording ? "Stop recording" : "Record a voice note"}
            >
              {recorder.recording ? <Square aria-hidden="true" /> : <Mic aria-hidden="true" />}
            </button>
            {recorder.recording ? (
              <p className={styles.recording}>
                Recording {String(Math.floor(recorder.seconds / 60)).padStart(2, "0")}:{String(recorder.seconds % 60).padStart(2, "0")}
              </p>
            ) : (
              <Input
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                placeholder={isUploading ? "Sending..." : "Type a message..."}
                aria-label="Message"
                disabled={isUploading}
              />
            )}
            <button type="submit" className={styles.send} disabled={isUploading || recorder.recording || !draft.trim()} aria-label="Send">
              {isUploading ? <Loader2 className="animate-spin" /> : <Send aria-hidden="true" />}
            </button>
          </form>
        </>
      )}

      <ResolveDisputeModal
        dispute={dispute}
        clientName={clientInfo?.name || "Client"}
        musicianName={musicianInfo?.name || "Talent"}
        open={resolveOpen}
        onOpenChange={setResolveOpen}
        onResolve={resolve}
      />
    </div>
  );
}
