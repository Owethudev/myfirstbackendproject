import { buildApiUrl } from "../api.ts";

const PAGE_CATEGORIES: Array<[string, string]> = [
  ["/groups/invitations/", "group-invitation"],
  ["/groups/", "group-details"],
  ["/reset-password/", "reset-password"],
];

export const getTrackedPage = (pathname: string): string | null => {
  if (pathname === "/") return "home";
  if (pathname === "/events") return "events";
  if (pathname === "/groups") return "groups";
  if (pathname === "/groups/new") return "groups";
  if (pathname === "/forgot-password") return "forgot-password";
  for (const [prefix, category] of PAGE_CATEGORIES) {
    if (pathname.startsWith(prefix)) return category;
  }
  return null;
};

export const recordSiteVisit = (page: string) => fetch(buildApiUrl("/api/v1/analytics/visits"), {
  method: "POST",
  credentials: "omit",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ page }),
  keepalive: true,
}).catch(() => undefined);
