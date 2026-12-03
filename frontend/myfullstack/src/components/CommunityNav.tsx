import { useLocation, useNavigate } from "react-router-dom";
import type { UserProfile } from "../types.ts";
import { NotificationCenter } from "./NotificationCenter.tsx";

type CommunityNavProps = {
  user: UserProfile | null;
};

export function CommunityNav({ user }: CommunityNavProps) {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const isGroupsPage = pathname.startsWith("/groups") && pathname !== "/groups/new";

  return (
    <nav className="community-nav" aria-label="Primary navigation">
      <button
        type="button"
        onClick={() => navigate("/")}
        className={pathname === "/" ? "is-active" : ""}
        aria-current={pathname === "/" ? "page" : undefined}
      >
        Feed
      </button>
      <button
        type="button"
        onClick={() => navigate("/events")}
        className={pathname === "/events" ? "is-active" : ""}
        aria-current={pathname === "/events" ? "page" : undefined}
      >
        Events
      </button>
      <button
        type="button"
        onClick={() => navigate("/groups")}
        className={isGroupsPage ? "is-active" : ""}
        aria-current={isGroupsPage ? "page" : undefined}
      >
        Groups
      </button>
      {user ? (
        <button
          type="button"
          onClick={() => navigate("/groups/new")}
          className={pathname === "/groups/new" ? "is-active" : ""}
          aria-current={pathname === "/groups/new" ? "page" : undefined}
        >
          Create group
        </button>
      ) : null}
      {user?.role === "admin" ? (
        <button
          type="button"
          onClick={() => navigate("/admin")}
          className={`admin-nav-link ${pathname === "/admin" ? "is-active" : ""}`}
          aria-current={pathname === "/admin" ? "page" : undefined}
        >
          Dash
        </button>
      ) : null}
      {user ? <NotificationCenter user={user} /> : null}
    </nav>
  );
}
