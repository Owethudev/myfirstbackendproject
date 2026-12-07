import { useEffect, useState } from "react";
import { Bell, Check } from "lucide-react";
import { apiClient } from "../services/apiClient.ts";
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

export function NotificationsPage({ user }: { user: UserProfile }) {
  const [items, setItems] = useState<NotificationItem[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [attempt, setAttempt] = useState(0);
  const [error, setError] = useState("");
  const [actionMessage, setActionMessage] = useState("");
  const [busyId, setBusyId] = useState("");

  const refresh = async () => {
    try {
      const result = await apiClient.get("/api/v1/notifications") as NotificationResponse;
      if (result.unreadCount > 0) {
        await apiClient.patch("/api/v1/notifications/read", {});
        setItems(result.data.map((item) => ({ ...item, read: true })));
        setUnreadCount(0);
      } else {
        setItems(result.data);
        setUnreadCount(0);
      }
      window.dispatchEvent(new Event("snpl:notifications-updated"));
      setError("");
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Unable to load notifications.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    let active = true;
    const loadAndMarkSeen = async () => {
      try {
        const response = await apiClient.get("/api/v1/notifications");
        if (!active) return;
        const result = response as NotificationResponse;
        setItems(result.data);
        setUnreadCount(result.unreadCount);
        if (result.unreadCount > 0) {
          await apiClient.patch("/api/v1/notifications/read", {});
          if (!active) return;
          setItems(result.data.map((item) => ({ ...item, read: true })));
          setUnreadCount(0);
        }
        window.dispatchEvent(new Event("snpl:notifications-updated"));
        setError("");
      } catch (requestError) {
        if (active) {
          setError(requestError instanceof Error ? requestError.message : "Unable to load notifications.");
          window.dispatchEvent(new Event("snpl:notifications-updated"));
        }
      } finally {
        if (active) setLoading(false);
      }
    };
    void loadAndMarkSeen();
    return () => { active = false; };
  }, [user.id, attempt]);

  const markRead = async (notification: NotificationItem) => {
    if (notification.read) return;
    try {
      await apiClient.patch(`/api/v1/notifications/${encodeURIComponent(notification.id)}/read`, {});
      setItems((current) => current.map((item) => item.id === notification.id ? { ...item, read: true } : item));
      setUnreadCount((count) => Math.max(0, count - 1));
      window.dispatchEvent(new Event("snpl:notifications-updated"));
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Unable to update notification.");
    }
  };

  const respond = async (notification: NotificationItem, decision: "ACCEPTED" | "REJECTED") => {
    if (!notification.invitationId || busyId) return;
    setBusyId(notification.id);
    setActionMessage("");
    setError("");
    try {
      const result = await apiClient.post(`/api/v1/groups/invitations/${encodeURIComponent(notification.invitationId)}/decision`, { decision }) as { message?: string };
      setActionMessage(result.message || "Invitation updated.");
      await refresh();
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Unable to respond to invitation.");
    } finally {
      setBusyId("");
    }
  };

  const respondToDeletion = async (notification: NotificationItem, decision: "ACCEPTED" | "DECLINED") => {
    if (!notification.deletionRequestId || busyId) return;
    setBusyId(notification.id);
    setActionMessage("");
    setError("");
    try {
      const result = await apiClient.patch(`/api/v1/groups/deletion-requests/${encodeURIComponent(notification.deletionRequestId)}/decision`, { decision }) as { message?: string };
      setActionMessage(result.message || "Your group deletion response has been recorded.");
      await refresh();
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Unable to respond to the deletion request.");
    } finally {
      setBusyId("");
    }
  };

  return <main className="notifications-page">
    <div className="notifications-page-inner">
      <header className="notifications-page-heading">
        <p className="group-form-eyebrow">YOUR ACCOUNT</p>
        <h1>Notifications</h1>
        <p>Invitations and updates from your SNPL groups.</p>
      </header>
      <section className="notifications-page-content" aria-label="Your notifications">
        {!loading && !error ? <p className="notifications-unread-count" aria-live="polite">{unreadCount} unread</p> : null}
        {loading ? <StateSkeleton label="Loading notifications…" layout="list" cardHeight="compact" /> : null}
        {error && !loading ? (
          <StateNotice variant="error" title="Notifications unavailable" message={error}>
            <button className="group-filter-button" type="button" onClick={() => {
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
                <button type="button" disabled={Boolean(busyId)} onClick={() => void respond(notification, "ACCEPTED")}>{busyId === notification.id ? "Saving…" : "Accept"}</button>
                <button type="button" disabled={Boolean(busyId)} onClick={() => void respond(notification, "REJECTED")}>Reject</button>
              </> : null}
              {notification.type === "GROUP_DELETION_CONSENT" && notification.deletionRequestId ? <>
                <button type="button" disabled={Boolean(busyId)} onClick={() => void respondToDeletion(notification, "ACCEPTED")}>{busyId === notification.id ? "Saving…" : "Accept and reimburse me"}</button>
                <button type="button" disabled={Boolean(busyId)} onClick={() => void respondToDeletion(notification, "DECLINED")}>Decline deletion</button>
              </> : null}
              {!notification.read ? <button type="button" aria-label="Mark notification read" onClick={() => void markRead(notification)}><Check size={14} /> Read</button> : null}
            </div>
          </li>)}
        </ul>
      </section>
    </div>
  </main>;
}
