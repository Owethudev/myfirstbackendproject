import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { Link, MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { AnimatePresence, usePresence } from "framer-motion";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { apiClient } from "../services/apiClient.ts";
import { GroupCreationPage } from "./GroupCreationPage.tsx";
import { GroupDetailsPage } from "./GroupDetailsPage.tsx";

vi.mock("../services/apiClient.ts", () => ({
  apiClient: { get: vi.fn(), post: vi.fn() },
}));

const Location = () => <output data-testid="current-location">{useLocation().pathname}</output>;
const asApiResponse = (value: unknown) => value as Awaited<ReturnType<typeof apiClient.post>>;
const groupId = "507f1f77bcf86cd799439012";
const creationReceipt = { success: true, group: { id: groupId } };
const detailFixture = {
  id: groupId, name: "Weekend hikers", description: "Hiking together", category: "Outdoors",
  targetAmount: 2500, currency: "ZAR", currentMemberCount: 1, maxMembers: 8,
  owner: { username: "owethu" }, status: "ACTIVE", membership: null,
  permissions: { isOwner: false, isMember: false, canViewMembers: false },
};
const renderCreate = () => render(
  <MemoryRouter initialEntries={["/groups/new"]}>
    <Routes>
      <Route path="/groups/new" element={<><GroupCreationPage /><Link to="/groups">Leave creation</Link></>} />
      <Route path="/groups/:groupId" element={<><GroupDetailsPage /><Location /></>} />
      <Route path="/groups" element={<><p>Groups page</p><Location /></>} />
    </Routes>
  </MemoryRouter>,
);

// Deliberately keep the exiting route mounted, as AppRoutes does while animating.
function HoldExit({ children }: { children: ReactNode }) {
  const [present] = usePresence();
  return <section data-testid="route-presence" data-present={present}>{children}</section>;
}
function AnimatedCreateRoutes() {
  const location = useLocation();
  return <>
    <Link to="/groups">Leave creation</Link>
    <Link to="/groups/new">Return to creation</Link>
    <Location />
    <AnimatePresence mode="wait" initial={false}>
      <HoldExit key={location.pathname}>
        <Routes location={location}>
          <Route path="/groups/new" element={<GroupCreationPage />} />
          <Route path="/groups" element={<p>Groups page</p>} />
          <Route path="/groups/:groupId" element={<p>Group details</p>} />
        </Routes>
      </HoldExit>
    </AnimatePresence>
  </>;
}

const fillValidForm = () => {
  fireEvent.change(screen.getByLabelText(/group name/i), { target: { value: "Weekend hikers" } });
  fireEvent.change(screen.getByLabelText(/category/i), { target: { value: "Outdoors" } });
  fireEvent.change(screen.getByLabelText(/target amount/i), { target: { value: "2500.50" } });
  fireEvent.change(screen.getByLabelText(/maximum members/i), { target: { value: "8" } });
};

describe("GroupCreationPage", () => {
  beforeEach(() => {
    vi.resetAllMocks();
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
    vi.mocked(apiClient.post).mockResolvedValue(asApiResponse(creationReceipt));
    renderCreate();
    fillValidForm();
    fireEvent.change(screen.getByLabelText(/description/i), { target: { value: "A few weekend hikes" } });
    fireEvent.click(screen.getByRole("button", { name: "Create group" }));

    await waitFor(() => expect(screen.getByTestId("current-location")).toHaveTextContent(`/groups/${groupId}`));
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
    resolveRequest?.(asApiResponse(creationReceipt));
    await waitFor(() => expect(screen.getByTestId("current-location")).toHaveTextContent(`/groups/${groupId}`));
  });

  it("does not replace a different route when an earlier creation completes after leaving", async () => {
    let resolveRequest: ((value: Awaited<ReturnType<typeof apiClient.post>>) => void) | undefined;
    vi.mocked(apiClient.post).mockImplementation(() => new Promise((resolve) => { resolveRequest = resolve; }));
    renderCreate();
    fillValidForm();
    fireEvent.click(screen.getByRole("button", { name: "Create group" }));
    fireEvent.click(screen.getByRole("link", { name: "Leave creation" }));
    expect(await screen.findByText("Groups page")).toBeInTheDocument();
    await act(async () => { resolveRequest?.(asApiResponse(creationReceipt)); });
    expect(screen.getByTestId("current-location")).toHaveTextContent(/^\/groups$/);
    expect(screen.getByText("Groups page")).toBeInTheDocument();
    expect(apiClient.post).toHaveBeenCalledOnce();
    expect(apiClient.get).not.toHaveBeenCalled();
  });

  it("ignores a creation success even while the departing page is still animating out", async () => {
    let resolveRequest: ((value: Awaited<ReturnType<typeof apiClient.post>>) => void) | undefined;
    vi.mocked(apiClient.post).mockImplementation(() => new Promise((resolve) => { resolveRequest = resolve; }));
    render(<MemoryRouter initialEntries={["/groups/new"]}><AnimatedCreateRoutes /></MemoryRouter>);
    fillValidForm();
    fireEvent.click(screen.getByRole("button", { name: "Create group" }));
    fireEvent.click(screen.getByRole("link", { name: "Leave creation" }));
    expect(screen.getByTestId("route-presence")).toHaveAttribute("data-present", "false");
    expect(screen.getByRole("heading", { name: "Create a group" })).toBeInTheDocument();
    await act(async () => { resolveRequest?.(asApiResponse(creationReceipt)); });
    expect(screen.getByTestId("current-location")).toHaveTextContent(/^\/groups$/);
    expect(apiClient.post).toHaveBeenCalledOnce();
  });

  it("unlocks the form after a request settles during exit and the user returns before unmount", async () => {
    let resolveRequest: ((value: Awaited<ReturnType<typeof apiClient.post>>) => void) | undefined;
    vi.mocked(apiClient.post)
      .mockImplementationOnce(() => new Promise((resolve) => { resolveRequest = resolve; }))
      .mockResolvedValueOnce(asApiResponse(creationReceipt));
    render(<MemoryRouter initialEntries={["/groups/new"]}><AnimatedCreateRoutes /></MemoryRouter>);
    fillValidForm();
    fireEvent.click(screen.getByRole("button", { name: "Create group" }));
    fireEvent.click(screen.getByRole("link", { name: "Leave creation" }));
    await act(async () => { resolveRequest?.(asApiResponse(creationReceipt)); });
    fireEvent.click(screen.getByRole("link", { name: "Return to creation" }));
    expect(screen.getByTestId("current-location")).toHaveTextContent(/^\/groups\/new$/);
    expect(screen.getByRole("button", { name: "Create group" })).toBeEnabled();
    expect(screen.getByLabelText(/group name/i)).toHaveValue("Weekend hikers");
    fireEvent.click(screen.getByRole("button", { name: "Create group" }));
    await waitFor(() => expect(screen.getByTestId("current-location")).toHaveTextContent(`/groups/${groupId}`));
    expect(vi.mocked(apiClient.post).mock.calls[1]).toEqual(vi.mocked(apiClient.post).mock.calls[0]);
  });

  it("keeps the submitted details frozen while pending, then allows an identical retry after an unconfirmed receipt", async () => {
    let resolveRequest: ((value: Awaited<ReturnType<typeof apiClient.post>>) => void) | undefined;
    vi.mocked(apiClient.post)
      .mockImplementationOnce(() => new Promise((resolve) => { resolveRequest = resolve; }))
      .mockResolvedValueOnce(asApiResponse(creationReceipt));
    renderCreate();
    fillValidForm();
    fireEvent.change(screen.getByLabelText(/description/i), { target: { value: "Original description" } });
    fireEvent.click(screen.getByRole("button", { name: "Create group" }));

    const fields = [
      ["Group name", "Changed group", "Weekend hikers"],
      ["Description", "Changed description", "Original description"],
      ["Category", "Changed category", "Outdoors"],
      ["Target amount", "123", 2500.5],
      ["Maximum members", "3", 8],
    ] as const;
    for (const [label, attemptedValue, originalValue] of fields) {
      const field = screen.getByLabelText(new RegExp(label, "i"));
      expect(field).toHaveAttribute("readonly");
      fireEvent.change(field, { target: { value: attemptedValue } });
      expect(field).toHaveValue(originalValue);
    }

    resolveRequest?.(asApiResponse({ success: false }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/couldn’t confirm group creation/i);
    for (const [label, , originalValue] of fields) {
      const field = screen.getByLabelText(new RegExp(label, "i"));
      expect(field).not.toHaveAttribute("readonly");
      expect(field).toHaveValue(originalValue);
    }
    fireEvent.click(screen.getByRole("button", { name: "Create group" }));
    await waitFor(() => expect(screen.getByTestId("current-location")).toHaveTextContent(`/groups/${groupId}`));
    expect(apiClient.post).toHaveBeenCalledTimes(2);
    expect(vi.mocked(apiClient.post).mock.calls[1]).toEqual(vi.mocked(apiClient.post).mock.calls[0]);
  });

  it.each([
    ["failed receipt", { success: false, group: { id: groupId } }],
    ["missing success", { group: { id: groupId } }],
    ["truthy success", { success: "true", group: { id: groupId } }],
    ["null response", null],
    ["missing group", { success: true }],
    ["blank id", { success: true, group: { id: "" } }],
    ["numeric id", { success: true, group: { id: 123 } }],
    ["object id", { success: true, group: { id: {} } }],
    ["invalid id", { success: true, group: { id: "not-a-group-id" } }],
  ])("keeps the draft and safely retries after a %s", async (_label, receipt) => {
    vi.mocked(apiClient.post)
      .mockResolvedValueOnce(asApiResponse(receipt))
      .mockResolvedValueOnce(asApiResponse(creationReceipt));
    renderCreate();
    fillValidForm();
    fireEvent.change(screen.getByLabelText(/description/i), { target: { value: "Keep this draft" } });
    fireEvent.click(screen.getByRole("button", { name: "Create group" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/couldn’t confirm group creation/i);
    expect(screen.getByRole("heading", { name: "Create a group" })).toBeInTheDocument();
    expect(screen.getByLabelText(/group name/i)).toHaveValue("Weekend hikers");
    expect(screen.getByLabelText(/description/i)).toHaveValue("Keep this draft");
    expect(screen.getByLabelText(/category/i)).toHaveValue("Outdoors");
    expect(screen.getByLabelText(/target amount/i)).toHaveValue(2500.5);
    expect(screen.getByLabelText(/maximum members/i)).toHaveValue(8);
    expect(apiClient.get).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Create group" }));
    await waitFor(() => expect(screen.getByTestId("current-location")).toHaveTextContent(`/groups/${groupId}`));
    expect(apiClient.post).toHaveBeenCalledTimes(2);
    expect(vi.mocked(apiClient.post).mock.calls[1]).toEqual(vi.mocked(apiClient.post).mock.calls[0]);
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
      <MemoryRouter initialEntries={[`/groups/${groupId}`]}>
        <Routes><Route path="/groups/:groupId" element={<GroupDetailsPage />} /></Routes>
      </MemoryRouter>,
    );
    expect(await screen.findByRole("heading", { name: "Weekend hikers" })).toBeInTheDocument();
    expect(screen.getByText("1 of 8 members")).toBeInTheDocument();
    expect(apiClient.get).toHaveBeenCalledWith(`/api/v1/groups/${groupId}`);
  });
});
