import { afterEach, describe, expect, it, vi } from "vitest";
import { getTrackedPage, recordSiteVisit } from "./siteVisitTracker";

describe("site visit tracking", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("maps routes to safe categories and never includes reset or group IDs", () => {
    expect(getTrackedPage("/")).toBe("home");
    expect(getTrackedPage("/groups/507f1f77bcf86cd799439011")).toBe("group-details");
    expect(getTrackedPage("/groups/invitations/invite-123")).toBe("group-invitation");
    expect(getTrackedPage("/reset-password/private-token")).toBe("reset-password");
    expect(getTrackedPage("/admin")).toBeNull();
  });

  it("posts only a page category without cookies or identity", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 202 }));
    vi.stubGlobal("fetch", fetchMock);
    await recordSiteVisit("home");

    expect(fetchMock).toHaveBeenCalledWith("/api/v1/analytics/visits", expect.objectContaining({
      method: "POST",
      credentials: "omit",
      keepalive: true,
      body: JSON.stringify({ page: "home" }),
    }));
  });
});
