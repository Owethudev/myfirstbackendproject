import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { apiClient } from "../services/apiClient.ts";
import { GroupInvitePanel } from "./GroupInvitePanel.tsx";

vi.mock("../services/apiClient.ts", () => ({ apiClient: { get: vi.fn(), post: vi.fn() } }));
const asGet = (value: unknown) => value as Awaited<ReturnType<typeof apiClient.get>>;
const asPost = (value: unknown) => value as Awaited<ReturnType<typeof apiClient.post>>;

describe("GroupInvitePanel", () => {
  beforeEach(() => vi.resetAllMocks());

  it("searches verified usernames and sends an invite without exposing email addresses", async () => {
    vi.mocked(apiClient.get).mockResolvedValue(asGet({ success: true, data: [{ id: "user-2", username: "samira" }] }));
    vi.mocked(apiClient.post).mockResolvedValue(asPost({ success: true, data: { id: "invitation-1", status: "PENDING", emailStatus: "SENT" }, message: "Invitation sent by email and in-app notification." }));
    render(<GroupInvitePanel groupId="group-1" />);

    fireEvent.change(screen.getByRole("textbox", { name: "Member username" }), { target: { value: "sa" } });
    fireEvent.click(screen.getByRole("button", { name: "Search" }));
    expect(await screen.findByText("@samira")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Invite" }));

    await waitFor(() => expect(apiClient.get).toHaveBeenCalledWith("/api/v1/groups/group-1/invite-candidates?search=sa"));
    expect(apiClient.post).toHaveBeenCalledWith("/api/v1/groups/group-1/invitations", { userId: "user-2" });
    expect(await screen.findByRole("status")).toHaveTextContent(/email and in-app notification/i);
    expect(screen.queryByText(/@example\.test/)).not.toBeInTheDocument();
  });

  it.each([
    ["missing list", { success: true }],
    ["null candidate", { success: true, data: [null] }],
    ["invalid username", { success: true, data: [{ id: "user-2", username: {} }] }],
    ["explicit failure", { success: false, data: [] }],
    ["duplicate candidate ID", { success: true, data: [{ id: "user-2", username: "samira" }, { id: "user-2", username: "samira" }] }],
  ])("rejects malformed search results (%s) and recovers without allowing a stale invite", async (_, malformed) => {
    vi.mocked(apiClient.get)
      .mockResolvedValueOnce(asGet({ success: true, data: [{ id: "user-2", username: "samira" }] }))
      .mockResolvedValueOnce(asGet(malformed))
      .mockResolvedValueOnce(asGet({ success: true, data: [{ id: "user-3", username: "samuel" }] }));
    render(<GroupInvitePanel groupId="group-1" />);
    fireEvent.change(screen.getByRole("textbox", { name: "Member username" }), { target: { value: "sa" } });
    fireEvent.click(screen.getByRole("button", { name: "Search" }));
    await screen.findByText("@samira");
    fireEvent.click(screen.getByRole("button", { name: "Search" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/search/i);
    expect(screen.getByText("@samira")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Invite" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Invite" }));
    expect(apiClient.post).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Search" }));
    await screen.findByText("@samuel");
    expect(screen.queryByText("@samira")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Invite" })).toBeEnabled();
  });

  it.each([
    ["missing receipt", { success: true }],
    ["explicit failure", { success: false, data: { id: "invite-1", status: "PENDING", emailStatus: "SENT" } }],
    ["wrong status", { success: true, data: { id: "invite-1", status: "ACCEPTED", emailStatus: "SENT" } }],
    ["missing ID", { success: true, data: { status: "PENDING", emailStatus: "SENT" } }],
    ["unknown email status", { success: true, data: { id: "invite-1", status: "PENDING", emailStatus: "UNKNOWN" } }],
  ])("does not claim success for an unconfirmed invitation (%s)", async (_, malformed) => {
    vi.mocked(apiClient.get)
      .mockResolvedValueOnce(asGet({ success: true, data: [{ id: "user-2", username: "samira" }] }))
      .mockResolvedValueOnce(asGet({ success: true, data: [] }));
    vi.mocked(apiClient.post).mockResolvedValueOnce(asPost(malformed));
    render(<GroupInvitePanel groupId="group-1" />);
    fireEvent.change(screen.getByRole("textbox", { name: "Member username" }), { target: { value: "sa" } });
    fireEvent.click(screen.getByRole("button", { name: "Search" }));
    await screen.findByText("@samira");
    fireEvent.click(screen.getByRole("button", { name: "Invite" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("could not be confirmed");
    expect(screen.getByText("@samira")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Invite" })).toBeDisabled();
    expect(screen.queryByText(/Invitation sent/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Invite" }));
    expect(apiClient.post).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "Search" }));
    expect(await screen.findByRole("status")).toHaveTextContent("No verified SNPL users found");
    expect(screen.queryByText("@samira")).not.toBeInTheDocument();
    expect(apiClient.post).toHaveBeenCalledTimes(1);
  });

  it("blocks overlapping search and invite requests and does not show results for an edited query", async () => {
    let finishSearch: ((value: unknown) => void) | undefined;
    let finishInvite: ((value: unknown) => void) | undefined;
    vi.mocked(apiClient.get)
      .mockResolvedValueOnce(asGet({ success: true, data: [{ id: "user-2", username: "samira" }] }))
      .mockImplementationOnce(() => new Promise((resolve) => { finishSearch = (value) => resolve(asGet(value)); }));
    vi.mocked(apiClient.post).mockImplementationOnce(() => new Promise((resolve) => { finishInvite = (value) => resolve(asPost(value)); }));
    render(<GroupInvitePanel groupId="group-1" />);
    const input = screen.getByRole("textbox", { name: "Member username" });
    fireEvent.change(input, { target: { value: "sa" } });
    fireEvent.click(screen.getByRole("button", { name: "Search" }));
    await screen.findByText("@samira");
    fireEvent.click(screen.getByRole("button", { name: "Search" }));
    expect(screen.getByRole("button", { name: "Invite" })).toBeDisabled();
    expect(input).toHaveAttribute("readonly");
    fireEvent.click(screen.getByRole("button", { name: "Invite" }));
    expect(apiClient.post).not.toHaveBeenCalled();
    finishSearch?.({ success: true, data: [{ id: "user-2", username: "samira" }] });
    await waitFor(() => expect(screen.getByRole("button", { name: "Invite" })).toBeEnabled());
    fireEvent.change(input, { target: { value: "other" } });
    expect(screen.queryByText("@samira")).not.toBeInTheDocument();
    fireEvent.change(input, { target: { value: "sa" } });
    fireEvent.click(screen.getByRole("button", { name: "Invite" }));
    expect(screen.getByRole("button", { name: "Search" })).toBeDisabled();
    expect(input).toHaveAttribute("readonly");
    fireEvent.submit(input.closest("form")!);
    expect(apiClient.get).toHaveBeenCalledTimes(2);
    finishInvite?.({ success: true, data: { id: "invite-1", status: "PENDING", emailStatus: "FAILED" } });
    expect(await screen.findByRole("status")).toHaveTextContent("In-app invitation sent. Email delivery failed");
    expect(input).not.toHaveAttribute("readonly");
    expect(input).toHaveFocus();
    expect(screen.queryByText("@samira")).not.toBeInTheDocument();
    expect(apiClient.post).toHaveBeenCalledTimes(1);
  });

});
