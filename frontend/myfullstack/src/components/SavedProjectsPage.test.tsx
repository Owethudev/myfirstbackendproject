import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, expect, it, vi } from "vitest";
import { getBookmarkStatuses, listSavedProjects, setProjectSaved } from "../services/bookmarkService.ts";
import type { UserProfile } from "../types.ts";
import { Feed } from "./Feed.tsx";
import { SavedProjectsPage } from "./SavedProjectsPage.tsx";

vi.mock("../services/bookmarkService.ts", () => ({
  getBookmarkStatuses: vi.fn(),
  listSavedProjects: vi.fn(),
  setProjectSaved: vi.fn(),
}));

const project = { _id: "1", name: "Green gardens", description: "Grow things", portfolio: "https://example.com/" };
const user: UserProfile = { id: "user", username: "member", email: "member@example.com", role: "user" };

const renderFeed = (viewer: UserProfile | null) => render(<MemoryRouter><Feed
  posts={[project]}
  user={viewer}
  viewMode="grid"
  requestState={{ status: "ready" }}
  onRetry={vi.fn()}
  onViewModeChange={vi.fn()}
  onDeletePost={vi.fn()}
/></MemoryRouter>);

beforeEach(() => {
  vi.resetAllMocks();
});

it("keeps the public feed usable without reading or showing any guest bookmarks", () => {
  renderFeed(null);
  expect(screen.getByRole("heading", { name: project.name })).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: /save project:/i })).not.toBeInTheDocument();
  expect(screen.queryByRole("link", { name: "Saved projects" })).not.toBeInTheDocument();
  expect(getBookmarkStatuses).not.toHaveBeenCalled();
});

it("loads a member's saved state and confirms save and remove actions", async () => {
  vi.mocked(getBookmarkStatuses).mockResolvedValue([]);
  vi.mocked(setProjectSaved).mockResolvedValue(undefined);
  renderFeed(user);
  const toggle = screen.getByRole("button", { name: /save project:/i });
  expect(screen.getByRole("link", { name: "Saved projects" })).toHaveAttribute("href", "/saved-projects");
  await waitFor(() => expect(toggle).toBeEnabled());
  expect(getBookmarkStatuses).toHaveBeenCalledWith([project._id]);
  fireEvent.click(toggle);
  await waitFor(() => expect(toggle).toHaveAttribute("aria-pressed", "true"));
  expect(setProjectSaved).toHaveBeenCalledWith(project._id, true);
  fireEvent.click(toggle);
  await waitFor(() => expect(toggle).toHaveAttribute("aria-pressed", "false"));
  expect(setProjectSaved).toHaveBeenCalledWith(project._id, false);
});

it("shows the private saved list, and refreshes it after a removal", async () => {
  vi.mocked(listSavedProjects).mockResolvedValueOnce({ items: [project], hasNextPage: false })
    .mockResolvedValueOnce({ items: [], hasNextPage: false });
  vi.mocked(setProjectSaved).mockResolvedValue(undefined);
  render(<MemoryRouter><SavedProjectsPage /></MemoryRouter>);
  expect(await screen.findByRole("heading", { name: project.name })).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Remove Green gardens from saved projects" }));
  expect(await screen.findByText(/No saved projects yet/i)).toBeInTheDocument();
  expect(setProjectSaved).toHaveBeenCalledWith(project._id, false);
});

it("keeps saved projects visible when removal fails and lets the member retry", async () => {
  vi.mocked(listSavedProjects)
    .mockResolvedValueOnce({ items: [project], hasNextPage: false })
    .mockResolvedValueOnce({ items: [], hasNextPage: false });
  vi.mocked(setProjectSaved)
    .mockRejectedValueOnce(new Error("Could not remove this project"))
    .mockResolvedValueOnce(undefined);
  render(<MemoryRouter><SavedProjectsPage /></MemoryRouter>);

  const remove = await screen.findByRole("button", { name: "Remove Green gardens from saved projects" });
  fireEvent.click(remove);
  expect(await screen.findByRole("alert")).toHaveTextContent("Could not remove this project");
  expect(listSavedProjects).toHaveBeenCalledTimes(1);
  expect(screen.getByRole("heading", { name: project.name })).toBeInTheDocument();
  expect(remove).toBeEnabled();

  fireEvent.click(remove);
  expect(await screen.findByText(/No saved projects yet/i)).toBeInTheDocument();
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  expect(listSavedProjects).toHaveBeenCalledTimes(2);
  expect(setProjectSaved).toHaveBeenCalledTimes(2);
});

it("returns to the previous page after removing the final saved project on a later page", async () => {
  const laterProject = { ...project, _id: "2", name: "Later project" };
  vi.mocked(listSavedProjects)
    .mockResolvedValueOnce({ items: [project], hasNextPage: true })
    .mockResolvedValueOnce({ items: [laterProject], hasNextPage: false })
    .mockResolvedValueOnce({ items: [], hasNextPage: false })
    .mockResolvedValueOnce({ items: [project], hasNextPage: false });
  vi.mocked(setProjectSaved).mockResolvedValueOnce(undefined);
  render(<MemoryRouter><SavedProjectsPage /></MemoryRouter>);

  fireEvent.click(await screen.findByRole("button", { name: "Next" }));
  fireEvent.click(await screen.findByRole("button", { name: "Remove Later project from saved projects" }));
  expect(await screen.findByRole("heading", { name: project.name })).toBeInTheDocument();
  expect(vi.mocked(listSavedProjects).mock.calls.map(([page]) => page)).toEqual([1, 2, 2, 1]);
  expect(setProjectSaved).toHaveBeenCalledWith(laterProject._id, false);
});

it("keeps keyboard focus on Saved projects when retry removes the error button", async () => {
  vi.mocked(listSavedProjects)
    .mockRejectedValueOnce(new Error("Temporary connection failure"))
    .mockResolvedValueOnce({ items: [project], hasNextPage: false });
  render(<MemoryRouter><SavedProjectsPage /></MemoryRouter>);

  const retry = await screen.findByRole("button", { name: "Try again" });
  const heading = screen.getByRole("heading", { name: "Saved projects" });
  retry.focus();
  expect(retry).toHaveFocus();
  fireEvent.click(retry);

  expect(screen.queryByRole("button", { name: "Try again" })).not.toBeInTheDocument();
  expect(heading).toHaveFocus();
  expect(await screen.findByRole("heading", { name: project.name })).toBeInTheDocument();
  expect(heading).toHaveFocus();
  expect(vi.mocked(listSavedProjects).mock.calls).toEqual([[1], [1]]);
  expect(setProjectSaved).not.toHaveBeenCalled();
});

it("moves keyboard focus to the stable heading while a removal and list refresh are pending", async () => {
  let finishRemoval!: () => void;
  let finishRefresh!: (result: Awaited<ReturnType<typeof listSavedProjects>>) => void;
  vi.mocked(listSavedProjects)
    .mockResolvedValueOnce({ items: [project], hasNextPage: false })
    .mockReturnValueOnce(new Promise((resolve) => { finishRefresh = resolve; }));
  vi.mocked(setProjectSaved).mockReturnValueOnce(new Promise((resolve) => { finishRemoval = resolve; }));
  render(<MemoryRouter><SavedProjectsPage /></MemoryRouter>);

  const remove = await screen.findByRole("button", { name: "Remove Green gardens from saved projects" });
  const heading = screen.getByRole("heading", { name: "Saved projects" });
  remove.focus();
  fireEvent.click(remove);
  expect(heading).toHaveFocus();
  expect(remove).toBeDisabled();
  await act(async () => finishRemoval());
  expect(screen.getByRole("status")).toHaveTextContent("Loading saved projects");
  expect(heading).toHaveFocus();
  await act(async () => finishRefresh({ items: [], hasNextPage: false }));
  expect(screen.getByRole("heading", { name: "No saved projects yet" })).toBeInTheDocument();
  expect(heading).toHaveFocus();
  expect(setProjectSaved).toHaveBeenCalledExactlyOnceWith(project._id, false);
});

it("keeps focus on the page heading across next and previous saved-project pages", async () => {
  const later = { ...project, _id: "2", name: "Later project" };
  let finishNext!: (result: Awaited<ReturnType<typeof listSavedProjects>>) => void;
  let finishPrevious!: (result: Awaited<ReturnType<typeof listSavedProjects>>) => void;
  vi.mocked(listSavedProjects)
    .mockResolvedValueOnce({ items: [project], hasNextPage: true })
    .mockReturnValueOnce(new Promise((resolve) => { finishNext = resolve; }))
    .mockReturnValueOnce(new Promise((resolve) => { finishPrevious = resolve; }));
  render(<MemoryRouter><SavedProjectsPage /></MemoryRouter>);
  const heading = screen.getByRole("heading", { name: "Saved projects" });
  const next = await screen.findByRole("button", { name: "Next" });
  next.focus();
  fireEvent.click(next);
  expect(heading).toHaveFocus();
  expect(screen.getByRole("status")).toHaveTextContent("Loading saved projects");
  await act(async () => finishNext({ items: [later], hasNextPage: false }));
  expect(screen.getByRole("heading", { name: later.name })).toBeInTheDocument();
  expect(heading).toHaveFocus();

  const previous = screen.getByRole("button", { name: "Previous" });
  previous.focus();
  fireEvent.click(previous);
  expect(heading).toHaveFocus();
  await act(async () => finishPrevious({ items: [project], hasNextPage: true }));
  expect(screen.getByRole("heading", { name: project.name })).toBeInTheDocument();
  expect(heading).toHaveFocus();
  expect(vi.mocked(listSavedProjects).mock.calls).toEqual([[1], [2], [1]]);
});
