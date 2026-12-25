import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { apiClient } from "../services/apiClient.ts";
import { NotificationsPage } from "./NotificationsPage.tsx";

vi.mock("../services/apiClient.ts", () => ({ apiClient: { get: vi.fn(), post: vi.fn(), patch: vi.fn() } }));

const asGet = (value: unknown) => value as Awaited<ReturnType<typeof apiClient.get>>;
const asPost = (value: unknown) => value as Awaited<ReturnType<typeof apiClient.post>>;
const asPatch = (value: unknown) => value as Awaited<ReturnType<typeof apiClient.patch>>;
const user = { id: "member-1", username: "member", email: "member@example.test" };
const invitation = {
  id: "notification-1", type: "GROUP_INVITATION" as const, title: "Group invitation",
  message: "A member invited you to join Weekend hikers.", group: { id: "group-1", name: "Weekend hikers" },
  invitationId: "invitation-1", deletionRequestId: null, read: false, createdAt: "2026-12-03T10:00:00Z",
};

describe("NotificationsPage", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(apiClient.patch).mockResolvedValue(asPatch({ success: true, data: { markedCount: 1 } }));
  });

  it("renders invitations and accepts through the group API", async () => {
    let invitationPending = true;
    vi.mocked(apiClient.get).mockImplementation(async () => asGet({
      data: invitationPending ? [invitation] : [],
      unreadCount: invitationPending ? 1 : 0,
    }));
    vi.mocked(apiClient.post).mockImplementation(async () => {
      invitationPending = false;
      return asPost({
        success: true,
        data: { id: "invitation-1", groupId: "group-1", status: "ACCEPTED", membershipStatus: "APPROVED" },
        message: "Invitation accepted. You’re now a member of the group.",
      });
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
    vi.mocked(apiClient.patch).mockImplementation(async (path) => asPatch(path === "/api/v1/notifications/read"
      ? { success: true, data: { markedCount: 1 } }
      : {
        success: true,
        data: { id: "deletion-1", groupId: "group-1", members: [{ userId: user.id, status: "ACCEPTED" }] },
        message: "Accepted. Waiting for the remaining members.",
      }));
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
    vi.mocked(apiClient.patch).mockResolvedValue(asPatch({ success: true, data: { markedCount: 1 } }));
    render(<NotificationsPage user={user} />);

    await waitFor(() => expect(apiClient.patch).toHaveBeenCalledWith("/api/v1/notifications/read", {}));
    expect(await screen.findByText("0 unread")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Mark notification read" })).not.toBeInTheDocument();
  });
  it("rejects an invalid unread count before marking notifications read and recovers on retry", async () => {
    vi.mocked(apiClient.get)
      .mockResolvedValueOnce(asGet({ data: [invitation], unreadCount: "1" }))
      .mockResolvedValueOnce(asGet({ data: [invitation], unreadCount: 1 }));
    vi.mocked(apiClient.patch).mockResolvedValue(asPatch({ success: true, data: { markedCount: 1 } }));
    render(<NotificationsPage user={user} />);

    expect(await screen.findByRole("alert")).toHaveTextContent("Notifications unavailable");
    expect(apiClient.patch).not.toHaveBeenCalled();
    expect(screen.queryByRole("button", { name: "Accept" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(screen.getByRole("heading", { name: "Notifications" })).toHaveFocus();
    expect(await screen.findByText("0 unread")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Accept" })).toBeEnabled();
    expect(apiClient.patch).toHaveBeenCalledExactlyOnceWith("/api/v1/notifications/read", {});
  });

  it("does not mark duplicate notification rows as seen", async () => {
    vi.mocked(apiClient.get).mockResolvedValue(asGet({ data: [invitation, invitation], unreadCount: 2 }));
    render(<NotificationsPage user={user} />);
    expect(await screen.findByRole("alert")).toHaveTextContent("Notifications unavailable");
    expect(apiClient.patch).not.toHaveBeenCalled();
    expect(screen.queryByRole("button", { name: "Accept" })).not.toBeInTheDocument();
  });

  it.each([
    { data: null, unreadCount: 1 },
    { data: [null], unreadCount: 1 },
    { data: [{ ...invitation, group: { id: "group-1", name: {} } }], unreadCount: 1 },
    { data: [{ ...invitation, invitationId: 42 }], unreadCount: 1 },
    { data: [], unreadCount: -1 },
    { success: false, data: [invitation], unreadCount: 1 },
  ])("shows retry instead of trusting an invalid notification payload (%#)", async (payload) => {
    vi.mocked(apiClient.get).mockResolvedValue(asGet(payload));
    render(<NotificationsPage user={user} />);
    expect(await screen.findByRole("alert")).toHaveTextContent("Notifications unavailable");
    expect(screen.getByRole("button", { name: "Try again" })).toBeEnabled();
    expect(screen.queryByText(/you’re all caught up/i)).not.toBeInTheDocument();
    expect(apiClient.patch).not.toHaveBeenCalled();
  });

  it("locks stale invitation actions after a confirmed action cannot refresh its list", async () => {
    vi.mocked(apiClient.get)
      .mockResolvedValueOnce(asGet({ data: [{ ...invitation, read: true }], unreadCount: 0 }))
      .mockRejectedValueOnce(new Error("Refresh interrupted."))
      .mockResolvedValueOnce(asGet({ data: [], unreadCount: 0 }));
    vi.mocked(apiClient.post).mockResolvedValue(asPost({
      success: true,
      data: { id: "invitation-1", groupId: "group-1", status: "ACCEPTED", membershipStatus: "APPROVED" },
      message: "Invitation accepted.",
    }));
    render(<NotificationsPage user={user} />);
    fireEvent.click(await screen.findByRole("button", { name: "Accept" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Refresh interrupted.");
    expect(screen.getByRole("status")).toHaveTextContent("Invitation accepted.");
    expect(screen.getByRole("button", { name: "Accept" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Reject" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Reject" }));
    expect(apiClient.post).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("heading", { name: "You’re all caught up." })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Accept" })).not.toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("Invitation accepted.");
  });

  it.each([
    {},
    { success: false, message: "Invitation accepted." },
    { success: true, data: { id: "other-invitation", groupId: "group-1", status: "ACCEPTED", membershipStatus: "APPROVED" } },
    { success: true, data: { id: "invitation-1", groupId: "other-group", status: "ACCEPTED", membershipStatus: "APPROVED" } },
    { success: true, data: { id: "invitation-1", groupId: "group-1", status: "REJECTED", membershipStatus: null } },
    { success: true, data: { id: "invitation-1", groupId: "group-1", status: "ACCEPTED", membershipStatus: null } },
  ])("does not report invitation success without a matching receipt (%#)", async (receipt) => {
    vi.mocked(apiClient.get)
      .mockResolvedValueOnce(asGet({ data: [{ ...invitation, read: true }], unreadCount: 0 }))
      .mockResolvedValueOnce(asGet({ data: [], unreadCount: 0 }));
    vi.mocked(apiClient.post).mockResolvedValue(asPost(receipt));
    render(<NotificationsPage user={user} />);
    fireEvent.click(await screen.findByRole("button", { name: "Accept" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(/couldn’t confirm your response/i);
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Accept" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Reject" })).toBeDisabled();
    expect(apiClient.get).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("heading", { name: "You’re all caught up." })).toBeInTheDocument();
    expect(apiClient.post).toHaveBeenCalledTimes(1);
  });

  it.each([
    { success: true, data: { id: "other-deletion", groupId: "group-1", members: [{ userId: user.id, status: "ACCEPTED" }] } },
    { success: true, data: { id: "deletion-1", groupId: "group-1", members: [{ userId: "other-member", status: "ACCEPTED" }] } },
    { success: true, data: { id: "deletion-1", groupId: "group-1", members: [{ userId: user.id, status: "PENDING" }] } },
  ])("does not report deletion consent success without the matching vote (%#)", async (receipt) => {
    const deletion = {
      ...invitation, type: "GROUP_DELETION_CONSENT" as const, title: "Group deletion request",
      invitationId: null, deletionRequestId: "deletion-1", read: true,
    };
    vi.mocked(apiClient.get)
      .mockResolvedValueOnce(asGet({ data: [deletion], unreadCount: 0 }))
      .mockResolvedValueOnce(asGet({ data: [{ ...deletion, deletionRequestId: null }], unreadCount: 0 }));
    vi.mocked(apiClient.patch).mockResolvedValue(receipt as Awaited<ReturnType<typeof apiClient.patch>>);
    render(<NotificationsPage user={user} />);
    fireEvent.click(await screen.findByRole("button", { name: "Accept and reimburse me" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(/couldn’t confirm your response/i);
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Accept and reimburse me" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Decline deletion" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(screen.queryByRole("button", { name: "Accept and reimburse me" })).not.toBeInTheDocument());
    expect(apiClient.patch).toHaveBeenCalledTimes(1);
  });

  it("accepts a matching rejected invitation receipt", async () => {
    vi.mocked(apiClient.get)
      .mockResolvedValueOnce(asGet({ data: [{ ...invitation, read: true }], unreadCount: 0 }))
      .mockResolvedValueOnce(asGet({ data: [], unreadCount: 0 }));
    vi.mocked(apiClient.post).mockResolvedValue(asPost({
      success: true,
      data: { id: "invitation-1", groupId: "group-1", status: "REJECTED", membershipStatus: null },
      message: "Invitation declined.",
    }));
    render(<NotificationsPage user={user} />);
    fireEvent.click(await screen.findByRole("button", { name: "Reject" }));
    expect(await screen.findByRole("status")).toHaveTextContent("Invitation declined.");
    expect(await screen.findByRole("heading", { name: "You’re all caught up." })).toBeInTheDocument();
    expect(apiClient.post).toHaveBeenCalledExactlyOnceWith("/api/v1/groups/invitations/invitation-1/decision", { decision: "REJECTED" });
  });

  it("accepts a matching declined deletion vote even if another member accepted", async () => {
    const deletion = {
      ...invitation, type: "GROUP_DELETION_CONSENT" as const, title: "Group deletion request",
      invitationId: null, deletionRequestId: "deletion-1", read: true,
    };
    vi.mocked(apiClient.get)
      .mockResolvedValueOnce(asGet({ data: [deletion], unreadCount: 0 }))
      .mockResolvedValueOnce(asGet({ data: [{ ...deletion, deletionRequestId: null }], unreadCount: 0 }));
    vi.mocked(apiClient.patch).mockResolvedValue({
      success: true,
      data: { id: "deletion-1", groupId: "group-1", members: [{ userId: "another-member", status: "ACCEPTED" }, { userId: user.id, status: "DECLINED" }] },
      message: "Deletion is paused. The owner can send you the request again.",
    } as Awaited<ReturnType<typeof apiClient.patch>>);
    render(<NotificationsPage user={user} />);
    fireEvent.click(await screen.findByRole("button", { name: "Decline deletion" }));
    expect(await screen.findByRole("status")).toHaveTextContent("Deletion is paused.");
    await waitFor(() => expect(screen.queryByRole("button", { name: "Decline deletion" })).not.toBeInTheDocument());
    expect(apiClient.patch).toHaveBeenCalledExactlyOnceWith("/api/v1/groups/deletion-requests/deletion-1/decision", { decision: "DECLINED" });
  });

  it.each([
    {},
    { success: false, data: { markedCount: 1 } },
    { success: true, data: { markedCount: -1 } },
    { success: true, data: { markedCount: "1" } },
    { success: true, data: { markedCount: 0.5 } },
  ])("keeps a confirmed unread row when the mark-all receipt is invalid (%#)", async (receipt) => {
    vi.mocked(apiClient.get)
      .mockResolvedValueOnce(asGet({ data: [invitation], unreadCount: 1 }))
      .mockResolvedValueOnce(asGet({ data: [{ ...invitation, read: true }], unreadCount: 0 }));
    vi.mocked(apiClient.patch).mockResolvedValue(asPatch(receipt));
    render(<NotificationsPage user={user} />);

    expect(await screen.findByRole("alert")).toHaveTextContent(/couldn’t confirm notifications were marked as read/i);
    expect(screen.getByText(invitation.title).closest("li")).toHaveClass("is-unread");
    expect(screen.getByRole("button", { name: "Mark notification read" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Accept" })).toBeDisabled();
    expect(screen.queryByText("0 unread")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("0 unread")).toBeInTheDocument();
    expect(screen.getByText(invitation.title).closest("li")).toHaveClass("is-read");
    expect(apiClient.patch).toHaveBeenCalledExactlyOnceWith("/api/v1/notifications/read", {});
  });

  it("allows a confirmed zero marked count from an idempotent mark-all", async () => {
    vi.mocked(apiClient.get).mockResolvedValue(asGet({ data: [invitation], unreadCount: 1 }));
    vi.mocked(apiClient.patch).mockResolvedValue(asPatch({ success: true, data: { markedCount: 0 } }));
    render(<NotificationsPage user={user} />);
    expect(await screen.findByText("0 unread")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Mark notification read" })).not.toBeInTheDocument();
  });

  it.each([
    {},
    { success: false, data: { id: invitation.id, read: true, readAt: invitation.createdAt } },
    { success: true, data: { id: "other-notification", read: true, readAt: invitation.createdAt } },
    { success: true, data: { id: invitation.id, read: false, readAt: invitation.createdAt } },
    { success: true, data: { id: invitation.id, read: true, readAt: null } },
  ])("does not claim an individual notification is read without matching acknowledgement (%#)", async (receipt) => {
    vi.mocked(apiClient.get)
      .mockResolvedValueOnce(asGet({ data: [invitation], unreadCount: 0 }))
      .mockResolvedValueOnce(asGet({ data: [{ ...invitation, read: true }], unreadCount: 0 }));
    vi.mocked(apiClient.patch).mockResolvedValue(asPatch(receipt));
    render(<NotificationsPage user={user} />);
    await screen.findByText("0 unread");
    fireEvent.click(screen.getByRole("button", { name: "Mark notification read" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(/couldn’t confirm the notification was marked as read/i);
    expect(screen.getByText(invitation.title).closest("li")).toHaveClass("is-unread");
    expect(screen.getByRole("button", { name: "Mark notification read" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("0 unread")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Mark notification read" })).not.toBeInTheDocument();
    expect(apiClient.patch).toHaveBeenCalledExactlyOnceWith("/api/v1/notifications/notification-1/read", {});
  });

  it("locks pending read actions and restores focus after a confirmed individual read", async () => {
    vi.mocked(apiClient.get).mockResolvedValue(asGet({ data: [invitation], unreadCount: 0 }));
    let finish!: (result: Awaited<ReturnType<typeof apiClient.patch>>) => void;
    vi.mocked(apiClient.patch).mockImplementation(() => new Promise((resolve) => { finish = resolve; }));
    render(<NotificationsPage user={user} />);
    await screen.findByText("0 unread");
    const read = screen.getByRole("button", { name: "Mark notification read" });
    fireEvent.click(read);
    expect(read).toBeDisabled();
    expect(screen.getByRole("button", { name: "Accept" })).toBeDisabled();
    expect(screen.getByRole("heading", { name: "Notifications" })).toHaveFocus();
    fireEvent.click(read);
    expect(apiClient.patch).toHaveBeenCalledTimes(1);
    await act(async () => finish(asPatch({ success: true, data: { id: invitation.id, read: true, readAt: invitation.createdAt } })));
    expect(screen.queryByRole("button", { name: "Mark notification read" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Accept" })).toBeEnabled();
    expect(screen.getByText(invitation.title).closest("li")).toHaveClass("is-read");
  });

  it("keeps the confirmed decision message and unread row if the refresh mark-all is unconfirmed", async () => {
    const update = { ...invitation, id: "update-1", invitationId: null };
    vi.mocked(apiClient.get)
      .mockResolvedValueOnce(asGet({ data: [{ ...invitation, read: true }], unreadCount: 0 }))
      .mockResolvedValueOnce(asGet({ data: [update], unreadCount: 1 }))
      .mockResolvedValueOnce(asGet({ data: [{ ...update, read: true }], unreadCount: 0 }));
    vi.mocked(apiClient.post).mockResolvedValue(asPost({
      success: true,
      data: { id: "invitation-1", groupId: "group-1", status: "REJECTED", membershipStatus: null },
      message: "Invitation declined.",
    }));
    vi.mocked(apiClient.patch).mockResolvedValue(asPatch({}));
    render(<NotificationsPage user={user} />);
    fireEvent.click(await screen.findByRole("button", { name: "Reject" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/couldn’t confirm notifications were marked as read/i);
    expect(screen.getByRole("status")).toHaveTextContent("Invitation declined.");
    expect(screen.getByText(update.title).closest("li")).toHaveClass("is-unread");
    expect(screen.queryByRole("button", { name: "Reject" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("0 unread")).toBeInTheDocument();
    expect(apiClient.post).toHaveBeenCalledTimes(1);
  });

});
