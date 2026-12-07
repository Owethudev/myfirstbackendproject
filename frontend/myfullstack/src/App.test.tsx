import { describe, it, expect, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { MemoryRouter } from "react-router-dom";
import { AuthView } from "./components/AuthView";
import { EventFeed } from "./components/EventFeed";
import { Feed } from "./components/Feed";

vi.mock("./components/OrbitalScene.tsx", () => ({
  OrbitalScene: () => <div data-testid="orbital-scene" />,
}));

describe("AuthView", () => {
  it("renders the authentication screen", async () => {
    const { container } = render(
      <MemoryRouter>
        <AuthView
          mode="login"
          form={{ username: "", email: "", password: "" }}
          message=""
          loading={false}
          isPaused={false}
          onModeChange={() => {}}
          onFormChange={() => {}}
          onSubmit={() => {}}
          onPauseChange={() => {}}
          onContinueAsGuest={() => {}}
        />
      </MemoryRouter>,
    );

    expect(await screen.findByTestId("orbital-scene")).toBeInTheDocument();
    expect(screen.getByText(/sign in/i)).toBeInTheDocument();
    expect(screen.getByText(/welcome back/i)).toBeInTheDocument();
    expect(screen.queryByText(/SNPL PORT — CREATIVE COMMUNITY/i)).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /browse as a guest/i })).toBeInTheDocument();
    expect(container.querySelector(".auth-panel-icon img")).toBeInTheDocument();
    expect(screen.queryByText(/FORM\s*\/\s*001/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Explore the community|A PLACE TO BEGIN|Good things happen together/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/36° 09' 12\.0" N|115° 08' 32\.4" W/)).not.toBeInTheDocument();
    expect(screen.queryByText(/a home for the next generation/i)).toBeNull();
    expect(screen.queryByText(/01 \/ create/i)).toBeNull();
  });

  it("switches to signup fields when signup mode is selected", async () => {
    const AuthModeHarness = () => {
      const [mode, setMode] = useState<"login" | "signup">("login");

      return (
        <AuthView
          mode={mode}
          form={{ username: "", email: "", password: "" }}
          message=""
          loading={false}
          isPaused={false}
          onModeChange={setMode}
          onFormChange={() => {}}
          onSubmit={() => {}}
          onPauseChange={() => {}}
          onContinueAsGuest={() => {}}
        />
      );
    };

    render(
      <MemoryRouter>
        <AuthModeHarness />
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByRole("button", { name: "Sign up" }));

    expect(await screen.findByLabelText(/username/i)).toBeInTheDocument();
    expect(await screen.findByText(/come on in/i)).toBeInTheDocument();
    expect(await screen.findByTestId("orbital-scene")).toBeInTheDocument();
  });

  it("lets visitors continue without creating an account", () => {
    const onContinueAsGuest = vi.fn();

    render(
      <MemoryRouter>
        <AuthView
          mode="login"
          form={{ username: "", email: "", password: "" }}
          message=""
          loading={false}
          isPaused={false}
          onModeChange={() => {}}
          onFormChange={() => {}}
          onSubmit={() => {}}
          onPauseChange={() => {}}
          onContinueAsGuest={onContinueAsGuest}
        />
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByRole("button", { name: /browse as a guest/i }));

    expect(onContinueAsGuest).toHaveBeenCalledOnce();
  });
});

describe("guest feed access", () => {
  it("shows project posts without signed-in post actions", () => {
    render(
      <Feed
        posts={[
          {
            _id: "project-1",
            name: "Guest-visible project",
            description: "A public project",
            portfolio: "https://example.com",
            author: "creator",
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

    expect(screen.getAllByText("Guest-visible project").length).toBeGreaterThan(0);
    expect(screen.queryByRole("button", { name: /delete post/i })).toBeNull();
  });

  it("shows community events without signed-in event actions", () => {
    const { container } = render(
      <EventFeed
        events={[
          {
            _id: "event-1",
            name: "Guest-visible event",
            location: "Online",
            theme: "Community",
            time: "Soon",
            author: "host",
          },
        ]}
        user={null}
        viewMode="current"
        requestState={{ status: "ready" }}
        onRetry={() => {}}
        onViewModeChange={() => {}}
        onDeleteEvent={() => {}}
      />,
    );

    expect(screen.getAllByText("Guest-visible event").length).toBeGreaterThan(0);
    expect(screen.queryByRole("button", { name: /delete event/i })).toBeNull();
    expect(container.querySelector(".event-card-cover")).not.toHaveAttribute("style");
  });

  it("lets users expand project details in grid view", () => {
    const { container } = render(
      <Feed
        posts={[
          {
            _id: "project-1",
            name: "Grid project",
            description: "Project details are hidden in the grid",
            portfolio: "https://example.com",
            author: "creator",
          },
        ]}
        user={null}
        viewMode="grid"
        requestState={{ status: "ready" }}
        onRetry={() => {}}
        onViewModeChange={() => {}}
        onDeletePost={() => {}}
      />,
      { wrapper: MemoryRouter },
    );

    expect(screen.getByText("CREATOR")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Grid project" })).toHaveAttribute("href", "/projects/project-1");
    expect(container.querySelector(".project-card-cover")).not.toHaveAttribute("style");
    expect(container.querySelector(".project-card-details")).not.toHaveAttribute("open");

    fireEvent.click(screen.getByText("More details"));

    expect(container.querySelector(".project-card-details")).toHaveAttribute("open");
    expect(screen.getByText("Project details are hidden in the grid")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /view project \/ portfolio/i })).toHaveAttribute(
      "href",
      "https://example.com/",
    );
  });
});
