import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { apiClient } from "../services/apiClient.ts";
import { GroupDetailsPage } from "./GroupDetailsPage.tsx";

vi.mock("../services/apiClient.ts", () => ({ apiClient: { get: vi.fn(), post: vi.fn(), patch: vi.fn() } }));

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
    vi.clearAllMocks();
    window.localStorage.clear();
  });

  it("lets a signed-in non-member request to join and then shows their pending status", async () => {
    window.localStorage.setItem("snpl_user", JSON.stringify({ id: "user-1", username: "guest_user", email: "private@example.test" }));
    let pending = false;
    vi.mocked(apiClient.get).mockImplementation(async () => asGet({ data: pending ? {
      ...baseGroup, membership: { status: "PENDING", createdAt: "2026-12-01" },
    } : baseGroup }));
    vi.mocked(apiClient.post).mockImplementation(async () => { pending = true; return asPost({ data: { status: "PENDING" } }); });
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
      if (path.endsWith("membership-requests")) return asGet({ data: approved ? [] : [{ id: "request-1", status: "PENDING", user: { username: "new_member" }, createdAt: "2026-12-01" }] });
      return asGet({ data: ownerDetails() });
    });
    vi.mocked(apiClient.patch).mockImplementation(async () => { approved = true; return asPost({}); });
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

  it("shows only backend-authorized member information and account summary", async () => {
    window.localStorage.setItem("snpl_user", JSON.stringify({ id: "member-1", username: "member" }));
    vi.mocked(apiClient.get).mockResolvedValue(asGet({ data: {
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

  it("lets an approved member use the clearly labelled mock checkout to update target progress", async () => {
    window.localStorage.setItem("snpl_user", JSON.stringify({ id: "member-1", username: "member" }));
    let balance = 0;
    vi.mocked(apiClient.get).mockImplementation(async () => asGet({ data: {
      ...baseGroup,
      membership: { status: "APPROVED", createdAt: "2026-11-01" },
      permissions: { isOwner: false, isMember: true, canViewMembers: true },
      virtualAccount: { balance, currency: "ZAR", status: "ACTIVE" },
    } }));
    vi.mocked(apiClient.post).mockImplementation(async (_path, body) => {
      balance += Number((body as { amount: number }).amount);
      return asPost({ success: true, data: { balance } });
    });
    renderDetails();

    fireEvent.click(await screen.findByRole("button", { name: "Contribute to group" }));
    expect(screen.getByText(/no real money is collected/i)).toBeInTheDocument();
    fireEvent.change(screen.getByRole("spinbutton", { name: /contribution amount/i }), { target: { value: "12.50" } });
    fireEvent.click(screen.getByRole("button", { name: "Continue to mock checkout" }));
    expect(screen.getByRole("dialog", { name: /contribute to weekend hikers/i })).toBeInTheDocument();
    expect(screen.getByText(/no card details are collected, no paystack api is called/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Simulate successful payment" }));

    await waitFor(() => expect(apiClient.post).toHaveBeenCalledWith(
      "/api/v1/groups/group-1/contributions",
      { amount: 12.5 },
      { headers: { "Idempotency-Key": expect.any(String) } },
    ));
    expect(await screen.findByText(/mock contribution of/i)).toHaveTextContent(/12,50/);
    expect(screen.getByLabelText("Virtual group account")).toHaveTextContent(/12,50/);
  });

  it("offers sign-in instead of a membership action to guests", async () => {
    vi.mocked(apiClient.get).mockResolvedValue(asGet({ data: baseGroup }));
    renderDetails();
    expect(await screen.findByText(/sign in to request to join/i)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /request to join/i })).not.toBeInTheDocument();
  });

  it("lets a rejected requester submit a fresh request", async () => {
    window.localStorage.setItem("snpl_user", JSON.stringify({ id: "member-1", username: "member" }));
    let resubmitted = false;
    vi.mocked(apiClient.get).mockImplementation(async () => asGet({ data: {
      ...baseGroup,
      membership: resubmitted ? { status: "PENDING", createdAt: "2026-12-02" } : { status: "REJECTED", createdAt: "2026-12-01" },
    } }));
    vi.mocked(apiClient.post).mockImplementation(async () => { resubmitted = true; return asPost({}); });
    renderDetails();
    expect(await screen.findByText(/previous request was declined/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Request to join again" }));
    expect(await screen.findByText(/waiting for the owner/i)).toBeInTheDocument();
    expect(apiClient.post).toHaveBeenCalledOnce();
  });
});
