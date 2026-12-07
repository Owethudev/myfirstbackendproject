import { fireEvent, render, screen, waitFor } from "@testing-library/react";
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
