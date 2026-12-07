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
      return asPost({ message: "Invitation accepted. You’re now a member of the group." });
    });
    render(<NotificationsPage user={user} />);

    expect(await screen.findByRole("heading", { name: "Notifications" })).toBeInTheDocument();
    expect(await screen.findByText(/invited you to join weekend hikers/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Accept" }));
    await waitFor(() => expect(apiClient.post).toHaveBeenCalledWith(
      "/api/v1/groups/invitations/invitation-1/decision",
      { decision: "ACCEPTED" },
    ));
    expect(await screen.findByRole("status")).toHaveTextContent(/now a member/i);
    await waitFor(() => expect(screen.queryByText(/invited you to join weekend hikers/i)).not.toBeInTheDocument());
    expect(apiClient.get).toHaveBeenCalledWith("/api/v1/notifications");
  });

  it("lets a member accept or decline an in-app group deletion request", async () => {
    const deletion = {
      ...invitation,
      type: "GROUP_DELETION_CONSENT" as const,
      title: "Group deletion request",
      message: "The owner requested deletion of Weekend hikers.",
      invitationId: null,
      deletionRequestId: "deletion-1",
    };
    vi.mocked(apiClient.get).mockResolvedValue(asGet({ data: [deletion], unreadCount: 1 }));
    vi.mocked(apiClient.patch).mockResolvedValue({ message: "Accepted. Waiting for the remaining members." } as Awaited<ReturnType<typeof apiClient.patch>>);
    render(<NotificationsPage user={user} />);

    expect(await screen.findByText(/requested deletion/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Accept and reimburse me" }));
    await waitFor(() => expect(apiClient.patch).toHaveBeenCalledWith("/api/v1/groups/deletion-requests/deletion-1/decision", { decision: "ACCEPTED" }));
    expect(await screen.findByRole("status")).toHaveTextContent(/waiting for the remaining members/i);
  });

  it("shows an empty state when the user has no notifications", async () => {
    vi.mocked(apiClient.get).mockResolvedValue(asGet({ data: [], unreadCount: 0 }));
    render(<NotificationsPage user={user} />);

    expect(await screen.findByText(/you’re all caught up/i)).toBeInTheDocument();
    expect(screen.getByText("0 unread")).toBeInTheDocument();
  });

  it("retries a failed notifications load and replaces the error with an empty result", async () => {
    vi.mocked(apiClient.get)
      .mockRejectedValueOnce(new Error("Please check your connection."))
      .mockResolvedValueOnce(asGet({ data: [], unreadCount: 0 }));
    render(<NotificationsPage user={user} />);

    expect(await screen.findByRole("alert")).toHaveTextContent("Please check your connection.");
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("heading", { name: "You’re all caught up." })).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(apiClient.get).toHaveBeenCalledTimes(2);
  });

  it("marks all notifications read when the page opens and clears the unread count", async () => {
    vi.mocked(apiClient.get).mockResolvedValue(asGet({ data: [invitation], unreadCount: 1 }));
    vi.mocked(apiClient.patch).mockResolvedValue({} as Awaited<ReturnType<typeof apiClient.patch>>);
    render(<NotificationsPage user={user} />);

    await waitFor(() => expect(apiClient.patch).toHaveBeenCalledWith("/api/v1/notifications/read", {}));
    expect(await screen.findByText("0 unread")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Mark notification read" })).not.toBeInTheDocument();
  });
});
