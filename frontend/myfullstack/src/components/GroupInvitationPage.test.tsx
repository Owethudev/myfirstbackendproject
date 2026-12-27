import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { apiClient } from "../services/apiClient.ts";
import { GroupInvitationPage } from "./GroupInvitationPage.tsx";

vi.mock("../services/apiClient.ts", () => ({ apiClient: { post: vi.fn() } }));
const asPost = (value: unknown) => value as Awaited<ReturnType<typeof apiClient.post>>;
const invitationId = "507f1f77bcf86cd799439011";
const groupId = "507f1f77bcf86cd799439012";
const token = "t".repeat(43);
const receipt = (decision: "ACCEPTED" | "REJECTED") => ({
  success: true,
  data: { id: invitationId, groupId, status: decision, membershipStatus: decision === "ACCEPTED" ? "APPROVED" : null },
  message: decision === "ACCEPTED" ? "Invitation accepted. You’re now a member of the group." : "Invitation declined.",
});
const linkHash = (decision: "ACCEPTED" | "REJECTED") => `#${new URLSearchParams({ token, decision })}`;
const renderPage = (hash: string, id = invitationId) => render(
  <MemoryRouter initialEntries={[`/groups/invitations/${id}${hash}`]}>
    <Routes>
      <Route path="/groups/invitations/:invitationId" element={<GroupInvitationPage />} />
      <Route path={`/groups/${groupId}`} element={<h1>Confirmed group</h1>} />
    </Routes>
  </MemoryRouter>,
);

describe("GroupInvitationPage", () => {
  beforeEach(() => vi.resetAllMocks());

  it("requires a deliberate click to accept an email invitation and navigates only after confirmation", async () => {
    vi.mocked(apiClient.post).mockResolvedValue(asPost(receipt("ACCEPTED")));
    renderPage(linkHash("ACCEPTED"));
    expect(await screen.findByRole("heading", { name: /you’re invited/i })).toBeInTheDocument();
    expect(apiClient.post).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Confirm acceptance" }));
    await waitFor(() => expect(apiClient.post).toHaveBeenCalledExactlyOnceWith(
      `/api/v1/groups/invitations/${invitationId}/decision`,
      { decision: "ACCEPTED", token },
    ));
    expect(await screen.findByRole("heading", { name: "Confirmed group" })).toBeInTheDocument();
  });

  it("shows a safe error when an invite link lacks a token", async () => {
    renderPage("#decision=REJECTED");
    expect(await screen.findByRole("alert")).toHaveTextContent(/incomplete or invalid/i);
    expect(apiClient.post).not.toHaveBeenCalled();
  });

  it.each([
    null,
    { message: "Invitation accepted." },
    { ...receipt("ACCEPTED"), success: false },
    { ...receipt("ACCEPTED"), data: { ...receipt("ACCEPTED").data, id: "another-invitation" } },
    { ...receipt("ACCEPTED"), data: { ...receipt("ACCEPTED").data, groupId: "" } },
    { ...receipt("ACCEPTED"), data: { ...receipt("ACCEPTED").data, groupId: "../unexpected" } },
    receipt("REJECTED"),
    { ...receipt("ACCEPTED"), data: { ...receipt("ACCEPTED").data, membershipStatus: null } },
  ])("keeps the original confirmation available after an unconfirmed acceptance: %j", async (invalid) => {
    vi.mocked(apiClient.post).mockResolvedValueOnce(asPost(invalid)).mockResolvedValueOnce(asPost(receipt("ACCEPTED")));
    renderPage(linkHash("ACCEPTED"));
    fireEvent.click(screen.getByRole("button", { name: "Confirm acceptance" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/couldn’t confirm/i);
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Confirmed group" })).not.toBeInTheDocument();
    expect(apiClient.post).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "Confirm acceptance" }));
    expect(await screen.findByRole("heading", { name: "Confirmed group" })).toBeInTheDocument();
    expect(apiClient.post).toHaveBeenCalledTimes(2);
  });

  it("does not show false decline success and permits the same idempotent confirmation", async () => {
    vi.mocked(apiClient.post).mockResolvedValueOnce(asPost({ ...receipt("REJECTED"), data: { ...receipt("REJECTED").data, membershipStatus: "APPROVED" } }))
      .mockResolvedValueOnce(asPost(receipt("REJECTED")));
    renderPage(linkHash("REJECTED"));
    fireEvent.click(screen.getByRole("button", { name: "Confirm rejection" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/couldn’t confirm/i);
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
    const button = screen.getByRole("button", { name: "Confirm rejection" });
    button.focus();
    fireEvent.click(button);
    expect(await screen.findByRole("status")).toHaveTextContent("Invitation declined.");
    expect(screen.queryByRole("button", { name: "Confirm rejection" })).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Browse groups" }).closest(".group-invitation-actions")).not.toBeNull();
    expect(apiClient.post).toHaveBeenCalledTimes(2);
  });

  it("blocks another confirmation while pending and preserves a retry after network failure", async () => {
    let reject!: (reason: Error) => void;
    vi.mocked(apiClient.post).mockImplementationOnce(() => new Promise((_, rej) => { reject = rej; }))
      .mockResolvedValueOnce(asPost(receipt("REJECTED")));
    renderPage(linkHash("REJECTED"));
    fireEvent.click(screen.getByRole("button", { name: "Confirm rejection" }));
    const busy = screen.getByRole("button", { name: "Saving response…" });
    expect(busy).toBeDisabled();
    fireEvent.click(busy);
    expect(apiClient.post).toHaveBeenCalledTimes(1);
    await act(async () => reject(new Error("Unavailable")));
    expect(await screen.findByRole("alert")).toHaveTextContent("Unavailable");
    fireEvent.click(screen.getByRole("button", { name: "Confirm rejection" }));
    expect(await screen.findByRole("status")).toHaveTextContent("Invitation declined.");
  });
});
