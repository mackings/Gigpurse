"use client";

import { useState } from "react";
import { useQueries, useQuery } from "@tanstack/react-query";
import { apiGet } from "@/lib/api";
import { useCurrentUser } from "@/hooks/use-current-user";
import { useRealtime } from "@/lib/RealtimeProvider";
import { userInfoQuery, useUserInfo } from "@/hooks/use-user-info";
import { useUserStatus } from "@/hooks/use-user-status";
import PresenceDot from "@/components/ui/presence-dot";
import { LogoLoader } from "@/components/ui/logo-loader";
import { formatMessageTime } from "@/lib/format-time";
import { initials } from "@/lib/utils";
import { Input } from "@/components/ui/input";
import { Search, ShieldAlert } from "lucide-react";
import styles from "./chat.module.css";

function partnerIdFor(msg, myId) {
  return msg.sender_id === myId ? msg.recv_id : msg.sender_id;
}

function otherParty(dispute, myId) {
  return dispute.client_id === myId ? dispute.musician_id : dispute.client_id;
}

// One conversation: who, when, the last thing said, and how many are unread.
function Row({ face, label, time, preview, selected, unread, onClick }) {
  return (
    <button type="button" onClick={onClick} className={styles.row} aria-current={selected ? "true" : undefined} data-unread={unread > 0 ? "" : undefined}>
      {face}
      <span className="min-w-0">
        <span className={styles.line}>
          <strong>{label}</strong>
          <time>{formatMessageTime(time)}</time>
        </span>
        <span className={styles.line}>
          <span className={styles.preview}>{preview}</span>
          {unread > 0 && <span className={styles.count}>{unread > 9 ? "9+" : unread}</span>}
        </span>
      </span>
    </button>
  );
}

function ConversationRow({ partnerId, lastMessage, onSelect, ...row }) {
  const partner = useUserInfo(partnerId);
  const status = useUserStatus(partnerId);
  const label = partner?.name || `User ${partnerId.slice(-6)}`;

  return (
    <Row
      {...row}
      label={label}
      time={lastMessage.timestamp}
      preview={lastMessage.content}
      onClick={() => onSelect(partnerId)}
      face={
        <span className={styles.face}>
          {initials(label)}
          <PresenceDot status={status} className={styles.presence} />
        </span>
      }
    />
  );
}

function DisputeRow({ dispute, myId, onSelect, ...row }) {
  const other = useUserInfo(otherParty(dispute, myId));

  return (
    <Row
      {...row}
      label={other?.name || "Dispute"}
      time={dispute.updated_at}
      preview={`Dispute · ${dispute.moderator_id ? "Moderator joined" : "Waiting for a moderator"}`}
      onClick={() => onSelect(dispute.id)}
      face={
        <span className={`${styles.face} ${styles.trouble}`}>
          <ShieldAlert aria-hidden="true" />
        </span>
      }
    />
  );
}

export default function ChatList({ selectedId, selectedDisputeId, onSelect, onSelectDispute }) {
  const { user } = useCurrentUser();
  const { unreadByPartner, unreadByDispute } = useRealtime();
  const [search, setSearch] = useState("");
  const { data: recent, isLoading, isError, refetch } = useQuery({
    queryKey: ["chats-recent"],
    queryFn: () => apiGet("/chats/recent"),
    enabled: !!user,
  });
  const { data: disputes } = useQuery({
    queryKey: ["disputes"],
    queryFn: () => apiGet("/disputes"),
    enabled: !!user,
  });

  const allConversations = (recent || [])
    .map((msg) => ({ partnerId: partnerIdFor(msg, user?.id), lastMessage: msg }))
    .filter((c, idx, arr) => arr.findIndex((x) => x.partnerId === c.partnerId) === idx);

  // The rows load each person's name; search reads the same copies.
  const people = [...new Set([...allConversations.map((c) => c.partnerId), ...(disputes || []).map((d) => otherParty(d, user?.id))])].filter(Boolean);
  const infos = useQueries({ queries: people.map(userInfoQuery) });
  const nameOf = (id) => infos[people.indexOf(id)]?.data?.name;

  const term = search.trim().toLowerCase();
  const matches = (...texts) => !term || texts.some((t) => t?.toLowerCase().includes(term));
  const conversations = allConversations.filter((c) => matches(nameOf(c.partnerId), c.lastMessage.content));
  const disputeThreads = (disputes || []).filter((d) => matches(nameOf(otherParty(d, user?.id)), d.reason));
  const isEmpty = !conversations.length && !disputeThreads.length;

  return (
    <div className={styles.list}>
      <div className={styles.head}>
        <h1>Messages</h1>
      </div>
      <div className={styles.search}>
        <Search aria-hidden="true" />
        <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search by name or message" aria-label="Search conversations" />
      </div>
      <div className={styles.rows}>
        {isLoading ? (
          <div className={styles.quiet}>
            <LogoLoader size="sm" />
          </div>
        ) : (
          <>
            {disputeThreads.map((d) => (
              <DisputeRow
                key={d.id}
                dispute={d}
                myId={user?.id}
                selected={selectedDisputeId === d.id}
                unread={unreadByDispute[d.id] || 0}
                onSelect={onSelectDispute}
              />
            ))}
            {conversations.map(({ partnerId, lastMessage }) => (
              <ConversationRow
                key={partnerId}
                partnerId={partnerId}
                lastMessage={lastMessage}
                selected={selectedId === partnerId}
                unread={unreadByPartner[partnerId] || 0}
                onSelect={onSelect}
              />
            ))}
            {isError && !recent ? (
              <div className={styles.quiet} role="alert">
                <p>Your conversations didn&apos;t load.</p>
                <button type="button" className={styles.link} onClick={() => refetch()}>
                  Try again
                </button>
              </div>
            ) : (
              isEmpty && <p className={styles.quiet}>{term ? "No matching conversations." : "No conversations yet."}</p>
            )}
          </>
        )}
      </div>
    </div>
  );
}
