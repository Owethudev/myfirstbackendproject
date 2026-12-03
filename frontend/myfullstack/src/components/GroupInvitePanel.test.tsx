import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { apiClient } from "../services/apiClient.ts";
import { GroupInvitePanel } from "./GroupInvitePanel.tsx";

vi.mock("../services/apiClient.ts", () => ({ apiClient: { get: vi.fn(), post: vi.fn() } }));
const asGet = (value: unknown) => value as Awaited<ReturnType<typeof apiClient.get>>;
const asPost = (value: unknown) => value as Awaited<ReturnType<typeof apiClient.post>>;

describe("GroupInvitePanel", () => {
  beforeEach(() => vi.clearAllMocks());

  it("searches verified usernames and sends an invite without exposing email addresses", async () => {
    vi.mocked(apiClient.get).mockResolvedValue(asGet({ data: [{ id: "user-2", username: "samira" }] }));
    vi.mocked(apiClient.post).mockResolvedValue(asPost({ message: "Invitation sent by email and in-app notification." }));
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
});
