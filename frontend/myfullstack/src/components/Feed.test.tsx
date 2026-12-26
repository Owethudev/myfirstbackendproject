import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { apiClient } from "../services/apiClient.ts";
import * as bookmarkService from "../services/bookmarkService.ts";
import { EventFeed } from "./EventFeed";
import { Feed } from "./Feed";

describe("Feed request states", () => {
  it("shows loading, empty, and retryable failure as distinct states", () => {
    const onRetry = vi.fn();
    const props = {
      posts: [],
      user: null,
      viewMode: "current" as const,
      onRetry,
      onViewModeChange: () => {},
      onDeletePost: () => {},
    };

    const { rerender } = render(
      <Feed {...props} requestState={{ status: "loading" }} />,
    );
    expect(screen.getByRole("status")).toHaveTextContent("Loading posts");

    rerender(<Feed {...props} requestState={{ status: "ready" }} />);
    expect(screen.getByText(/No posts yet/i)).toBeInTheDocument();

    rerender(
      <Feed
        {...props}
        requestState={{ status: "error", message: "Posts could not load" }}
      />,
    );
    expect(screen.getByRole("alert")).toHaveTextContent("Posts could not load");
    expect(screen.queryByText(/No posts yet/i)).not.toBeInTheDocument();
    const heading = screen.getByRole("heading", { name: "SHOW US YOUR WORK" });
    expect(heading).not.toHaveFocus();
    fireEvent.click(screen.getByRole("button", { name: "Retry loading posts" }));
    expect(onRetry).toHaveBeenCalledOnce();
    expect(heading).toHaveFocus();
    rerender(<Feed {...props} requestState={{ status: "loading" }} />);
    expect(heading).toHaveFocus();
    rerender(<Feed {...props} requestState={{ status: "ready" }} />);
    expect(screen.getByText(/No posts yet/i)).toBeInTheDocument();
    expect(heading).toHaveFocus();
  });

  it("shows event failures separately from a successful empty result", () => {
    const onRetry = vi.fn();
    const props = {
      events: [],
      user: null,
      viewMode: "current" as const,
      onRetry,
      onViewModeChange: () => {},
      onDeleteEvent: () => {},
    };

    const { rerender } = render(
      <EventFeed {...props} requestState={{ status: "ready" }} />,
    );
    expect(screen.getByText(/No events yet/i)).toBeInTheDocument();

    rerender(
      <EventFeed
        {...props}
        requestState={{ status: "error", message: "Events could not load" }}
      />,
    );
    expect(screen.getByRole("alert")).toHaveTextContent("Events could not load");
    expect(screen.queryByText(/No events yet/i)).not.toBeInTheDocument();
    const heading = screen.getByRole("heading", { name: "FIND YOUR NEXT ROOM" });
    expect(heading).not.toHaveFocus();
    fireEvent.click(screen.getByRole("button", { name: "Retry loading events" }));
    expect(onRetry).toHaveBeenCalledOnce();
    expect(heading).toHaveFocus();
    rerender(<EventFeed {...props} requestState={{ status: "loading" }} />);
    expect(heading).toHaveFocus();
    rerender(<EventFeed {...props} requestState={{ status: "ready" }} />);
    expect(screen.getByText(/No events yet/i)).toBeInTheDocument();
    expect(heading).toHaveFocus();
  });
});

const event = {
  _id: "test-event",
  name: "Community Show and Tell",
  author: "Community Host",
  location: "Riverside Hall",
  theme: "Creative projects",
  time: "14:00",
  canManage: true,
};
const eventViewer = { id: "viewer-id", username: "viewer", email: "viewer@example.test" };

describe("event card actions", () => {
  it.each(["current", "grid"] as const)("renders a footer only for events with an available action in %s view", (viewMode) => {
    const onDeleteEvent = vi.fn();
    const props = {
      events: [event, { ...event, _id: "other-event", name: "Another event", canManage: false }],
      viewMode,
      requestState: { status: "ready" as const },
      onRetry: vi.fn(),
      onViewModeChange: vi.fn(),
      onDeleteEvent,
    };

    const { rerender } = render(<EventFeed {...props} user={null} />);
    const [first, second] = screen.getAllByRole("article");
    expect(within(first).getByText("Location • Riverside Hall")).toBeInTheDocument();
    expect(first.querySelector(".content-card-footer")).not.toBeInTheDocument();
    expect(second.querySelector(".content-card-footer")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Delete event" })).not.toBeInTheDocument();

    rerender(<EventFeed {...props} user={eventViewer} />);
    expect(first.querySelector(".content-card-footer")).toContainElement(
      within(first).getByRole("button", { name: "Delete event" }),
    );
    expect(second.querySelector(".content-card-footer")).not.toBeInTheDocument();
    fireEvent.click(within(first).getByRole("button", { name: "Delete event" }));
    expect(onDeleteEvent).toHaveBeenCalledExactlyOnceWith(event._id);
  });
});

describe("Feed portfolio links", () => {
  it("does not render a link for an unsafe portfolio URL", () => {
    render(
      <Feed
        posts={[
          {
            _id: "unsafe-post",
            name: "Unsafe project",
            description: "Project description",
            portfolio: "javascript:alert(1)",
          },
        ]}
        user={null}
        viewMode="current"
        requestState={{ status: "ready" }}
        onRetry={() => {}}
        onViewModeChange={() => {}}
        onDeletePost={() => {}}
      />,
      { wrapper: MemoryRouter },
    );

    expect(
      screen.queryByRole("link", { name: /view project \/ portfolio/i }),
    ).not.toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent(
      "Portfolio link unavailable",
    );
  });
});

const project = {
  _id: "demo-project",
  name: "Campus Event Atlas",
  author: "original_name",
  canManage: true,
  description: "Discover campus workshops and meetups.",
  portfolio: "https://example.com",
  commentCount: 1,
};

describe("project feed card", () => {
  afterEach(() => vi.restoreAllMocks());

  it.each(["current", "grid"] as const)("keeps focus in the feed while saved-project controls recover in %s view", async (viewMode) => {
    let resolveRetry!: (ids: string[]) => void;
    const statuses = vi.spyOn(bookmarkService, "getBookmarkStatuses")
      .mockRejectedValueOnce(new Error("Unavailable"))
      .mockRejectedValueOnce(new Error("Still unavailable"))
      .mockImplementationOnce(() => new Promise<string[]>((resolve) => { resolveRetry = resolve; }));
    const save = vi.spyOn(bookmarkService, "setProjectSaved").mockResolvedValue(undefined);
    render(
      <Feed
        posts={[project]}
        user={{ id: "owner-id", username: "creator", email: "creator@example.test" }}
        viewMode={viewMode}
        requestState={{ status: "ready" }}
        onRetry={vi.fn()}
        onViewModeChange={vi.fn()}
        onDeletePost={vi.fn()}
      />,
      { wrapper: MemoryRouter },
    );
    const heading = screen.getByRole("heading", { name: "SHOW US YOUR WORK" });
    const saveButton = screen.getByRole("button", { name: `Save project: ${project.name}` });
    let retry = await screen.findByRole("button", { name: "Retry saved projects" });
    expect(saveButton).toBeDisabled();
    retry.focus();
    fireEvent.click(retry);
    expect(heading).toHaveFocus();
    retry = await screen.findByRole("button", { name: "Retry saved projects" });
    expect(heading).toHaveFocus();
    retry.focus();
    fireEvent.click(retry);
    expect(heading).toHaveFocus();
    expect(saveButton).toBeDisabled();
    resolveRetry([project._id]);
    await waitFor(() => expect(saveButton).toBeEnabled());
    expect(saveButton).toHaveAttribute("aria-pressed", "true");
    expect(heading).toHaveFocus();
    expect(statuses).toHaveBeenCalledTimes(3);
    expect(save).not.toHaveBeenCalled();
    expect(screen.queryByRole("button", { name: "Retry saved projects" })).not.toBeInTheDocument();
    fireEvent.click(saveButton);
    await waitFor(() => expect(saveButton).toHaveAttribute("aria-pressed", "false"));
    expect(save).toHaveBeenCalledExactlyOnceWith(project._id, false);
  });

  it.each(["current", "grid"] as const)("keeps project actions working in %s view", async (viewMode) => {
    vi.spyOn(bookmarkService, "getBookmarkStatuses").mockResolvedValue([]);
    const save = vi.spyOn(bookmarkService, "setProjectSaved").mockResolvedValue(undefined);
    const commentPage = {
      success: true,
      items: [{ _id: "comment-1", post: project._id, author: { id: "reviewer", username: "Reviewer" }, content: "Great idea.", createdAt: "2026-12-01", updatedAt: "2026-12-01" }],
      currentPage: 1,
      totalItems: 1,
      hasNextPage: false,
    };
    const comments = vi.spyOn(apiClient, "get").mockResolvedValue(commentPage);
    const onDeletePost = vi.fn();

    render(
      <Feed
        posts={[project, { ...project, _id: "other-project", name: "Other project", author: "creator", canManage: false }]}
        user={{ id: "owner-id", username: "creator", email: "creator@example.test" }}
        viewMode={viewMode}
        requestState={{ status: "ready" }}
        onRetry={vi.fn()}
        onViewModeChange={vi.fn()}
        onDeletePost={onDeletePost}
      />,
      { wrapper: MemoryRouter },
    );

    const [owned, other] = screen.getAllByRole("article").map((card) => within(card));
    expect(owned.getAllByText(project.name)).toHaveLength(1);
    expect(owned.getByRole("link", { name: project.name })).toHaveAttribute("href", "/projects/demo-project");

    const actions = within(owned.getByRole("region", { name: "Project actions and comments" }));
    const saveButton = actions.getByRole("button", { name: `Save project: ${project.name}` });
    await waitFor(() => expect(saveButton).toBeEnabled());
    fireEvent.click(saveButton);
    await waitFor(() => expect(saveButton).toHaveAttribute("aria-pressed", "true"));
    expect(save).toHaveBeenCalledWith(project._id, true);

    fireEvent.click(actions.getByRole("button", { name: "Comments (1)" }));
    await waitFor(() => expect(actions.getByText("Great idea.")).toBeVisible());
    expect(comments).toHaveBeenCalledWith(expect.stringContaining(`/posts/${project._id}/comments`));

    fireEvent.click(actions.getByRole("button", { name: "Delete post" }));
    expect(onDeletePost).toHaveBeenCalledWith(project._id);
    expect(other.queryByRole("button", { name: "Delete post" })).not.toBeInTheDocument();
  });
});
