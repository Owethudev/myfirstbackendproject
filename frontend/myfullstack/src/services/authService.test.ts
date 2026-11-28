import { afterEach, describe, expect, it, vi } from "vitest";
import { authService } from "./authService";
import {
  clearAuthState,
  getStoredToken,
  getStoredUser,
  isAuthenticated,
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
