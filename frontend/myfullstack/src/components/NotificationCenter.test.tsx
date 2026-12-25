import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, useLocation, useNavigate } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { apiClient } from "../services/apiClient.ts";
import { NotificationCenter } from "./NotificationCenter.tsx";

vi.mock("../services/apiClient.ts", () => ({ apiClient: { get: vi.fn() } }));

const asGet = (value: unknown) => value as Awaited<ReturnType<typeof apiClient.get>>;
const user = { id: "member-1", username: "member", email: "member@example.test" };

function CurrentPath() {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  return <><output data-testid="current-path">{pathname}</output><button type="button" onClick={() => navigate("/groups")}>Back to groups</button></>;
}

describe("NotificationCenter navigation button", () => {
  beforeEach(() => vi.resetAllMocks());

  it("does not let a slower notification summary undo a newer unread count", async () => {
    let finishOld: (value: Awaited<ReturnType<typeof apiClient.get>>) => void = () => {};
    vi.mocked(apiClient.get)
      .mockReturnValueOnce(new Promise((resolve) => { finishOld = resolve; }))
      .mockResolvedValueOnce(asGet({ unreadCount: 0 }));
    render(<MemoryRouter initialEntries={["/groups"]}><NotificationCenter user={user} /></MemoryRouter>);
    expect(apiClient.get).toHaveBeenCalledTimes(1);
    fireEvent(window, new Event("snpl:notifications-updated"));
    await act(async () => { finishOld(asGet({ unreadCount: 4 })); });
    expect(screen.getByRole("button", { name: "Notifications" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Notifications, 4 unread" })).not.toBeInTheDocument();
  });

  it("preserves a confirmed unread count when an update has an invalid count", async () => {
    vi.mocked(apiClient.get)
      .mockResolvedValueOnce(asGet({ unreadCount: 2 }))
      .mockResolvedValueOnce(asGet({ unreadCount: -1 }))
      .mockResolvedValueOnce(asGet({ unreadCount: "99" }))
      .mockResolvedValueOnce(asGet({ unreadCount: 0 }));
    render(<MemoryRouter initialEntries={["/groups"]}><NotificationCenter user={user} /></MemoryRouter>);
    expect(await screen.findByRole("button", { name: "Notifications, 2 unread" })).toBeInTheDocument();
    await act(async () => { fireEvent(window, new Event("snpl:notifications-updated")); });
    expect(screen.getByRole("button", { name: "Notifications, 2 unread" })).toBeInTheDocument();
    await act(async () => { fireEvent(window, new Event("snpl:notifications-updated")); });
    expect(screen.getByRole("button", { name: "Notifications, 2 unread" })).toBeInTheDocument();
    await act(async () => { fireEvent(window, new Event("snpl:notifications-updated")); });
    expect(screen.getByRole("button", { name: "Notifications" })).toBeInTheDocument();
  });

  it("shows unread count and opens the dedicated notifications route", async () => {
    vi.mocked(apiClient.get)
      .mockResolvedValueOnce(asGet({ data: [], unreadCount: 3 }))
      .mockResolvedValue(asGet({ data: [], unreadCount: 2 }));
    render(<MemoryRouter initialEntries={["/groups"]}>
      <NotificationCenter user={user} />
      <CurrentPath />
    </MemoryRouter>);

    const button = await screen.findByRole("button", { name: "Notifications, 3 unread" });
    expect(apiClient.get).toHaveBeenCalledWith("/api/v1/notifications");
    fireEvent.click(button);

    await waitFor(() => expect(screen.getByTestId("current-path")).toHaveTextContent("/notifications"));
    expect(screen.getByRole("button", { name: "Notifications" })).toBeInTheDocument();
    fireEvent(window, new Event("snpl:notifications-updated"));
    expect(screen.getByRole("button", { name: "Notifications" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Back to groups" }));
    expect(await screen.findByRole("button", { name: "Notifications, 2 unread" })).toBeInTheDocument();
  });
});
