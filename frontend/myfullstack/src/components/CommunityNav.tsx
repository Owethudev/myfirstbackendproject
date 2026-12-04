import { useLocation, useNavigate } from "react-router-dom";
import { House, LayoutDashboard, PartyPopper, Users } from "lucide-react";
import type { UserProfile } from "../types.ts";
import { NotificationCenter } from "./NotificationCenter.tsx";

type CommunityNavProps = {
  user: UserProfile | null;
};

export function CommunityNav({ user }: CommunityNavProps) {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const isGroupsPage = pathname.startsWith("/groups");

  return (
    <nav className="community-nav community-nav--single-row" aria-label="Primary navigation" data-tour="community-nav">
      <button
        type="button"
        onClick={() => navigate("/")}
        className={pathname === "/" ? "is-active" : ""}
        aria-label="Feed"
        title="Feed"
        aria-current={pathname === "/" ? "page" : undefined}
      >
        <House size={19} aria-hidden="true" />
      </button>
      <button
        type="button"
        onClick={() => navigate("/events")}
        className={pathname === "/events" ? "is-active" : ""}
        aria-label="Events"
        title="Events"
        aria-current={pathname === "/events" ? "page" : undefined}
      >
        <PartyPopper size={19} aria-hidden="true" />
      </button>
      <button
        type="button"
        onClick={() => navigate("/groups")}
        className={isGroupsPage ? "is-active" : ""}
        aria-label="Groups"
        title="Groups"
        aria-current={isGroupsPage ? "page" : undefined}
      >
        <Users size={19} aria-hidden="true" />
      </button>
      {user?.role === "admin" ? (
        <button
          type="button"
          onClick={() => navigate("/admin")}
          className={`admin-nav-link ${pathname === "/admin" ? "is-active" : ""}`}
          aria-label="Dash"
          title="Dashboard"
          aria-current={pathname === "/admin" ? "page" : undefined}
        >
          <LayoutDashboard size={19} aria-hidden="true" />
        </button>
      ) : null}
      {user ? <NotificationCenter user={user} /> : null}
    </nav>
  );
}
