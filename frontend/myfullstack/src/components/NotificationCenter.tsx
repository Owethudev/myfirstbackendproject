import { useEffect, useState } from "react";
import { Bell, Check, X } from "lucide-react";
import { apiClient } from "../services/apiClient.ts";
import type { UserProfile } from "../types.ts";

type NotificationItem = {
  id: string;
  type: "GROUP_INVITATION" | "GROUP_MEMBERSHIP_REQUEST";
  title: string;
  message: string;
  group: { id: string; name: string } | null;
  invitationId: string | null;
  read: boolean;
  createdAt: string;
};

type NotificationResponse = { data: NotificationItem[]; unreadCount: number };

export function NotificationCenter({ user }: { user: UserProfile }) {
  const [items, setItems] = useState<NotificationItem[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [actionMessage, setActionMessage] = useState("");
  const [busyId, setBusyId] = useState("");

  const refresh = async () => {
    try {
      const result = await apiClient.get("/api/v1/notifications") as NotificationResponse;
      setItems(result.data);
      setUnreadCount(result.unreadCount);
      setError("");
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Unable to load notifications.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    let active = true;
    apiClient.get("/api/v1/notifications").then((response) => {
      if (!active) return;
      const result = response as NotificationResponse;
      setItems(result.data);
      setUnreadCount(result.unreadCount);
      setError("");
    }).catch((requestError: unknown) => {
      if (active) setError(requestError instanceof Error ? requestError.message : "Unable to load notifications.");
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, [user.id]);

  const markRead = async (notification: NotificationItem) => {
    if (notification.read) return;
    try {
      await apiClient.patch(`/api/v1/notifications/${encodeURIComponent(notification.id)}/read`, {});
      setItems((current) => current.map((item) => item.id === notification.id ? { ...item, read: true } : item));
      setUnreadCount((count) => Math.max(0, count - 1));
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

  return <div className="notification-center">
    <button type="button" className="notification-trigger" aria-label={`Notifications${unreadCount ? `, ${unreadCount} unread` : ""}`} aria-expanded={open} onClick={() => { setOpen((value) => !value); setActionMessage(""); }}>
      <Bell size={17} aria-hidden="true" />
      {unreadCount > 0 ? <span className="notification-unread-badge" aria-hidden="true">{unreadCount > 99 ? "99+" : unreadCount}</span> : null}
    </button>
    {open ? <section className="notification-popover" aria-label="Notifications">
      <header className="notification-popover-header"><strong>Notifications</strong><button type="button" aria-label="Close notifications" onClick={() => setOpen(false)}><X size={16} /></button></header>
      {loading ? <p role="status">Loading notifications…</p> : null}
      {error ? <p className="notification-error" role="alert">{error}</p> : null}
      {actionMessage ? <p className="notification-message" role="status">{actionMessage}</p> : null}
      {!loading && !error && items.length === 0 ? <p className="notification-empty">You’re all caught up.</p> : null}
      <ul className="notification-list">
        {items.map((notification) => <li key={notification.id} className={notification.read ? "is-read" : "is-unread"}>
          <div className="notification-copy"><strong>{notification.title}</strong><p>{notification.message}</p>{notification.group ? <span>{notification.group.name}</span> : null}</div>
          <div className="notification-actions">
            {notification.type === "GROUP_INVITATION" && notification.invitationId ? <>
              <button type="button" disabled={Boolean(busyId)} onClick={() => void respond(notification, "ACCEPTED")}>{busyId === notification.id ? "Saving…" : "Accept"}</button>
              <button type="button" disabled={Boolean(busyId)} onClick={() => void respond(notification, "REJECTED")}>Reject</button>
            </> : null}
            {!notification.read ? <button type="button" aria-label="Mark notification read" onClick={() => void markRead(notification)}><Check size={14} /> Read</button> : null}
          </div>
        </li>)}
      </ul>
    </section> : null}
  </div>;
}
