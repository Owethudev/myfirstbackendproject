import { useEffect, useState } from "react";
import { Bell } from "lucide-react";
import { useLocation, useNavigate } from "react-router-dom";
import { apiClient } from "../services/apiClient.ts";
import type { UserProfile } from "../types.ts";

type NotificationSummary = { unreadCount?: unknown };

export function NotificationCenter({ user }: { user: UserProfile }) {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const [unreadCount, setUnreadCount] = useState(0);

  useEffect(() => {
    let active = true;
    let latestRequest = 0;
    const loadUnreadCount = () => {
      const request = ++latestRequest;
      apiClient.get("/api/v1/notifications").then((response) => {
        if (!active || request !== latestRequest) return;
        const count = (response as NotificationSummary | null)?.unreadCount;
        if (pathname === "/notifications") {
          setUnreadCount(0);
        } else if (typeof count === "number" && Number.isSafeInteger(count) && count >= 0) {
          setUnreadCount(count);
        }
      }).catch(() => undefined);
    };
    loadUnreadCount();
    window.addEventListener("snpl:notifications-updated", loadUnreadCount);
    return () => {
      active = false;
      window.removeEventListener("snpl:notifications-updated", loadUnreadCount);
    };
  }, [user.id, pathname]);

  return <div className="notification-center">
    <button
      type="button"
      className={`notification-trigger${pathname === "/notifications" ? " is-active" : ""}`}
      aria-label={`Notifications${unreadCount ? `, ${unreadCount} unread` : ""}`}
      aria-current={pathname === "/notifications" ? "page" : undefined}
      title="Notifications"
      onClick={() => { setUnreadCount(0); navigate("/notifications"); }}
    >
      <Bell size={19} aria-hidden="true" />
      {unreadCount > 0 ? <span className="notification-unread-badge" aria-hidden="true">{unreadCount > 99 ? "99+" : unreadCount}</span> : null}
    </button>
  </div>;
}
