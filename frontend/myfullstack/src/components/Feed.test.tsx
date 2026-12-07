import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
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
    fireEvent.click(screen.getByRole("button", { name: "Retry loading posts" }));
    expect(onRetry).toHaveBeenCalledOnce();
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
