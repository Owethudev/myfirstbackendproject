import { afterEach, describe, expect, it, vi } from "vitest";
import { authService } from "./authService";
import {
  clearAuthState,
  getStoredToken,
  getStoredUser,
  isAuthenticated,
  persistAuthState,
} from "./sessionManager";

const jsonResponse = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });

afterEach(() => {
  vi.unstubAllGlobals();
  clearAuthState();
  localStorage.clear();
});

describe("cookie-backed auth client", () => {
  it("stores only the user profile after login and includes credentials", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      jsonResponse({
        user: {
          id: "user-1",
          username: "member",
          email: "member@example.test",
          role: "user",
        },
      }),
    );
    vi.stubGlobal("fetch", fetchMock);

    await authService.login({ email: "member@example.test", password: "secret" });

    expect(fetchMock.mock.calls[0][1]).toMatchObject({ credentials: "include" });
    expect(getStoredUser()?.id).toBe("user-1");
    expect(getStoredToken()).toBeNull();
    expect(localStorage.getItem("snpl_session_id")).toBeNull();
    expect(isAuthenticated()).toBe(true);
  });

  it("uses a legacy bearer token once to migrate it, then removes it from storage", async () => {
    localStorage.setItem(
      "snpl_user",
      JSON.stringify({ id: "user-1", username: "member", email: "member@example.test" }),
    );
    localStorage.setItem("snpl_token", "legacy-jwt");
    localStorage.setItem("snpl_session_id", "legacy-session");
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ success: true }));
    vi.stubGlobal("fetch", fetchMock);

    await authService.fetchJson("/api/v1/users/session");

    expect(fetchMock.mock.calls[0][1]).toMatchObject({
      credentials: "include",
      headers: expect.objectContaining({ Authorization: "Bearer legacy-jwt" }),
    });
    expect(getStoredToken()).toBeNull();
    expect(localStorage.getItem("snpl_session_id")).toBeNull();
    expect(getStoredUser()?.id).toBe("user-1");
    expect(isAuthenticated()).toBe(true);
  });
});

describe("session changes during API requests", () => {
  const member = { id: "user-1", username: "member", email: "member@example.test" };
  const other = { id: "user-2", username: "other", email: "other@example.test" };
  const pendingResponse = () => {
    let complete!: (response: Response) => void;
    const fetchMock = vi.fn().mockImplementation(() => new Promise<Response>((resolve) => { complete = resolve; }));
    vi.stubGlobal("fetch", fetchMock);
    return (status: number) => complete(jsonResponse({ message: "Session expired.", success: status === 200 }, status));
  };

  it("does not sign out the next member for a late 401", async () => {
    persistAuthState(member);
    const complete = pendingResponse();
    const request = authService.fetchJson("/api/v1/groups/mine");
    persistAuthState(other);
    const expired = vi.fn();
    window.addEventListener("auth:session-expired", expired, { once: true });
    try {
      complete(401);
      await expect(request).rejects.toThrow("Session expired.");
      expect(getStoredUser()?.id).toBe(other.id);
      expect(isAuthenticated()).toBe(true);
      expect(expired).not.toHaveBeenCalled();
    } finally {
      window.removeEventListener("auth:session-expired", expired);
    }
  });

  it("does not expire a newly signed-in session for the same member after logout", async () => {
    persistAuthState(member);
    const complete = pendingResponse();
    const request = authService.fetchJson("/api/v1/groups/mine");
    clearAuthState();
    persistAuthState(member);
    complete(401);
    await expect(request).rejects.toThrow("Session expired.");
    expect(isAuthenticated()).toBe(true);
  });

  it("does not expire a fresh login for the same account", async () => {
    persistAuthState(member);
    const complete = pendingResponse();
    const request = authService.fetchJson("/api/v1/groups/mine");
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(jsonResponse({ user: member })));
    await authService.login({ email: member.email, password: "fixture-password" });
    complete(401);
    await expect(request).rejects.toThrow("Session expired.");
    expect(isAuthenticated()).toBe(true);
  });

  it("ignores a 401 from a session replaced in another tab", async () => {
    persistAuthState(member);
    const complete = pendingResponse();
    const request = authService.fetchJson("/api/v1/groups/mine");
    localStorage.setItem("snpl_session_revision", String(Number(localStorage.getItem("snpl_session_revision")) + 1));
    complete(401);
    await expect(request).rejects.toThrow("Session expired.");
    expect(isAuthenticated()).toBe(true);
  });

  it("still expires the current session after a same-member profile refresh", async () => {
    persistAuthState(member);
    const complete = pendingResponse();
    const request = authService.fetchJson("/api/v1/groups/mine");
    persistAuthState({ ...member, username: "updated" });
    complete(401);
    await expect(request).rejects.toThrow("Session expired.");
    expect(isAuthenticated()).toBe(false);
  });

  it("does not expire a signed-in session after a guest request fails late", async () => {
    const complete = pendingResponse();
    const request = authService.fetchJson("/api/v1/groups/mine");
    persistAuthState(member);
    complete(401);
    await expect(request).rejects.toThrow("Session expired.");
    expect(isAuthenticated()).toBe(true);
  });

  it("does not remove legacy credentials from a different session on late success", async () => {
    localStorage.setItem("snpl_user", JSON.stringify(member));
    localStorage.setItem("snpl_token", "legacy-old");
    const complete = pendingResponse();
    const request = authService.fetchJson("/api/v1/users/session");
    persistAuthState(other);
    localStorage.setItem("snpl_token", "legacy-new");
    localStorage.setItem("snpl_session_id", "new-session");
    complete(200);
    await expect(request).resolves.toMatchObject({ success: true });
    expect(getStoredUser()?.id).toBe(other.id);
    expect(getStoredToken()).toBe("legacy-new");
    expect(localStorage.getItem("snpl_session_id")).toBe("new-session");
  });
});
