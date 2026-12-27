import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { apiClient } from "../services/apiClient.ts";
import { redirectToPaystackCheckout } from "../services/paystackCheckout.ts";
import { GroupDetailsPage } from "./GroupDetailsPage.tsx";

vi.mock("../services/apiClient.ts", () => ({ apiClient: { get: vi.fn(), post: vi.fn(), patch: vi.fn() } }));
vi.mock("../services/paystackCheckout.ts", () => ({ redirectToPaystackCheckout: vi.fn() }));

const asGet = (value: unknown) => value as Awaited<ReturnType<typeof apiClient.get>>;
const asPost = (value: unknown) => value as Awaited<ReturnType<typeof apiClient.post>>;
const member = (username: string) => ({ username, joinedAt: "2026-11-20T12:00:00.000Z" });
const baseGroup = {
  id: "group-1", name: "Weekend hikers", description: "Walks around Cape Town", category: "Outdoors",
  targetAmount: 2500, currency: "ZAR", currentMemberCount: 1, maxMembers: 8,
  owner: { username: "owethu" }, status: "ACTIVE", membership: null,
  permissions: { isOwner: false, isMember: false, canViewMembers: false },
};
const renderDetails = () => render(
  <MemoryRouter initialEntries={["/groups/group-1"]}>
    <Routes><Route path="/groups/:groupId" element={<GroupDetailsPage />} /></Routes>
  </MemoryRouter>,
);

describe("GroupDetailsPage membership actions", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    window.localStorage.clear();
  });

  it("recovers from a transient group loading error without leaving the page", async () => {
    vi.mocked(apiClient.get)
      .mockRejectedValueOnce(new Error("Unable to reach groups."))
      .mockResolvedValueOnce(asGet({ success: true, data: baseGroup }));
    renderDetails();

    expect(await screen.findByRole("alert")).toHaveTextContent("Unable to reach groups.");
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("heading", { name: "Weekend hikers" })).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it.each([
    ["missing data", { success: true }],
    ["null data", { success: true, data: null }],
    ["unsuccessful envelope", { success: false, data: baseGroup }],
    ["wrong group", { success: true, data: { ...baseGroup, id: "other-group" } }],
    ["missing permissions", { success: true, data: { ...baseGroup, permissions: undefined } }],
    ["non-boolean permission", { success: true, data: { ...baseGroup, permissions: { ...baseGroup.permissions, isOwner: "false" } } }],
    ["invalid currency", { success: true, data: { ...baseGroup, currency: "USD" } }],
    ["invalid target", { success: true, data: { ...baseGroup, targetAmount: 0 } }],
    ["invalid count", { success: true, data: { ...baseGroup, currentMemberCount: "1" } }],
    ["invalid status", { success: true, data: { ...baseGroup, status: "UNKNOWN" } }],
    ["missing membership", { success: true, data: { ...baseGroup, membership: undefined } }],
    ["invalid member list", { success: true, data: { ...baseGroup, permissions: { isOwner: false, isMember: true, canViewMembers: true }, members: [null] } }],
    ["missing authorized member list", { success: true, data: { ...baseGroup, permissions: { isOwner: false, isMember: true, canViewMembers: true } } }],
    ["invalid account currency", { success: true, data: { ...baseGroup, virtualAccount: { balance: 0, currency: "invalid", status: "ACTIVE" } } }],
  ])("rejects an incomplete group response (%s) and retries the same group", async (_label, invalid) => {
    window.localStorage.setItem("snpl_user", JSON.stringify({ id: "user-1", username: "guest_user" }));
    vi.mocked(apiClient.get)
      .mockResolvedValueOnce(asGet(invalid))
      .mockResolvedValueOnce(asGet({ success: true, data: baseGroup }));
    renderDetails();

    expect(await screen.findByRole("alert")).toHaveTextContent(/group details couldn’t load/i);
    expect(screen.queryByRole("button", { name: "Request to join" })).not.toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Weekend hikers" })).not.toBeInTheDocument();
    expect(apiClient.get).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("heading", { name: "Weekend hikers" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Request to join" })).toBeEnabled();
    expect(apiClient.get).toHaveBeenNthCalledWith(2, "/api/v1/groups/group-1");
    expect(apiClient.post).not.toHaveBeenCalled();
    expect(apiClient.patch).not.toHaveBeenCalled();
  });

  it("accepts a zero-member archived group with no remaining owner or description", async () => {
    vi.mocked(apiClient.get).mockResolvedValue(asGet({ success: true, data: {
      ...baseGroup, status: "ARCHIVED", owner: null, description: "", currentMemberCount: 0,
    } }));
    renderDetails();
    expect(await screen.findByText("0 of 8 members")).toBeInTheDocument();
    expect(screen.getByText("SNPL member")).toBeInTheDocument();
    expect(screen.getByText("A public SNPL group.")).toBeInTheDocument();
  });

  it("lets a signed-in non-member request to join and then shows their pending status", async () => {
    window.localStorage.setItem("snpl_user", JSON.stringify({ id: "user-1", username: "guest_user", email: "private@example.test" }));
    let pending = false;
    vi.mocked(apiClient.get).mockImplementation(async () => asGet({ success: true, data: pending ? {
      ...baseGroup, membership: { status: "PENDING", createdAt: "2026-12-01" },
    } : baseGroup }));
    vi.mocked(apiClient.post).mockImplementation(async () => { pending = true; return asPost({ success: true, data: { id: "request-1", status: "PENDING", createdAt: "2026-12-01" } }); });
    renderDetails();
    fireEvent.click(await screen.findByRole("button", { name: "Request to join" }));
    expect(await screen.findByText(/waiting for the owner/i)).toBeInTheDocument();
    expect(apiClient.post).toHaveBeenCalledWith("/api/v1/groups/group-1/membership-requests", {});
    expect(screen.queryByText(/private@example.test/i)).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Request to join" })).not.toBeInTheDocument();
  });

  it("allows an owner to review pending requests and refreshes membership data after approval", async () => {
    window.localStorage.setItem("snpl_user", JSON.stringify({ id: "owner-1", username: "owethu" }));
    let approved = false;
    const ownerDetails = () => ({
      ...baseGroup,
      currentMemberCount: approved ? 2 : 1,
      membership: { status: "APPROVED", createdAt: "2026-11-01" },
      permissions: { isOwner: true, isMember: true, canViewMembers: true },
      virtualAccount: { balance: 0, currency: "ZAR", status: "ACTIVE" },
      members: approved ? [member("owethu"), member("new_member")] : [member("owethu")],
    });
    vi.mocked(apiClient.get).mockImplementation(async (path) => {
      if (path.endsWith("membership-requests")) return asGet({ success: true, data: approved ? [] : [{ id: "request-1", status: "PENDING", user: { username: "new_member" }, createdAt: "2026-12-01" }] });
      return asGet({ success: true, data: ownerDetails() });
    });
    vi.mocked(apiClient.patch).mockImplementation(async () => { approved = true; return asPost({ success: true, data: { id: "request-1", status: "APPROVED" } }); });
    renderDetails();

    expect(await screen.findByRole("heading", { name: "Pending join requests" })).toBeInTheDocument();
    expect(await screen.findByText("new_member")).toBeInTheDocument();
    expect(screen.getByText(/virtual account/i)).toHaveTextContent("active");
    expect(screen.getByText(/balance/i)).toHaveTextContent(/0,00/);
    fireEvent.click(screen.getByRole("button", { name: "Approve" }));

    await waitFor(() => expect(apiClient.patch).toHaveBeenCalledWith("/api/v1/groups/group-1/membership-requests/request-1", { decision: "APPROVED" }));
    expect(await screen.findByText("Member approved.")).toBeInTheDocument();
    expect(await screen.findByText("2 of 8 members")).toBeInTheDocument();
    expect(screen.getByText("new_member")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Decline" })).not.toBeInTheDocument();
  });

  const pendingRequest = { id: "request-1", status: "PENDING", user: { username: "new_member" }, createdAt: "2026-12-01" };
  const ownerGroup = { ...baseGroup, membership: { status: "APPROVED", createdAt: "2026-11-01" }, permissions: { isOwner: true, isMember: true, canViewMembers: true }, members: [member("owethu")] };

  it.each([
    null,
    { success: true },
    { success: false, data: [] },
    { success: true, data: [null] },
    { success: true, data: [pendingRequest, pendingRequest] },
    { success: true, data: [{ ...pendingRequest, status: "APPROVED" }] },
  ])("shows an explicit retry instead of false empty or broken owner requests: %j", async (invalid) => {
    window.localStorage.setItem("snpl_user", JSON.stringify({ id: "owner-1", username: "owethu" }));
    let attempts = 0;
    vi.mocked(apiClient.get).mockImplementation(async (path) => {
      if (path.endsWith("membership-requests")) return asGet(++attempts === 1 ? invalid : { success: true, data: [pendingRequest] });
      return asGet({ success: true, data: ownerGroup });
    });
    renderDetails();
    expect(await screen.findByRole("alert")).toHaveTextContent(/join requests couldn’t load/i);
    expect(screen.queryByText("No pending requests.")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Approve" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Retry requests" }));
    expect(await screen.findByText("new_member")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Approve" })).toBeEnabled();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(attempts).toBe(2);
  });

  it("offers a retry after a failed owner requests fetch", async () => {
    window.localStorage.setItem("snpl_user", JSON.stringify({ id: "owner-1", username: "owethu" }));
    let attempts = 0;
    vi.mocked(apiClient.get).mockImplementation(async (path) => {
      if (path.endsWith("membership-requests")) {
        if (++attempts === 1) throw new Error("Unavailable");
        return asGet({ success: true, data: [] });
      }
      return asGet({ success: true, data: ownerGroup });
    });
    renderDetails();
    expect(await screen.findByRole("alert")).toHaveTextContent("Unavailable");
    fireEvent.click(screen.getByRole("button", { name: "Retry requests" }));
    expect(await screen.findByText("No pending requests.")).toBeInTheDocument();
    expect(attempts).toBe(2);
  });

  it.each([
    null,
    { success: false, data: { id: "request-1", status: "PENDING", createdAt: "2026-12-01" } },
    { success: true, data: { status: "PENDING", createdAt: "2026-12-01" } },
    { success: true, data: { id: "request-1", status: "APPROVED", createdAt: "2026-12-01" } },
    { success: true, data: { id: "request-1", status: "PENDING", createdAt: "invalid" } },
  ])("does not claim a join request was recorded without a receipt, and refreshes before retry: %j", async (invalid) => {
    window.localStorage.setItem("snpl_user", JSON.stringify({ id: "user-1", username: "member" }));
    vi.mocked(apiClient.get).mockResolvedValue(asGet({ success: true, data: baseGroup }));
    vi.mocked(apiClient.post).mockResolvedValueOnce(asPost(invalid));
    renderDetails();
    fireEvent.click(await screen.findByRole("button", { name: "Request to join" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/couldn’t confirm/i);
    expect(screen.queryByText("Your request has been sent to the group owner.")).not.toBeInTheDocument();
    expect(await screen.findByRole("button", { name: "Request to join" })).toBeEnabled();
    expect(apiClient.get).toHaveBeenCalledTimes(2);
    expect(apiClient.post).toHaveBeenCalledTimes(1);
  });

  it("reconciles an unconfirmed join that actually reached the server", async () => {
    window.localStorage.setItem("snpl_user", JSON.stringify({ id: "user-1", username: "member" }));
    let pending = false;
    vi.mocked(apiClient.get).mockImplementation(async () => asGet({ success: true, data: pending ? {
      ...baseGroup, membership: { status: "PENDING", createdAt: "2026-12-01" },
    } : baseGroup }));
    vi.mocked(apiClient.post).mockImplementation(async () => { pending = true; throw new Error("Connection interrupted"); });
    renderDetails();
    fireEvent.click(await screen.findByRole("button", { name: "Request to join" }));
    expect(await screen.findByText(/waiting for the owner/i)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Request to join" })).not.toBeInTheDocument();
    expect(screen.queryByText("Your request has been sent to the group owner.")).not.toBeInTheDocument();
    expect(apiClient.post).toHaveBeenCalledTimes(1);
  });

  it.each([
    {},
    { success: true, data: { id: "other-request", status: "APPROVED" } },
    { success: true, data: { id: "request-1", status: "REJECTED" } },
  ])("does not show approval without the matching request decision: %j", async (invalid) => {
    window.localStorage.setItem("snpl_user", JSON.stringify({ id: "owner-1", username: "owethu" }));
    let attempts = 0;
    vi.mocked(apiClient.get).mockImplementation(async (path) => {
      if (path.endsWith("membership-requests")) return asGet({ success: true, data: ++attempts === 1 ? [pendingRequest] : [] });
      return asGet({ success: true, data: ownerGroup });
    });
    vi.mocked(apiClient.patch).mockResolvedValueOnce(asPost(invalid));
    renderDetails();
    fireEvent.click(await screen.findByRole("button", { name: "Approve" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/couldn’t confirm/i);
    expect(await screen.findByText("No pending requests.")).toBeInTheDocument();
    expect(screen.queryByText("Member approved.")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Approve" })).not.toBeInTheDocument();
    expect(apiClient.patch).toHaveBeenCalledTimes(1);
  });

  it("confirms a matching decline receipt and refreshes the request queue", async () => {
    window.localStorage.setItem("snpl_user", JSON.stringify({ id: "owner-1", username: "owethu" }));
    let declined = false;
    vi.mocked(apiClient.get).mockImplementation(async (path) => path.endsWith("membership-requests")
      ? asGet({ success: true, data: declined ? [] : [pendingRequest] }) : asGet({ success: true, data: ownerGroup }));
    vi.mocked(apiClient.patch).mockImplementation(async () => { declined = true; return asPost({ success: true, data: { id: "request-1", status: "REJECTED" } }); });
    renderDetails();
    fireEvent.click(await screen.findByRole("button", { name: "Decline" }));
    expect(await screen.findByText("Request declined.")).toBeInTheDocument();
    expect(await screen.findByText("No pending requests.")).toBeInTheDocument();
    expect(apiClient.patch).toHaveBeenCalledTimes(1);
  });

  it("lets the owner request deletion and resend consent to the member who declined", async () => {
    window.localStorage.setItem("snpl_user", JSON.stringify({ id: "owner-1", username: "owethu" }));
    let closing = false;
    let resent = false;
    const request = () => ({
      id: "deletion-1", status: "CONSENT_DECLINED", totalAmount: 125,
      currency: "ZAR", members: [
        { userId: "owner-1", username: "owethu", contributionAmount: 0, status: "ACCEPTED" },
        { userId: "member-1", username: "member", contributionAmount: 125, status: resent ? "PENDING" : "DECLINED", canResend: !resent },
      ],
    });
    vi.mocked(apiClient.get).mockImplementation(async (path) => {
      if (path.endsWith("membership-requests")) return asGet({ success: true, data: [] });
      if (path.endsWith("deletion-requests")) return asGet({ success: true, data: request() });
      return asGet({ success: true, data: {
        ...baseGroup,
        status: closing ? "CLOSING" : "ACTIVE",
        membership: { status: "APPROVED", createdAt: "2026-11-01" },
        permissions: { isOwner: true, isMember: true, canViewMembers: true },
        virtualAccount: { balance: 125, currency: "ZAR", status: "ACTIVE" },
        members: [member("owethu"), member("member")],
      } });
    });
    vi.mocked(apiClient.post).mockImplementation(async (path) => {
      if (path.endsWith("/deletion-requests")) {
        closing = true;
        return asPost({ data: request(), message: "Deletion request sent to group members." });
      }
      resent = true;
      return asPost({ message: "Deletion request sent again to the member." });
    });
    renderDetails();

    fireEvent.click(await screen.findByRole("button", { name: "Request group deletion" }));
    expect(await screen.findByRole("heading", { name: "Deletion and reimbursements" })).toBeInTheDocument();
    expect(screen.getByText(/deletion is paused/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Send again" }));
    await waitFor(() => expect(apiClient.post).toHaveBeenCalledWith(
      "/api/v1/groups/group-1/deletion-requests/deletion-1/resend",
      { memberId: "member-1" },
    ));
    expect(await screen.findByText(/sent again to the member/i)).toBeInTheDocument();
  });

  it("shows only backend-authorized member information and account summary", async () => {
    window.localStorage.setItem("snpl_user", JSON.stringify({ id: "member-1", username: "member" }));
    vi.mocked(apiClient.get).mockResolvedValue(asGet({ success: true, data: {
      ...baseGroup,
      membership: { status: "APPROVED", createdAt: "2026-11-01" },
      permissions: { isOwner: false, isMember: true, canViewMembers: true },
      virtualAccount: { balance: 0, currency: "ZAR", status: "ACTIVE", accountReference: "must-not-be-sent" },
      members: [member("member"), { ...member("other_member"), email: "private@example.test" }],
    } }));
    renderDetails();
    expect(await screen.findByText("other_member")).toBeInTheDocument();
    expect(screen.getByText(/you’re an approved member/i)).toBeInTheDocument();
    expect(screen.getByText(/balance/i)).toHaveTextContent(/0,00/);
    expect(screen.queryByText("must-not-be-sent")).not.toBeInTheDocument();
    expect(screen.queryByText("private@example.test")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Request to join" })).not.toBeInTheDocument();
  });

  it("starts a real Paystack TEST hosted checkout and labels it as sandbox practice", async () => {
    window.localStorage.setItem("snpl_user", JSON.stringify({ id: "member-1", username: "member" }));
    vi.mocked(apiClient.get).mockImplementation(async () => asGet({ success: true, data: {
      ...baseGroup,
      membership: { status: "APPROVED", createdAt: "2026-11-01" },
      permissions: { isOwner: false, isMember: true, canViewMembers: true },
      virtualAccount: { balance: 0, currency: "ZAR", status: "ACTIVE" },
      members: [member("member")],
    } }));
    vi.mocked(apiClient.post).mockResolvedValue(asPost({ success: true, data: { status: "PENDING", mode: "PAYSTACK_TEST", authorizationUrl: "https://checkout.paystack.com/test-checkout" } }));
    renderDetails();

    fireEvent.click(await screen.findByRole("button", { name: "Contribute to group" }));
    expect(screen.getByText(/no real money is collected/i)).toBeInTheDocument();
    fireEvent.change(screen.getByRole("spinbutton", { name: /contribution amount/i }), { target: { value: "12.50" } });
    fireEvent.click(screen.getByRole("button", { name: "Continue to Paystack TEST checkout" }));
    expect(screen.getByRole("dialog", { name: /contribute to weekend hikers/i })).toBeInTheDocument();
    expect(screen.getAllByText(/hosted TEST checkout/i).length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole("button", { name: "Open Paystack TEST checkout" }));

    await waitFor(() => expect(apiClient.post).toHaveBeenCalledWith(
      "/api/v1/groups/group-1/contributions",
      { amount: 12.5 },
      { headers: { "Idempotency-Key": expect.any(String) } },
    ));
    expect(redirectToPaystackCheckout).toHaveBeenCalledWith("https://checkout.paystack.com/test-checkout");
    expect(screen.getByText(/no real money is collected/i)).toBeInTheDocument();
  });

  it("verifies the Paystack test reference on return before showing a completed contribution", async () => {
    window.localStorage.setItem("snpl_user", JSON.stringify({ id: "member-1", username: "member" }));
    vi.mocked(apiClient.get).mockResolvedValue(asGet({ success: true, data: {
      ...baseGroup,
      membership: { status: "APPROVED", createdAt: "2026-11-01" },
      permissions: { isOwner: false, isMember: true, canViewMembers: true },
      virtualAccount: { balance: 0, currency: "ZAR", status: "ACTIVE" },
      members: [member("member")],
    } }));
    vi.mocked(apiClient.post).mockResolvedValue(asPost({ success: true, data: { status: "COMPLETED", mode: "PAYSTACK_TEST", amount: 12.5, currency: "ZAR", balance: 12.5 } }));
    render(<MemoryRouter initialEntries={["/groups/group-1?paystack=test-return&reference=snpl-test-reference-123"]}>
      <Routes><Route path="/groups/:groupId" element={<GroupDetailsPage />} /></Routes>
    </MemoryRouter>);

    expect(await screen.findByText(/paystack TEST payment verified/i)).toHaveTextContent(/12,50/);
    expect(apiClient.post).toHaveBeenCalledWith("/api/v1/groups/group-1/contributions/verify", { reference: "snpl-test-reference-123" });
  });

  it("keeps pending Paystack test payments available for another status check", async () => {
    window.localStorage.setItem("snpl_user", JSON.stringify({ id: "member-1", username: "member" }));
    vi.mocked(apiClient.get).mockResolvedValue(asGet({ success: true, data: {
      ...baseGroup,
      membership: { status: "APPROVED", createdAt: "2026-11-01" },
      permissions: { isOwner: false, isMember: true, canViewMembers: true },
      virtualAccount: { balance: 0, currency: "ZAR", status: "ACTIVE" },
      members: [member("member")],
    } }));
    vi.mocked(apiClient.post).mockResolvedValue(asPost({ success: true, data: { status: "PENDING", mode: "PAYSTACK_TEST" } }));
    render(<MemoryRouter initialEntries={["/groups/group-1?paystack=test-return&reference=snpl-test-reference-123"]}>
      <Routes><Route path="/groups/:groupId" element={<GroupDetailsPage />} /></Routes>
    </MemoryRouter>);

    expect(await screen.findByText(/still processing/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Check Paystack TEST payment again" }));
    await waitFor(() => expect(apiClient.post).toHaveBeenCalledTimes(2));
    expect(screen.queryByText(/payment was not completed/i)).not.toBeInTheDocument();
  });

  it("offers sign-in instead of a membership action to guests", async () => {
    vi.mocked(apiClient.get).mockResolvedValue(asGet({ success: true, data: baseGroup }));
    renderDetails();
    expect(await screen.findByText(/sign in to request to join/i)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /request to join/i })).not.toBeInTheDocument();
  });

  it("lets a rejected requester submit a fresh request", async () => {
    window.localStorage.setItem("snpl_user", JSON.stringify({ id: "member-1", username: "member" }));
    let resubmitted = false;
    vi.mocked(apiClient.get).mockImplementation(async () => asGet({ success: true, data: {
      ...baseGroup,
      membership: resubmitted ? { status: "PENDING", createdAt: "2026-12-02" } : { status: "REJECTED", createdAt: "2026-12-01" },
    } }));
    vi.mocked(apiClient.post).mockImplementation(async () => { resubmitted = true; return asPost({ success: true, data: { id: "request-2", status: "PENDING", createdAt: "2026-12-02" } }); });
    renderDetails();
    expect(await screen.findByText(/previous request was declined/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Request to join again" }));
    expect(await screen.findByText(/waiting for the owner/i)).toBeInTheDocument();
    expect(apiClient.post).toHaveBeenCalledOnce();
  });
});
