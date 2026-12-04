import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { apiClient } from "../services/apiClient.ts";
import { GroupInvitationPage } from "./GroupInvitationPage.tsx";

vi.mock("../services/apiClient.ts", () => ({ apiClient: { post: vi.fn() } }));
const asPost = (value: unknown) => value as Awaited<ReturnType<typeof apiClient.post>>;

const renderPage = (hash: string) => render(
  <MemoryRouter initialEntries={[`/groups/invitations/invite-1${hash}`]}>
    <Routes><Route path="/groups/invitations/:invitationId" element={<GroupInvitationPage />} /></Routes>
  </MemoryRouter>,
);

describe("GroupInvitationPage", () => {
  beforeEach(() => vi.clearAllMocks());

  it("requires a deliberate click to accept an email invitation", async () => {
    vi.mocked(apiClient.post).mockResolvedValue(asPost({ message: "Invitation accepted. You’re now a member of the group." }));
    const hash = `#${new URLSearchParams({ token: "t".repeat(43), decision: "ACCEPTED" })}`;
    renderPage(hash);
    expect(await screen.findByRole("heading", { name: /you’re invited/i })).toBeInTheDocument();
    expect(apiClient.post).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Confirm acceptance" }));
    await waitFor(() => expect(apiClient.post).toHaveBeenCalledWith(
      "/api/v1/groups/invitations/invite-1/decision",
      { decision: "ACCEPTED", token: "t".repeat(43) },
    ));
    expect(await screen.findByRole("status")).toHaveTextContent(/now a member/i);
    expect(screen.getByRole("link", { name: "Browse groups" }).closest(".group-invitation-actions")).not.toBeNull();
  });

  it("shows a safe error when an invite link lacks a token", async () => {
    renderPage("#decision=REJECTED");
    expect(await screen.findByRole("alert")).toHaveTextContent(/incomplete or invalid/i);
    expect(apiClient.post).not.toHaveBeenCalled();
  });
});
