import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { apiClient } from "../services/apiClient.ts";
import { GroupCreationPage } from "./GroupCreationPage.tsx";
import { GroupDetailsPage } from "./GroupDetailsPage.tsx";

vi.mock("../services/apiClient.ts", () => ({
  apiClient: { get: vi.fn(), post: vi.fn() },
}));

const Location = () => <output data-testid="current-location">{useLocation().pathname}</output>;
const asApiResponse = (value: unknown) => value as Awaited<ReturnType<typeof apiClient.post>>;
const detailFixture = {
  id: "group-123", name: "Weekend hikers", description: "Hiking together", category: "Outdoors",
  targetAmount: 2500, currency: "ZAR", currentMemberCount: 1, maxMembers: 8,
  owner: { username: "owethu" }, status: "ACTIVE", membership: null,
  permissions: { isOwner: false, isMember: false, canViewMembers: false },
};
const renderCreate = () => render(
  <MemoryRouter initialEntries={["/groups/new"]}>
    <Routes>
      <Route path="/groups/new" element={<GroupCreationPage />} />
      <Route path="/groups/:groupId" element={<><GroupDetailsPage /><Location /></>} />
      <Route path="/groups" element={<><p>Groups page</p><Location /></>} />
    </Routes>
  </MemoryRouter>,
);

const fillValidForm = () => {
  fireEvent.change(screen.getByLabelText(/group name/i), { target: { value: "Weekend hikers" } });
  fireEvent.change(screen.getByLabelText(/category/i), { target: { value: "Outdoors" } });
  fireEvent.change(screen.getByLabelText(/target amount/i), { target: { value: "2500.50" } });
  fireEvent.change(screen.getByLabelText(/maximum members/i), { target: { value: "8" } });
};

describe("GroupCreationPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(apiClient.get).mockResolvedValue(asApiResponse({ success: true, data: detailFixture }));
  });

  it("shows field validation and does not call the API for invalid input", async () => {
    renderCreate();
    fireEvent.click(screen.getByRole("button", { name: "Create group" }));
    expect(await screen.findByText(/group name between 2 and 80/i)).toBeInTheDocument();
    expect(screen.getByText(/enter a category between 2 and 64/i)).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: /group name/i })).toHaveFocus();
    expect(apiClient.post).not.toHaveBeenCalled();
  });

  it("submits the validated payload with idempotency and redirects to the created group's details", async () => {
    vi.mocked(apiClient.post).mockResolvedValue(asApiResponse({ group: { id: "group-123" } }));
    renderCreate();
    fillValidForm();
    fireEvent.change(screen.getByLabelText(/description/i), { target: { value: "A few weekend hikes" } });
    fireEvent.click(screen.getByRole("button", { name: "Create group" }));

    await waitFor(() => expect(screen.getByTestId("current-location")).toHaveTextContent("/groups/group-123"));
    expect(await screen.findByRole("heading", { name: "Weekend hikers" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("link", { name: "Done" }));
    expect(await screen.findByText("Groups page")).toBeInTheDocument();
    expect(screen.getByTestId("current-location")).toHaveTextContent("/groups");
    expect(apiClient.post).toHaveBeenCalledOnce();
    const [path, payload, options] = vi.mocked(apiClient.post).mock.calls[0];
    expect(path).toBe("/api/v1/groups");
    expect(payload).toEqual({
      name: "Weekend hikers", description: "A few weekend hikes", category: "Outdoors",
      targetAmount: 2500.5, currency: "ZAR", maxMembers: 8,
    });
    expect((options as RequestInit).headers).toEqual({ "Idempotency-Key": expect.any(String) });
    expect((options as RequestInit).headers).not.toHaveProperty("account");
  });

  it("shows a loading state and ignores repeated submit events while the request is pending", async () => {
    let resolveRequest: ((value: Awaited<ReturnType<typeof apiClient.post>>) => void) | undefined;
    vi.mocked(apiClient.post).mockImplementation(() => new Promise((resolve) => { resolveRequest = resolve; }));
    renderCreate();
    fillValidForm();
    const form = screen.getByRole("button", { name: "Create group" }).closest("form");
    if (!form) throw new Error("Create form missing");
    fireEvent.submit(form);
    fireEvent.submit(form);

    expect(await screen.findByRole("button", { name: /creating group/i })).toBeDisabled();
    expect(apiClient.post).toHaveBeenCalledOnce();
    resolveRequest?.(asApiResponse({ group: { id: "group-123" } }));
    await waitFor(() => expect(screen.getByTestId("current-location")).toHaveTextContent("/groups/group-123"));
  });

  it("displays backend errors and leaves the form available for retry", async () => {
    vi.mocked(apiClient.post).mockRejectedValue(new Error("Only verified users can create a group."));
    renderCreate();
    fillValidForm();
    fireEvent.click(screen.getByRole("button", { name: "Create group" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Only verified users can create a group.");
    expect(screen.getByRole("button", { name: "Create group" })).toBeEnabled();
  });
});

describe("GroupDetailsPage", () => {
  beforeEach(() => vi.clearAllMocks());

  it("loads the real group response for the creation redirect destination", async () => {
    vi.mocked(apiClient.get).mockResolvedValue(asApiResponse({ success: true, data: detailFixture }));
    render(
      <MemoryRouter initialEntries={["/groups/group-123"]}>
        <Routes><Route path="/groups/:groupId" element={<GroupDetailsPage />} /></Routes>
      </MemoryRouter>,
    );
    expect(await screen.findByRole("heading", { name: "Weekend hikers" })).toBeInTheDocument();
    expect(screen.getByText("1 of 8 members")).toBeInTheDocument();
    expect(apiClient.get).toHaveBeenCalledWith("/api/v1/groups/group-123");
  });
});
