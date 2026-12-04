import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { apiClient } from "../services/apiClient.ts";
import { NotificationsPage } from "./NotificationsPage.tsx";

vi.mock("../services/apiClient.ts", () => ({ apiClient: { get: vi.fn(), post: vi.fn(), patch: vi.fn() } }));

const asGet = (value: unknown) => value as Awaited<ReturnType<typeof apiClient.get>>;
const asPost = (value: unknown) => value as Awaited<ReturnType<typeof apiClient.post>>;
const user = { id: "member-1", username: "member", email: "member@example.test" };
const invitation = {
  id: "notification-1", type: "GROUP_INVITATION" as const, title: "Group invitation",
  message: "A member invited you to join Weekend hikers.", group: { id: "group-1", name: "Weekend hikers" },
  invitationId: "invitation-1", read: false, createdAt: "2026-12-03T10:00:00Z",
};

describe("NotificationsPage", () => {
  beforeEach(() => vi.clearAllMocks());

  it("renders invitations and accepts through the group API", async () => {
    let invitationPending = true;
    vi.mocked(apiClient.get).mockImplementation(async () => asGet({
      data: invitationPending ? [invitation] : [],
      unreadCount: invitationPending ? 1 : 0,
    }));
    vi.mocked(apiClient.post).mockImplementation(async () => {
      invitationPending = false;
      return asPost({ message: "Invitation accepted. The group owner must approve your membership request." });
    });
    render(<NotificationsPage user={user} />);

    expect(await screen.findByRole("heading", { name: "Notifications" })).toBeInTheDocument();
    expect(await screen.findByText(/invited you to join weekend hikers/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Accept" }));
    await waitFor(() => expect(apiClient.post).toHaveBeenCalledWith(
      "/api/v1/groups/invitations/invitation-1/decision",
      { decision: "ACCEPTED" },
    ));
    expect(await screen.findByRole("status")).toHaveTextContent(/owner must approve/i);
    await waitFor(() => expect(screen.queryByText(/invited you to join weekend hikers/i)).not.toBeInTheDocument());
    expect(apiClient.get).toHaveBeenCalledWith("/api/v1/notifications");
  });

  it("shows an empty state when the user has no notifications", async () => {
    vi.mocked(apiClient.get).mockResolvedValue(asGet({ data: [], unreadCount: 0 }));
    render(<NotificationsPage user={user} />);

    expect(await screen.findByText(/you’re all caught up/i)).toBeInTheDocument();
    expect(screen.getByText("0 unread")).toBeInTheDocument();
  });

  it("marks an item read and updates the unread count", async () => {
    vi.mocked(apiClient.get).mockResolvedValue(asGet({ data: [invitation], unreadCount: 1 }));
    vi.mocked(apiClient.patch).mockResolvedValue({} as Awaited<ReturnType<typeof apiClient.patch>>);
    render(<NotificationsPage user={user} />);

    fireEvent.click(await screen.findByRole("button", { name: "Mark notification read" }));
    await waitFor(() => expect(apiClient.patch).toHaveBeenCalledWith("/api/v1/notifications/notification-1/read", {}));
    expect(await screen.findByText("0 unread")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Mark notification read" })).not.toBeInTheDocument();
  });
});
