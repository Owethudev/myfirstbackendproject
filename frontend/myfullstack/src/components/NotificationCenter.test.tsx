import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { apiClient } from "../services/apiClient.ts";
import { NotificationCenter } from "./NotificationCenter.tsx";

vi.mock("../services/apiClient.ts", () => ({ apiClient: { get: vi.fn() } }));

const asGet = (value: unknown) => value as Awaited<ReturnType<typeof apiClient.get>>;
const user = { id: "member-1", username: "member", email: "member@example.test" };

function CurrentPath() {
  const { pathname } = useLocation();
  return <output data-testid="current-path">{pathname}</output>;
}

describe("NotificationCenter navigation button", () => {
  beforeEach(() => vi.clearAllMocks());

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
    fireEvent(window, new Event("snpl:notifications-updated"));
    expect(await screen.findByRole("button", { name: "Notifications, 2 unread" })).toBeInTheDocument();
  });
});
