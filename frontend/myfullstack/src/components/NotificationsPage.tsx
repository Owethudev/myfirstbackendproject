import { useEffect, useRef, useState } from "react";
import { Bell, Check } from "lucide-react";
import { apiClient } from "../services/apiClient.ts";
import { getSessionIdentity } from "../services/sessionManager.ts";
import type { UserProfile } from "../types.ts";
import { StateNotice, StateSkeleton } from "./PageStates.tsx";

type NotificationItem = {
  id: string;
  type: "GROUP_INVITATION" | "GROUP_MEMBERSHIP_REQUEST" | "GROUP_DELETION_CONSENT" | "GROUP_DELETION_UPDATE" | "GROUP_REIMBURSEMENT_COMPLETE";
  title: string;
  message: string;
  group: { id: string; name: string } | null;
  invitationId: string | null;
  deletionRequestId: string | null;
  read: boolean;
  createdAt: string;
};

type NotificationResponse = { data: NotificationItem[]; unreadCount: number };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isNonemptyText(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function isNotification(value: unknown): value is NotificationItem {
  return isRecord(value)
    && isNonemptyText(value.id)
    && ["GROUP_INVITATION", "GROUP_MEMBERSHIP_REQUEST", "GROUP_DELETION_CONSENT", "GROUP_DELETION_UPDATE", "GROUP_REIMBURSEMENT_COMPLETE"].some((type) => type === value.type)
    && isNonemptyText(value.title) && isNonemptyText(value.message)
    && (value.group === null || (isRecord(value.group) && isNonemptyText(value.group.id) && isNonemptyText(value.group.name)))
    && (value.invitationId === null || isNonemptyText(value.invitationId))
    && (value.deletionRequestId === null || isNonemptyText(value.deletionRequestId))
    && typeof value.read === "boolean"
    && typeof value.createdAt === "string" && Number.isFinite(Date.parse(value.createdAt));
}

function parseNotifications(value: unknown): NotificationResponse {
  if (!isRecord(value) || value.success === false
    || !Array.isArray(value.data) || !value.data.every(isNotification)
    || typeof value.unreadCount !== "number" || !Number.isSafeInteger(value.unreadCount) || value.unreadCount < 0
    || new Set(value.data.map((item) => item.id)).size !== value.data.length) {
    throw new Error("The notifications list couldn’t load correctly. Please try again.");
  }
  return { data: value.data, unreadCount: value.unreadCount };
}

// A successful HTTP response alone does not confirm that a read was recorded.
function requireMarkAllReadReceipt(value: unknown) {
  if (!isRecord(value) || value.success !== true || !isRecord(value.data)
    || typeof value.data.markedCount !== "number" || !Number.isSafeInteger(value.data.markedCount)
    || value.data.markedCount < 0) {
    throw new Error("We couldn’t confirm notifications were marked as read. Refresh notifications to check their status.");
  }
}

function requireMarkReadReceipt(value: unknown, notificationId: string) {
  if (!isRecord(value) || value.success !== true || !isRecord(value.data)
    || value.data.id !== notificationId || value.data.read !== true
    || typeof value.data.readAt !== "string" || !Number.isFinite(Date.parse(value.data.readAt))) {
    throw new Error("We couldn’t confirm the notification was marked as read. Refresh notifications to check its status.");
  }
}

// The decision endpoints return the updated resource, not just a success message.
function confirmedDecisionMessage(
  value: unknown,
  notification: NotificationItem,
  expectedId: string,
  matchesDecision: (data: Record<string, unknown>) => boolean,
): string | undefined {
  if (!isRecord(value) || value.success !== true || !isRecord(value.data)
    || value.data.id !== expectedId || !isNonemptyText(value.data.groupId)
    || (notification.group !== null && value.data.groupId !== notification.group.id)
    || !matchesDecision(value.data)) {
    throw new Error("We couldn’t confirm your response. Refresh notifications before trying again.");
  }
  return isNonemptyText(value.message) ? value.message : undefined;
}

export function NotificationsPage({ user }: { user: UserProfile }) {
  const sessionIdentity = getSessionIdentity();
  // Do not keep another session's rows, action feedback or pending states
  // visible while the next session's notifications are loading.
  return <NotificationsSession key={JSON.stringify([user.id, sessionIdentity])} user={user} sessionIdentity={sessionIdentity} />;
}

function NotificationsSession({ user, sessionIdentity }: { user: UserProfile; sessionIdentity: string }) {
  const [items, setItems] = useState<NotificationItem[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [attempt, setAttempt] = useState(0);
  const [error, setError] = useState("");
  const [actionMessage, setActionMessage] = useState("");
  const [busyId, setBusyId] = useState("");
  const [readingId, setReadingId] = useState("");
  const readInFlight = useRef(false);
  const pageHeading = useRef<HTMLHeadingElement>(null);
  const sessionIsCurrent = () => getSessionIdentity() === sessionIdentity;
  const actionsLocked = loading || Boolean(error) || Boolean(busyId) || Boolean(readingId);

  const refresh = async () => {
    if (!sessionIsCurrent()) return;
    try {
      const response = await apiClient.get("/api/v1/notifications");
      if (!sessionIsCurrent()) return;
      const result = parseNotifications(response);
      setItems(result.data);
      setUnreadCount(result.unreadCount);
      if (result.unreadCount > 0) {
        const receipt = await apiClient.patch("/api/v1/notifications/read", {});
        if (!sessionIsCurrent()) return;
        requireMarkAllReadReceipt(receipt);
        setItems(result.data.map((item) => ({ ...item, read: true })));
        setUnreadCount(0);
      }
      window.dispatchEvent(new Event("snpl:notifications-updated"));
      setError("");
    } catch (requestError) {
      if (!sessionIsCurrent()) return;
      setError(requestError instanceof Error ? requestError.message : "Unable to load notifications.");
      window.dispatchEvent(new Event("snpl:notifications-updated"));
    } finally {
      if (sessionIsCurrent()) setLoading(false);
    }
  };

  useEffect(() => {
    let active = true;
    const isCurrent = () => active && getSessionIdentity() === sessionIdentity;
    const loadAndMarkSeen = async () => {
      if (!isCurrent()) return;
      try {
        const response = await apiClient.get("/api/v1/notifications");
        if (!isCurrent()) return;
        const result = parseNotifications(response);
        setItems(result.data);
        setUnreadCount(result.unreadCount);
        if (result.unreadCount > 0) {
          const receipt = await apiClient.patch("/api/v1/notifications/read", {});
          if (!isCurrent()) return;
          requireMarkAllReadReceipt(receipt);
          setItems(result.data.map((item) => ({ ...item, read: true })));
          setUnreadCount(0);
        }
        window.dispatchEvent(new Event("snpl:notifications-updated"));
        setError("");
      } catch (requestError) {
        if (isCurrent()) {
          setError(requestError instanceof Error ? requestError.message : "Unable to load notifications.");
          window.dispatchEvent(new Event("snpl:notifications-updated"));
        }
      } finally {
        if (isCurrent()) setLoading(false);
      }
    };
    void loadAndMarkSeen();
    return () => { active = false; };
  }, [user.id, sessionIdentity, attempt]);

  const markRead = async (notification: NotificationItem) => {
    if (notification.read || actionsLocked || readInFlight.current || !sessionIsCurrent()) return;
    readInFlight.current = true;
    pageHeading.current?.focus();
    setReadingId(notification.id);
    try {
      const receipt = await apiClient.patch(`/api/v1/notifications/${encodeURIComponent(notification.id)}/read`, {});
      if (!sessionIsCurrent()) return;
      requireMarkReadReceipt(receipt, notification.id);
      setItems((current) => current.map((item) => item.id === notification.id ? { ...item, read: true } : item));
      setUnreadCount((count) => Math.max(0, count - 1));
      window.dispatchEvent(new Event("snpl:notifications-updated"));
    } catch (requestError) {
      if (!sessionIsCurrent()) return;
      setError(requestError instanceof Error ? requestError.message : "Unable to update notification.");
      window.dispatchEvent(new Event("snpl:notifications-updated"));
    } finally {
      readInFlight.current = false;
      if (sessionIsCurrent()) setReadingId("");
    }
  };

  const respond = async (notification: NotificationItem, decision: "ACCEPTED" | "REJECTED") => {
    if (!notification.invitationId || actionsLocked || readInFlight.current || !sessionIsCurrent()) return;
    setBusyId(notification.id);
    setActionMessage("");
    setError("");
    try {
      const result = await apiClient.post(`/api/v1/groups/invitations/${encodeURIComponent(notification.invitationId)}/decision`, { decision });
      if (!sessionIsCurrent()) return;
      const message = confirmedDecisionMessage(result, notification, notification.invitationId,
        (data) => data.status === decision && data.membershipStatus === (decision === "ACCEPTED" ? "APPROVED" : null));
      setActionMessage(message || "Invitation updated.");
      await refresh();
    } catch (requestError) {
      if (!sessionIsCurrent()) return;
      setError(requestError instanceof Error ? requestError.message : "Unable to respond to invitation.");
    } finally {
      if (sessionIsCurrent()) setBusyId("");
    }
  };

  const respondToDeletion = async (notification: NotificationItem, decision: "ACCEPTED" | "DECLINED") => {
    if (!notification.deletionRequestId || actionsLocked || readInFlight.current || !sessionIsCurrent()) return;
    setBusyId(notification.id);
    setActionMessage("");
    setError("");
    try {
      const result = await apiClient.patch(`/api/v1/groups/deletion-requests/${encodeURIComponent(notification.deletionRequestId)}/decision`, { decision });
      if (!sessionIsCurrent()) return;
      const message = confirmedDecisionMessage(result, notification, notification.deletionRequestId, (data) => {
        if (!Array.isArray(data.members)) return false;
        const ownVotes = data.members.filter((member) => isRecord(member) && member.userId === user.id);
        return ownVotes.length === 1 && ownVotes[0].status === decision;
      });
      setActionMessage(message || "Your group deletion response has been recorded.");
      await refresh();
    } catch (requestError) {
      if (!sessionIsCurrent()) return;
      setError(requestError instanceof Error ? requestError.message : "Unable to respond to the deletion request.");
    } finally {
      if (sessionIsCurrent()) setBusyId("");
    }
  };

  return <main className="notifications-page">
    <div className="notifications-page-inner">
      <header className="notifications-page-heading">
        <p className="group-form-eyebrow">YOUR ACCOUNT</p>
        <h1 ref={pageHeading} tabIndex={-1}>Notifications</h1>
        <p>Invitations and updates from your SNPL groups.</p>
      </header>
      <section className="notifications-page-content" aria-label="Your notifications">
        {!loading && !error ? <p className="notifications-unread-count" aria-live="polite">{unreadCount} unread</p> : null}
        {loading ? <StateSkeleton label="Loading notifications…" layout="list" cardHeight="compact" /> : null}
        {error && !loading ? (
          <StateNotice variant="error" title="Notifications unavailable" message={error}>
            <button className="group-filter-button" type="button" onClick={() => {
              pageHeading.current?.focus();
              setLoading(true);
              setError("");
              setAttempt((value) => value + 1);
            }}>Try again</button>
          </StateNotice>
        ) : null}
        {actionMessage ? <p className="notification-message" role="status">{actionMessage}</p> : null}
        {!loading && !error && items.length === 0 ? (
          <StateNotice icon={Bell} title="You’re all caught up." message="New invitations and group updates will appear here." />
        ) : null}
        <ul className="notification-list">
          {items.map((notification) => <li key={notification.id} className={notification.read ? "is-read" : "is-unread"}>
            <div className="notification-copy"><strong>{notification.title}</strong><p>{notification.message}</p>{notification.group ? <span>{notification.group.name}</span> : null}</div>
            <div className="notification-actions">
              {notification.type === "GROUP_INVITATION" && notification.invitationId ? <>
                <button type="button" disabled={actionsLocked} onClick={() => void respond(notification, "ACCEPTED")}>{busyId === notification.id ? "Saving…" : "Accept"}</button>
                <button type="button" disabled={actionsLocked} onClick={() => void respond(notification, "REJECTED")}>Reject</button>
              </> : null}
              {notification.type === "GROUP_DELETION_CONSENT" && notification.deletionRequestId ? <>
                <button type="button" disabled={actionsLocked} onClick={() => void respondToDeletion(notification, "ACCEPTED")}>{busyId === notification.id ? "Saving…" : "Accept and reimburse me"}</button>
                <button type="button" disabled={actionsLocked} onClick={() => void respondToDeletion(notification, "DECLINED")}>Decline deletion</button>
              </> : null}
              {!notification.read ? <button type="button" aria-label="Mark notification read" disabled={actionsLocked} onClick={() => void markRead(notification)}><Check size={14} /> {readingId === notification.id ? "Marking…" : "Read"}</button> : null}
            </div>
          </li>)}
        </ul>
      </section>
    </div>
  </main>;
}
