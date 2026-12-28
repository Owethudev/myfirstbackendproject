import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { apiClient } from "../services/apiClient.ts";
import { GroupDiscoveryPage } from "./GroupDiscoveryPage.tsx";

vi.mock("../services/apiClient.ts", () => ({ apiClient: { get: vi.fn() } }));

const asResponse = (value: unknown) => value as Awaited<ReturnType<typeof apiClient.get>>;
const group = {
  id: "group-1", name: "Weekend hikers", description: "Walks around Cape Town", category: "Outdoors",
  targetAmount: 2500, currency: "ZAR", currentMemberCount: 2, maxMembers: 8,
  owner: { username: "owethu" }, status: "ACTIVE", createdAt: "2026-11-20T12:00:00.000Z",
};
const pageResponse = (page = 1, pages = 1, data: Array<Omit<typeof group, "owner"> & { owner: { username: string } | null }> = [group]) => asResponse({
  success: true,
  data,
  pagination: { page, limit: 12, total: pages > 1 ? (pages - 1) * 12 + data.length : data.length, pages },
});
const renderPage = (initialEntry = "/groups") => render(<MemoryRouter initialEntries={[initialEntry]}><GroupDiscoveryPage /></MemoryRouter>);

describe("GroupDiscoveryPage", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    window.localStorage.clear();
  });

  it("loads public groups from the backend and displays permitted card details", async () => {
    vi.mocked(apiClient.get).mockResolvedValue(pageResponse());
    renderPage();
    expect(screen.getByRole("status")).toHaveTextContent("Loading groups");
    expect(await screen.findByRole("heading", { name: "Weekend hikers" })).toBeInTheDocument();
    expect(screen.getByText("Outdoors")).toBeInTheDocument();
    expect(screen.getByText(/organised by/i)).toHaveTextContent("owethu");
    expect(screen.getByText("2/8 members")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /view group/i })).toHaveAttribute("href", "/groups/group-1");
    expect(screen.queryByRole("link", { name: /create group/i })).not.toBeInTheDocument();
    expect(apiClient.get).toHaveBeenCalledWith("/api/v1/groups?page=1&limit=12", { signal: expect.any(AbortSignal) });
    expect(screen.queryByText(/account/i)).not.toBeInTheDocument();
  });

  it("places the create group action on the groups page for signed-in users", async () => {
    window.localStorage.setItem("snpl_user", JSON.stringify({
      id: "user-1",
      username: "maya",
      email: "maya@example.test",
      role: "user",
    }));
    vi.mocked(apiClient.get).mockResolvedValue(pageResponse(1, 0, []));

    renderPage();

    expect(await screen.findByRole("link", { name: /create group/i })).toHaveAttribute("href", "/groups/new");
    expect(screen.getByRole("button", { name: "My groups" })).toBeInTheDocument();
  });

  it("loads only the signed-in user's approved groups in the My groups view", async () => {
    window.localStorage.setItem("snpl_user", JSON.stringify({ id: "user-1", username: "maya", email: "maya@example.test", role: "user" }));
    vi.mocked(apiClient.get).mockResolvedValue(pageResponse());
    renderPage();
    await screen.findByRole("heading", { name: "Weekend hikers" });
    fireEvent.click(screen.getByRole("button", { name: "My groups" }));
    await waitFor(() => expect(apiClient.get).toHaveBeenLastCalledWith("/api/v1/groups/mine?page=1&limit=12", { signal: expect.any(AbortSignal) }));
    expect(await screen.findByRole("heading", { name: "My groups" })).toBeInTheDocument();
    expect(screen.getByText("1 group you’re in")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /view group/i })).toHaveAttribute("href", "/groups/group-1");
  });

  it("explains an empty My groups list and offers discovery", async () => {
    window.localStorage.setItem("snpl_user", JSON.stringify({ id: "user-1", username: "maya", email: "maya@example.test", role: "user" }));
    vi.mocked(apiClient.get).mockResolvedValue(pageResponse(1, 0, []));
    renderPage("/groups?view=mine");
    expect(await screen.findByRole("heading", { name: "You’re not in any groups yet" })).toBeInTheDocument();
    fireEvent.click(screen.getAllByRole("button", { name: "Discover groups" }).at(-1)!);
    await waitFor(() => expect(apiClient.get).toHaveBeenLastCalledWith("/api/v1/groups?page=1&limit=12", { signal: expect.any(AbortSignal) }));
  });

  it("submits name and category filters as encoded backend query values", async () => {
    vi.mocked(apiClient.get).mockResolvedValue(pageResponse());
    renderPage();
    await screen.findByRole("heading", { name: "Weekend hikers" });
    fireEvent.change(screen.getByRole("textbox", { name: "Search groups" }), { target: { value: "weekend walk" } });
    fireEvent.change(screen.getByRole("textbox", { name: "Filter by category" }), { target: { value: "Outdoors" } });
    fireEvent.click(screen.getByRole("button", { name: "Search" }));
    await waitFor(() => expect(apiClient.get).toHaveBeenLastCalledWith("/api/v1/groups?page=1&limit=12&search=weekend+walk&category=Outdoors", { signal: expect.any(AbortSignal) }));
  });

  it("returns focus to the search field when clearing filters and keeps it through the refreshed results", async () => {
    let finishClear!: (value: ReturnType<typeof pageResponse>) => void;
    const pendingClear = new Promise<ReturnType<typeof pageResponse>>((resolve) => { finishClear = resolve; });
    vi.mocked(apiClient.get)
      .mockResolvedValueOnce(pageResponse())
      .mockResolvedValueOnce(pageResponse(1, 0, []))
      .mockReturnValueOnce(pendingClear);
    renderPage();
    await screen.findByRole("heading", { name: "Weekend hikers" });
    const search = screen.getByRole("textbox", { name: "Search groups" });
    const category = screen.getByRole("textbox", { name: "Filter by category" });
    fireEvent.change(search, { target: { value: "missing group" } });
    fireEvent.change(category, { target: { value: "Other" } });
    fireEvent.click(screen.getByRole("button", { name: "Search" }));
    const clear = await screen.findByRole("button", { name: "Clear filters" });
    clear.focus();
    fireEvent.click(clear);
    expect(search).toHaveFocus();
    expect(search).toHaveValue("");
    expect(category).toHaveValue("");
    expect(screen.getByRole("status")).toHaveTextContent("Loading groups");
    expect(apiClient.get).toHaveBeenLastCalledWith("/api/v1/groups?page=1&limit=12", { signal: expect.any(AbortSignal) });
    finishClear(pageResponse());
    expect(await screen.findByRole("heading", { name: "Weekend hikers" })).toBeInTheDocument();
    expect(search).toHaveFocus();
  });

  it("paginates using the API result and requests the next page", async () => {
    vi.mocked(apiClient.get).mockResolvedValueOnce(pageResponse(1, 3)).mockResolvedValueOnce(pageResponse(2, 3));
    renderPage();
    expect(await screen.findByText("Page 1 of 3")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    await waitFor(() => expect(apiClient.get).toHaveBeenLastCalledWith("/api/v1/groups?page=2&limit=12", { signal: expect.any(AbortSignal) }));
    expect(await screen.findByText("Page 2 of 3")).toBeInTheDocument();
  });

  it.each([
    ["/groups", "Discover groups", "/api/v1/groups", 1, 1],
    ["/groups?view=mine", "My groups", "/api/v1/groups/mine", 0, 0],
    ["/groups", "Discover groups", "/api/v1/groups", 13, 2],
  ])("recovers an empty later page in %s without losing filters when the result count changes", async (path, title, endpoint, total, pages) => {
    if (path.includes("mine")) {
      window.localStorage.setItem("snpl_user", JSON.stringify({ id: "user-1", username: "maya", email: "maya@example.test", role: "user" }));
    }
    vi.mocked(apiClient.get)
      .mockResolvedValueOnce(pageResponse())
      .mockResolvedValueOnce(pageResponse(1, 2))
      .mockResolvedValueOnce(asResponse({ success: true, data: [], pagination: { page: 2, limit: 12, total, pages } }))
      .mockResolvedValueOnce(pageResponse());
    renderPage(path);
    await screen.findByRole("heading", { name: "Weekend hikers" });
    fireEvent.change(screen.getByRole("textbox", { name: "Search groups" }), { target: { value: "weekend" } });
    fireEvent.change(screen.getByRole("textbox", { name: "Filter by category" }), { target: { value: "Outdoors" } });
    fireEvent.click(screen.getByRole("button", { name: "Search" }));
    await screen.findByText("Page 1 of 2");
    const next = screen.getByRole("button", { name: "Next" });
    next.focus();
    fireEvent.click(next);
    expect(await screen.findByRole("heading", { name: "No groups on this page" })).toBeInTheDocument();
    const heading = screen.getByRole("heading", { name: title, level: 1 });
    expect(heading).toHaveFocus();
    expect(screen.queryByRole("heading", { name: "No groups found" })).not.toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "You’re not in any groups yet" })).not.toBeInTheDocument();
    const previous = screen.getByRole("button", { name: "Previous" });
    previous.focus();
    fireEvent.click(previous);
    expect(await screen.findByRole("heading", { name: "Weekend hikers" })).toBeInTheDocument();
    expect(heading).toHaveFocus();
    expect(screen.getByRole("textbox", { name: "Search groups" })).toHaveValue("weekend");
    expect(screen.getByRole("textbox", { name: "Filter by category" })).toHaveValue("Outdoors");
    expect(apiClient.get).toHaveBeenLastCalledWith(`${endpoint}?page=1&limit=12&search=weekend&category=Outdoors`, { signal: expect.any(AbortSignal) });
  });

  it("can retry an empty later page without navigating away", async () => {
    vi.mocked(apiClient.get)
      .mockResolvedValueOnce(pageResponse(1, 2))
      .mockResolvedValueOnce(asResponse({ success: true, data: [], pagination: { page: 2, limit: 12, total: 13, pages: 2 } }))
      .mockResolvedValueOnce(pageResponse(2, 2));
    renderPage();
    await screen.findByText("Page 1 of 2");
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    const retry = await screen.findByRole("button", { name: "Try again" });
    retry.focus();
    fireEvent.click(retry);
    expect(await screen.findByText("Page 2 of 2")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Discover groups" })).toHaveFocus();
    expect(apiClient.get).toHaveBeenLastCalledWith("/api/v1/groups?page=2&limit=12", { signal: expect.any(AbortSignal) });
  });

  it("keeps a path back when groups still arrive on a page beyond the updated count", async () => {
    vi.mocked(apiClient.get)
      .mockResolvedValueOnce(pageResponse(1, 2))
      .mockResolvedValueOnce(pageResponse(2, 1))
      .mockResolvedValueOnce(pageResponse());
    renderPage();
    await screen.findByText("Page 1 of 2");
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    expect(await screen.findByText("Page 2")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Weekend hikers" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Next" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Previous" })).toBeEnabled();
    fireEvent.click(screen.getByRole("button", { name: "Previous" }));
    await waitFor(() => expect(apiClient.get).toHaveBeenLastCalledWith("/api/v1/groups?page=1&limit=12", { signal: expect.any(AbortSignal) }));
    expect(await screen.findByRole("heading", { name: "Weekend hikers" })).toBeInTheDocument();
  });

  it("shows an empty state without substituting sample groups", async () => {
    vi.mocked(apiClient.get).mockResolvedValue(pageResponse(1, 0, []));
    renderPage();
    expect(await screen.findByRole("heading", { name: "No groups found" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Weekend hikers" })).not.toBeInTheDocument();
  });

  it("offers retry when the server sends an unexpected response shape", async () => {
    vi.mocked(apiClient.get).mockResolvedValueOnce(asResponse({})).mockResolvedValueOnce(pageResponse());
    renderPage();
    expect(await screen.findByRole("alert")).toHaveTextContent("Unable to load groups.");
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("heading", { name: "Weekend hikers" })).toBeInTheDocument();
  });

  it.each([
    ["/groups", "Discover groups", "/api/v1/groups", "Loading groups"],
    ["/groups?view=mine", "My groups", "/api/v1/groups/mine", "Loading your groups"],
  ])("keeps focus on the page heading while retrying %s", async (path, title, endpoint, loadingLabel) => {
    if (path.includes("mine")) {
      window.localStorage.setItem("snpl_user", JSON.stringify({ id: "user-1", username: "maya", email: "maya@example.test", role: "user" }));
    }
    let resolveRetry!: (result: ReturnType<typeof pageResponse>) => void;
    const pendingRetry = new Promise<ReturnType<typeof pageResponse>>((resolve) => { resolveRetry = resolve; });
    vi.mocked(apiClient.get).mockRejectedValueOnce(new Error("Groups are unavailable.")).mockReturnValueOnce(pendingRetry);
    renderPage(path);
    const retry = await screen.findByRole("button", { name: "Try again" });
    const heading = screen.getByRole("heading", { name: title, level: 1 });
    retry.focus();
    fireEvent.click(retry);
    expect(screen.getByRole("status")).toHaveTextContent(loadingLabel);
    expect(heading).toHaveFocus();
    resolveRetry(pageResponse());
    expect(await screen.findByRole("heading", { name: "Weekend hikers" })).toBeInTheDocument();
    expect(heading).toHaveFocus();
    expect(apiClient.get).toHaveBeenLastCalledWith(`${endpoint}?page=1&limit=12`, { signal: expect.any(AbortSignal) });
  });

  const payload = { success: true, data: [group], pagination: { page: 1, limit: 12, total: 1, pages: 1 } };

  it.each([
    ["failed envelope", { ...payload, success: false, data: [], pagination: { page: 1, limit: 12, total: 0, pages: 0 } }],
    ["null card", { ...payload, data: [null] }],
    ["missing status", { ...payload, data: [{ ...group, status: undefined }] }],
    ["invalid currency", { ...payload, data: [{ ...group, currency: "invalid" }] }],
    ["missing name", { ...payload, data: [{ ...group, name: "" }] }],
    ["invalid target", { ...payload, data: [{ ...group, targetAmount: "2500" }] }],
    ["invalid owner", { ...payload, data: [{ ...group, owner: { username: null } }] }],
    ["invalid member count", { ...payload, data: [{ ...group, currentMemberCount: -1 }] }],
    ["invalid capacity", { ...payload, data: [{ ...group, maxMembers: 0 }] }],
    ["duplicate card", { ...payload, data: [group, group] }],
    ["wrong page", { ...payload, pagination: { ...payload.pagination, page: 2 } }],
    ["wrong limit", { ...payload, pagination: { ...payload.pagination, limit: 20 } }],
    ["negative total", { ...payload, pagination: { ...payload.pagination, total: -1 } }],
    ["invalid pages", { ...payload, pagination: { ...payload.pagination, pages: 1.5 } }],
    ["inconsistent pages", { ...payload, pagination: { ...payload.pagination, pages: 3 } }],
  ])("rejects %s instead of rendering a misleading catalogue, then retries", async (_case, response) => {
    vi.mocked(apiClient.get).mockResolvedValueOnce(asResponse(response)).mockResolvedValueOnce(pageResponse());
    renderPage();
    expect(await screen.findByRole("heading", { name: "Groups unavailable" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "No groups found" })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /view group/i })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("heading", { name: "Weekend hikers" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /view group/i })).toBeInTheDocument();
  });

  it("recovers malformed My groups results without losing the selected filters", async () => {
    window.localStorage.setItem("snpl_user", JSON.stringify({ id: "user-1", username: "maya", email: "maya@example.test", role: "user" }));
    vi.mocked(apiClient.get)
      .mockResolvedValueOnce(pageResponse())
      .mockResolvedValueOnce(asResponse({ ...payload, data: [null] }))
      .mockResolvedValueOnce(pageResponse(1, 1, [{ ...group, status: "CLOSING", owner: null, description: "" }]));
    renderPage("/groups?view=mine");
    await screen.findByRole("heading", { name: "Weekend hikers" });
    fireEvent.change(screen.getByRole("textbox", { name: "Search groups" }), { target: { value: "weekend" } });
    fireEvent.change(screen.getByRole("textbox", { name: "Filter by category" }), { target: { value: "Outdoors" } });
    fireEvent.click(screen.getByRole("button", { name: "Search" }));
    expect(await screen.findByRole("heading", { name: "Groups unavailable" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("heading", { name: "Weekend hikers" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "My groups" })).toHaveFocus();
    expect(screen.getByRole("textbox", { name: "Search groups" })).toHaveValue("weekend");
    expect(screen.getByRole("textbox", { name: "Filter by category" })).toHaveValue("Outdoors");
    expect(screen.getByText("closing")).toBeInTheDocument();
    expect(screen.getByText("SNPL member")).toBeInTheDocument();
    expect(screen.getByText("No description provided.")).toBeInTheDocument();
    expect(apiClient.get).toHaveBeenLastCalledWith("/api/v1/groups/mine?page=1&limit=12&search=weekend&category=Outdoors", { signal: expect.any(AbortSignal) });
  });

  it("shows API errors and retries the backend request", async () => {
    vi.mocked(apiClient.get).mockRejectedValueOnce(new Error("Groups are unavailable.")).mockResolvedValueOnce(pageResponse());
    renderPage();
    expect(await screen.findByRole("alert")).toHaveTextContent("Groups are unavailable.");
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("heading", { name: "Weekend hikers" })).toBeInTheDocument();
  });
});
