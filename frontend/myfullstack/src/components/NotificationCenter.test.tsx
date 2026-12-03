import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { apiClient } from "../services/apiClient.ts";
import { NotificationCenter } from "./NotificationCenter.tsx";

vi.mock("../services/apiClient.ts", () => ({ apiClient: { get: vi.fn(), post: vi.fn(), patch: vi.fn() } }));

const asGet = (value: unknown) => value as Awaited<ReturnType<typeof apiClient.get>>;
const asPost = (value: unknown) => value as Awaited<ReturnType<typeof apiClient.post>>;
const user = { id: "member-1", username: "member", email: "member@example.test" };
const invitation = {
  id: "notification-1", type: "GROUP_INVITATION" as const, title: "Group invitation",
  message: "A member invited you to join Weekend hikers.", group: { id: "group-1", name: "Weekend hikers" },
  invitationId: "invitation-1", read: false, createdAt: "2026-12-03T10:00:00Z",
};

describe("NotificationCenter", () => {
  beforeEach(() => vi.clearAllMocks());

  it("shows the signed-in user invite actions and accepts through the group API", async () => {
    let invitationPending = true;
    vi.mocked(apiClient.get).mockImplementation(async () => asGet({
      data: invitationPending ? [invitation] : [],
      unreadCount: invitationPending ? 1 : 0,
    }));
    vi.mocked(apiClient.post).mockImplementation(async () => {
      invitationPending = false;
      return asPost({ message: "Invitation accepted. The group owner must approve your membership request." });
    });
    render(<NotificationCenter user={user} />);

    fireEvent.click(await screen.findByRole("button", { name: "Notifications, 1 unread" }));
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
});
