import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AppRoutes } from "./App.tsx";
import { markAppTourCompleted } from "./services/appTour.ts";
import { clearAuthState, getStoredUser, persistAuthState } from "./services/sessionManager.ts";

vi.mock("./components/OrbitalScene.tsx", () => ({ OrbitalScene: () => null }));

const first = { id: "fixture-first", username: "First member", email: "first@example.test" };
const next = { id: "fixture-next", username: "Next member", email: "next@example.test" };
const row = {
  id: "fixture-notification", type: "GROUP_INVITATION", title: "First member invitation",
  message: "Synthetic invitation to the first member.",
  group: { id: "fixture-group", name: "Synthetic group" },
  invitationId: "fixture-invitation", deletionRequestId: null, read: true, createdAt: "2026-12-03T10:00:00Z",
};
const nextRow = { ...row, id: "next-notification", title: "Next member invitation", message: "Synthetic invitation to the next member.", invitationId: "next-invitation" };
const list = (items: unknown[], unreadCount = 0) => Response.json({ success: true, data: items, unreadCount });
const pathOf = (input: RequestInfo | URL) => new URL(String(input), "https://example.test").pathname;
const mount = (path = "/notifications") => render(<MemoryRouter initialEntries={[path]}><AppRoutes /></MemoryRouter>);
const pendingResponse = () => {
  let finish!: (response: Response) => void;
  const promise = new Promise<Response>((resolve) => { finish = resolve; });
  return { promise, finish };
};

describe("notification session replacement in the app", () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    persistAuthState(first);
    markAppTourCompleted(first);
    markAppTourCompleted(next);
  });
  afterEach(() => { vi.unstubAllGlobals(); clearAuthState(); });

  it("removes old private rows immediately while the next member's list is still loading", async () => {
    const pending = pendingResponse();
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) =>
      pathOf(input).endsWith("/notifications")
        ? getStoredUser()?.id === first.id ? list([row]) : pending.promise.then((response) => response.clone())
        : Response.json({ currentPage: 1, hasNextPage: false, items: [] })
    ));
    mount();
    expect(await screen.findByText(row.title)).toBeVisible();
    act(() => persistAuthState({ ...first, username: "Refreshed member" }));
    expect(screen.getByText(row.title)).toBeVisible();
    act(() => persistAuthState(next, { newSession: true }));
    expect(screen.queryByText(row.title)).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Accept" })).not.toBeInTheDocument();
    await act(async () => { pending.finish(list([nextRow])); });
    expect(await screen.findByText(nextRow.title)).toBeVisible();
  });

  it("clears the notification list on a fresh same-account login", async () => {
    const pending = pendingResponse();
    let newSession = false;
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) =>
      pathOf(input).endsWith("/notifications")
        ? newSession ? pending.promise.then((response) => response.clone()) : list([row])
        : Response.json({ currentPage: 1, hasNextPage: false, items: [] })
    ));
    mount();
    expect(await screen.findByText(row.title)).toBeVisible();
    newSession = true;
    act(() => persistAuthState(first, { newSession: true }));
    expect(screen.queryByText(row.title)).not.toBeInTheDocument();
    await act(async () => { pending.finish(list([])); });
    expect(await screen.findByText("You’re all caught up.")).toBeVisible();
  });

  it.each([200,400])("does not let a late invitation %d response affect the next session", async (status) => {
    const pending = pendingResponse();
    const requests: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const path = pathOf(input);
      requests.push(`${getStoredUser()?.id}:${init?.method ?? "GET"}:${path}`);
      if (path.endsWith("/decision")) return pending.promise;
      if (path.endsWith("/notifications")) return list(getStoredUser()?.id === first.id ? [row] : [nextRow]);
      if (path.endsWith("/notifications/read")) return Response.json({ success: true, data: { markedCount: 1 } });
      return Response.json({ currentPage: 1, hasNextPage: false, items: [] });
    }));
    mount();
    fireEvent.click(await screen.findByRole("button", { name: "Accept" }));
    await waitFor(() => expect(requests.some((request) => request.includes("POST") && request.endsWith("/decision"))).toBe(true));
    act(() => persistAuthState(next, { newSession: true }));
    expect(await screen.findByText(nextRow.title)).toBeVisible();
    expect(screen.getByRole("button", { name: "Accept" })).toBeEnabled();
    const before = requests.filter((request) => request.startsWith(next.id) && request.includes("/notifications")).length;
    await act(async () => {
      pending.finish(Response.json({
        success: status === 200, message: "Obsolete invitation response",
        data: { id: row.invitationId, groupId: row.group.id, status: "ACCEPTED", membershipStatus: "APPROVED" },
      }, { status }));
    });
    expect(screen.queryByText("Obsolete invitation response")).not.toBeInTheDocument();
    expect(screen.getByText(nextRow.title)).toBeVisible();
    expect(requests.filter((request) => request.startsWith(next.id) && request.includes("/notifications"))).toHaveLength(before);
  });

  it("does not mark the next member's notifications as read when a previous refresh finishes late", async () => {
    const pending = pendingResponse();
    let refreshing = false;
    let refreshStarted = false;
    const markAll = vi.fn();
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
      const path = pathOf(input);
      if (path.endsWith("/decision")) {
        refreshing = true;
        return Response.json({
          success: true, message: "Invitation accepted.",
          data: { id: row.invitationId, groupId: row.group.id, status: "ACCEPTED", membershipStatus: "APPROVED" },
        });
      }
      if (path.endsWith("/notifications")) {
        if (getStoredUser()?.id === next.id) return list([nextRow]);
        if (refreshing) { refreshStarted = true; return pending.promise; }
        return list([row]);
      }
      if (path.endsWith("/notifications/read")) {
        markAll(getStoredUser()?.id);
        return Response.json({ success: true, data: { markedCount: 1 } });
      }
      return Response.json({ currentPage: 1, hasNextPage: false, items: [] });
    }));
    mount();
    fireEvent.click(await screen.findByRole("button", { name: "Accept" }));
    await waitFor(() => expect(refreshStarted).toBe(true));
    act(() => persistAuthState(next, { newSession: true }));
    expect(await screen.findByText(nextRow.title)).toBeVisible();
    await act(async () => { pending.finish(list([{ ...row, read: false }], 1)); });
    expect(markAll).not.toHaveBeenCalled();
    expect(screen.queryByText("Invitation accepted.")).not.toBeInTheDocument();
    expect(screen.getByText(nextRow.title)).toBeVisible();
  });

  it.each([200,400])("ignores an obsolete deletion decision response (%d)", async (status) => {
    const pending = pendingResponse();
    const deletion = { ...row, type: "GROUP_DELETION_CONSENT", invitationId: null, deletionRequestId: "fixture-deletion" };
    let called = false;
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
      const path = pathOf(input);
      if (path.endsWith("/decision")) { called = true; return pending.promise; }
      if (path.endsWith("/notifications")) return list(getStoredUser()?.id === first.id ? [deletion] : [nextRow]);
      return Response.json({ currentPage: 1, hasNextPage: false, items: [] });
    }));
    mount();
    fireEvent.click(await screen.findByRole("button", { name: "Decline deletion" }));
    await waitFor(() => expect(called).toBe(true));
    act(() => persistAuthState(next, { newSession: true }));
    expect(await screen.findByText(nextRow.title)).toBeVisible();
    await act(async () => {
      pending.finish(Response.json({
        success: status === 200, message: "Obsolete deletion response",
        data: { id: deletion.deletionRequestId, groupId: deletion.group.id, members: [{ userId: first.id, status: "DECLINED" }] },
      }, { status }));
    });
    expect(screen.queryByText("Obsolete deletion response")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Accept" })).toBeEnabled();
  });

  it("ignores an obsolete individual-read acknowledgement without requesting the next session's unread count", async () => {
    const pending = pendingResponse();
    let called = false;
    let nextGets = 0;
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
      const path = pathOf(input);
      if (path.endsWith("/fixture-notification/read")) { called = true; return pending.promise; }
      if (path.endsWith("/notifications")) {
        if (getStoredUser()?.id === next.id) { nextGets++; return list([nextRow]); }
        return list([{ ...row, read: false }]);
      }
      return Response.json({ currentPage: 1, hasNextPage: false, items: [] });
    }));
    mount();
    fireEvent.click(await screen.findByRole("button", { name: "Mark notification read" }));
    await waitFor(() => expect(called).toBe(true));
    act(() => persistAuthState(next, { newSession: true }));
    expect(await screen.findByText(nextRow.title)).toBeVisible();
    const before = nextGets;
    await act(async () => {
      pending.finish(Response.json({ success: true, data: { id: row.id, read: true, readAt: row.createdAt } }));
    });
    expect(nextGets).toBe(before);
    expect(screen.getByText(nextRow.title)).toBeVisible();
  });

  it("does not expose the previous member's unread badge while the next count loads", async () => {
    const pending = pendingResponse();
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) =>
      pathOf(input).endsWith("/notifications")
        ? getStoredUser()?.id === first.id ? list([], 4) : pending.promise.then((response) => response.clone())
        : Response.json({ currentPage: 1, hasNextPage: false, items: [] })
    ));
    mount("/");
    expect(await screen.findByRole("button", { name: "Notifications, 4 unread" })).toBeVisible();
    act(() => persistAuthState(next, { newSession: true }));
    expect(screen.getByRole("button", { name: "Notifications" })).toBeVisible();
    expect(screen.queryByRole("button", { name: "Notifications, 4 unread" })).not.toBeInTheDocument();
    await act(async () => { pending.finish(list([], 1)); });
    expect(await screen.findByRole("button", { name: "Notifications, 1 unread" })).toBeVisible();
  });
});
