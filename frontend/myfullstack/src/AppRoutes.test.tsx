import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { MotionConfig } from "framer-motion";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AppRoutes } from "./App.tsx";
import { markAppTourCompleted } from "./services/appTour.ts";
import { handleSessionExpired, persistAuthState } from "./services/sessionManager.ts";

vi.mock("./components/OrbitalScene.tsx", () => ({
  OrbitalScene: () => <div data-testid="orbital-scene" />,
}));

vi.mock("./components/GroupDiscoveryPage.tsx", () => ({
  GroupDiscoveryPage: () => <main>Group discovery page</main>,
}));

vi.mock("./components/GroupCreationPage.tsx", async () => {
  const { useState } = await import("react");
  return { GroupCreationPage: () => {
    const [draft, setDraft] = useState("");
    return <main>Create group page<input aria-label="Fixture draft" value={draft} onChange={(event) => setDraft(event.target.value)} /></main>;
  } };
});

vi.mock("./components/AdminDashboard.tsx", () => ({
  AdminDashboard: () => <main>Admin dashboard page</main>,
}));

vi.mock("./components/NotificationCenter.tsx", async () => {
  const { useNavigate } = await import("react-router-dom");
  return {
    NotificationCenter: () => {
      const navigate = useNavigate();
      return <button type="button" aria-label="Notifications" onClick={() => navigate("/notifications")} />;
    },
  };
});

vi.mock("./components/NotificationsPage.tsx", () => ({
  NotificationsPage: () => <main>Notifications page</main>,
}));

const signInLocallyAs = (role: "user" | "admin") => {
  window.localStorage.setItem("snpl_user", JSON.stringify({
    id: "507f1f77bcf86cd799439012",
    username: "nav_tester",
    email: "nav@example.test",
    role,
  }));
  window.localStorage.setItem("snpl_cookie_session", "1");
};

function CurrentRoute() {
  return <span data-testid="current-route" hidden>{useLocation().pathname}</span>;
}

// Exercise real route/presence lifecycles without relying on jsdom's frame rate.
const renderAppAt = (path = "/groups", skipAnimations = true) => render(
  <MotionConfig skipAnimations={skipAnimations}>
    <MemoryRouter initialEntries={[path]}>
      <AppRoutes />
      <CurrentRoute />
    </MemoryRouter>
  </MotionConfig>,
);

describe("persistent community navigation", () => {
  beforeEach(() => {
    window.localStorage.clear();
    window.sessionStorage.clear();
  });
  afterEach(() => vi.unstubAllGlobals());

  it("keeps icon navigation visible and does not put group creation in the navbar", async () => {
    signInLocallyAs("user");
    renderAppAt();

    const nav = screen.getByRole("navigation", { name: "Primary navigation" });
    expect(nav).toBeInTheDocument();
    expect(nav).toHaveClass("community-nav--single-row");
    for (const name of ["Feed", "Events", "Groups"]) {
      const navButton = screen.getByRole("button", { name });
      expect(navButton.querySelector("svg")).toBeInTheDocument();
    }
    expect(screen.getByRole("button", { name: "Groups" })).toHaveAttribute("aria-current", "page");
    expect(screen.queryByRole("button", { name: "Create group" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Events" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Events" })).toHaveAttribute("aria-current", "page"));
    expect(screen.getByRole("navigation", { name: "Primary navigation" })).toBeInTheDocument();
  });

  it("marks Groups as active on the create group route", async () => {
    signInLocallyAs("user");
    renderAppAt("/groups/new");

    expect(await screen.findByText("Create group page")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Groups" })).toHaveAttribute("aria-current", "page");
    expect(screen.queryByRole("button", { name: "Create group" })).not.toBeInTheDocument();
  });

  it("resets group creation drafts on a member change but preserves same-member refreshes", async () => {
    signInLocallyAs("user");
    renderAppAt("/groups/new");
    const draft = await screen.findByRole("textbox", { name: "Fixture draft" });
    fireEvent.change(draft, { target: { value: "Private first member draft" } });
    act(() => persistAuthState({ id: "507f1f77bcf86cd799439012", username: "refreshed", email: "nav@example.test", role: "user" }));
    expect(screen.getByRole("textbox", { name: "Fixture draft" })).toHaveValue("Private first member draft");
    act(() => persistAuthState({ id: "507f1f77bcf86cd799439013", username: "new_member", email: "new@example.test", role: "user" }));
    expect(screen.getByRole("textbox", { name: "Fixture draft" })).toHaveValue("");
  });

  it("opens notifications as a dedicated page from the navigation", async () => {
    signInLocallyAs("user");
    renderAppAt();

    fireEvent.click(screen.getByRole("button", { name: "Notifications" }));

    expect(await screen.findByText("Notifications page")).toBeInTheDocument();
  });

  it("stays visible in the admin dashboard and preserves the admin navigation item", async () => {
    signInLocallyAs("admin");
    renderAppAt();
    fireEvent.click(screen.getByRole("button", { name: "Dash" }));

    expect(await screen.findByText("Admin dashboard page")).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole("navigation", { name: "Primary navigation" })).toBeInTheDocument());
    expect(screen.getByRole("button", { name: "Dash" })).toHaveAttribute("aria-current", "page");
    expect(screen.queryByRole("button", { name: "Create group" })).not.toBeInTheDocument();
  });

  it("completes production-style guest and route transitions with animations enabled", async () => {
    markAppTourCompleted(null);
    vi.stubGlobal("fetch", vi.fn(async () =>
      Response.json({ currentPage: 1, hasNextPage: false, items: [] }),
    ));
    renderAppAt("/", false);
    fireEvent.click(screen.getByRole("button", { name: /browse as a guest/i }));
    await waitFor(() => expect(screen.getByText("No posts yet")).toBeVisible(), { timeout: 4000 });
    fireEvent.click(screen.getByRole("button", { name: "Events" }));
    await waitFor(() => expect(screen.getByText("No events yet")).toBeVisible(), { timeout: 4000 });
    expect(screen.queryByText("No posts yet")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Events" })).toHaveAttribute("aria-current", "page");
  }, 10_000);

  it("links to public Support and FAQs from the footer before sign-in", async () => {
    renderAppAt("/");
    expect(screen.getByRole("contentinfo")).toHaveTextContent("© 2026 SNPL PORT");
    const footer = screen.getByRole("navigation", { name: "Footer navigation" });
    fireEvent.click(within(footer).getByRole("link", { name: "Support" }));

    const heading = await screen.findByRole("heading", { name: "Support" });
    expect(heading).toHaveFocus();
    const support = screen.getByRole("list", { name: "Support options" });
    const email = "jezvestptyltd@gmail.com";
    expect(within(support).getByRole("link", { name: /^Contact/ })).toHaveAttribute("href", `mailto:${email}`);
    for (const [label, subject] of [
      [/^Request a feature/, "SNPL PORT feature request"],
      [/^Report a bug/, "SNPL PORT bug report"],
      [/^Leave a review/, "SNPL PORT review"],
    ] as const) {
      const href = within(support).getByRole("link", { name: label }).getAttribute("href");
      const link = new URL(href ?? "");
      expect(link.pathname).toBe(email);
      expect(link.searchParams.get("subject")).toBe(subject);
      expect(link.searchParams.get("body")).toBeTruthy();
    }

    fireEvent.click(within(footer).getByRole("link", { name: "FAQs" }));
    expect(await screen.findByRole("heading", { name: "FAQs" })).toHaveFocus();
    expect(screen.getByText("Can I browse without an account?")).toBeInTheDocument();
  });

  it("keeps the guest session while visiting Support from the feed", async () => {
    vi.stubGlobal("fetch", vi.fn(async () =>
      new Response(JSON.stringify({ currentPage: 1, hasNextPage: false, items: [] })),
    ));
    renderAppAt("/");
    fireEvent.click(screen.getByRole("button", { name: /browse as a guest/i }));
    expect(await screen.findByRole("navigation", { name: "Primary navigation" })).toBeInTheDocument();

    fireEvent.click(within(screen.getByRole("navigation", { name: "Footer navigation" })).getByRole("link", { name: "Support" }));
    await screen.findByRole("heading", { name: "Support" });
    expect(screen.queryByRole("navigation", { name: "Primary navigation" })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("link", { name: "Back to SNPL PORT" }));
    expect(await screen.findByRole("heading", { name: "SHOW US YOUR WORK" })).toBeInTheDocument();
    expect(screen.getByRole("navigation", { name: "Primary navigation" })).toBeInTheDocument();
  });

  it("opens the public blog and a guide from the Support page", async () => {
    renderAppAt("/support");
    await screen.findByRole("heading", { name: "Support" });
    const link = within(screen.getByRole("list", { name: "Support options" }))
      .getByRole("link", { name: /^Blog/ });
    fireEvent.click(link);
    expect(await screen.findByRole("heading", { name: "Blog" })).toHaveFocus();
    expect(screen.getByRole("heading", { name: "Make the most of SNPL PORT" })).toBeInTheDocument();
  });

  it("keeps public navigation available without showing protected destinations", () => {
    renderAppAt();
    expect(screen.getByRole("navigation", { name: "Primary navigation" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Groups" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Create group" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Dash" })).not.toBeInTheDocument();
  });

  it.each([
    ["/groups", "Feed", "/", "SHOW US YOUR WORK"],
    ["/groups", "Events", "/events", "FIND YOUR NEXT ROOM"],
    ["/projects/507f1f77bcf86cd799439012", "Feed", "/", "SHOW US YOUR WORK"],
    ["/projects/507f1f77bcf86cd799439012", "Events", "/events", "FIND YOUR NEXT ROOM"],
  ])("takes a guest from %s to %s without asking them to enter again", async (start, tab, target, heading) => {
    markAppTourCompleted(null);
    vi.stubGlobal("fetch", vi.fn(async (url: string) =>
      url.includes("/posts/public/")
        ? Response.json({ post: { _id: "507f1f77bcf86cd799439012", name: "Public project", description: "A shared project" } })
        : Response.json({ currentPage: 1, hasNextPage: false, items: [] }),
    ));
    renderAppAt(start);
    if (start.startsWith("/projects/")) await screen.findByRole("heading", { name: "Public project" });
    const nav = screen.getByRole("navigation", { name: "Primary navigation" });
    fireEvent.click(within(nav).getByRole("button", { name: tab }));

    expect(await screen.findByRole("heading", { name: heading })).toBeInTheDocument();
    expect(screen.getByTestId("current-route").textContent).toBe(target);
    expect(within(nav).getByRole("button", { name: tab })).toHaveAttribute("aria-current", "page");
    expect(screen.queryByRole("button", { name: /browse as a guest/i })).not.toBeInTheDocument();
  });

  it("hides the community navigation on the sign-in screen until the user enters the app", () => {
    renderAppAt("/");

    expect(screen.getAllByRole("button", { name: "Login" })).toHaveLength(2);
    expect(screen.queryByRole("navigation", { name: "Primary navigation" })).not.toBeInTheDocument();
  });

  it("returns an expired session to login without showing an expiry message", async () => {
    signInLocallyAs("user");
    renderAppAt("/admin");

    act(() => handleSessionExpired());

    expect(await screen.findAllByRole("button", { name: "Login" })).toHaveLength(2);
    expect(screen.queryByText(/session has expired/i)).not.toBeInTheDocument();
  });

  it.each([
    ["/support", "Support"],
    ["/faq", "FAQs"],
    ["/support/blog", "Blog"],
  ])("keeps %s open when a session expires", async (path, title) => {
    signInLocallyAs("user");
    renderAppAt(path);
    await screen.findByRole("heading", { name: title });
    if (path === "/faq") fireEvent.click(screen.getByText("Can I browse without an account?"));

    act(() => handleSessionExpired());

    expect(screen.getByTestId("current-route")).toHaveTextContent(path);
    expect(screen.getByRole("heading", { name: title })).toBeInTheDocument();
    expect(window.localStorage.getItem("snpl_user")).toBeNull();
    expect(window.localStorage.getItem("snpl_cookie_session")).toBeNull();
    if (path === "/faq") expect(screen.getByText("Can I browse without an account?").closest("details")).toHaveAttribute("open");
  });

  it("lets a guest reach Tech Jobs from the public FAQ", async () => {
    renderAppAt("/faq");

    const question = await screen.findByText("How do I apply for a job?");
    fireEvent.click(question);
    expect(question.closest("details")).toHaveAttribute("open");
    expect(screen.getByText(/does not collect applications/)).toBeInTheDocument();
    const link = screen.getByRole("link", { name: "Tech Jobs" });
    expect(link).toHaveAttribute("href", "/tech-jobs");
    fireEvent.click(link);

    expect(await screen.findByRole("heading", { name: "Tech Jobs" })).toBeInTheDocument();
    expect(screen.getByTestId("current-route")).toHaveTextContent("/tech-jobs");
  });

  it("loads neither feed on sign-in, then loads only the selected feed", async () => {
    const requested: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
      requested.push(String(input));
      return new Response(JSON.stringify({ currentPage: 1, hasNextPage: false, items: [] }));
    }));
    renderAppAt("/");
    const callsTo = (endpoint: string) => requested.filter((url) => url.includes(endpoint)).length;
    expect(callsTo("/posts/getPosts")).toBe(0);
    expect(callsTo("/events/getEvents")).toBe(0);

    fireEvent.click(screen.getByRole("button", { name: /browse as a guest/i }));
    await waitFor(() => expect(callsTo("/posts/getPosts")).toBe(1));
    expect(callsTo("/events/getEvents")).toBe(0);

    fireEvent.click(screen.getByRole("button", { name: "Events" }));
    await waitFor(() => expect(callsTo("/events/getEvents")).toBe(1));
    expect(callsTo("/posts/getPosts")).toBe(1);
  });

  it.each([
    ["projects", "/posts/getPosts"],
    ["events", "/events/getEvents"],
  ])("retries the failed next page of %s without reloading the first page", async (feed, endpoint) => {
    const pages: number[] = [];
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input), "https://community.example");
      if (!url.pathname.endsWith(endpoint)) {
        return new Response(JSON.stringify({ currentPage: 1, hasNextPage: false, items: [] }));
      }
      const page = Number(url.searchParams.get("page"));
      pages.push(page);
      if (page === 2 && pages.length === 2) {
        return new Response(JSON.stringify({ message: "Next page unavailable" }), { status: 503 });
      }
      return new Response(JSON.stringify({
        currentPage: page,
        hasNextPage: page === 1,
        items: [{
          _id: `card-${page}`, name: `Card on page ${page}`, description: "A public project",
          portfolio: "https://example.com", author: "creator", location: "Online",
          theme: "Community", time: "Soon",
        }],
      }));
    }));
    renderAppAt("/");
    fireEvent.click(screen.getByRole("button", { name: /browse as a guest/i }));
    if (feed === "events") fireEvent.click(screen.getByRole("button", { name: "Events" }));

    fireEvent.click(await screen.findByRole("button", { name: "Load more" }));
    expect(await screen.findByText("Next page unavailable")).toHaveAttribute("role", "alert");
    expect(screen.getAllByText("Card on page 1").length).toBeGreaterThan(0);
    expect(screen.queryByText(/^(Projects|Events) unavailable$/)).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Retry loading more" }));
    await waitFor(() => expect(screen.getAllByText("Card on page 2").length).toBeGreaterThan(0));
    expect(screen.getAllByText("Card on page 1").length).toBeGreaterThan(0);
    expect(screen.queryByText("Next page unavailable")).not.toBeInTheDocument();
    expect(pages).toEqual([1, 2, 2]);
  });

  it.each([
    ["projects", "/posts/getPosts", "Projects unavailable", "Retry loading posts", "SHOW US YOUR WORK"],
    ["events", "/events/getEvents", "Events unavailable", "Retry loading events", "FIND YOUR NEXT ROOM"],
  ])("recovers the %s route from a malformed card without a page crash", async (feed, endpoint, title, retry, heading) => {
    let attempts = 0;
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input), "https://community.example");
      const items = url.pathname.endsWith(endpoint) ? (++attempts === 1 ? [null] : [{
        _id: "recovered-card", name: "Recovered community card", description: "Portfolio",
        portfolio: "https://example.test", location: "Online", theme: "Tech", time: "Soon",
      }]) : [];
      return new Response(JSON.stringify({ currentPage: 1, hasNextPage: false, items }));
    }));
    renderAppAt("/");
    fireEvent.click(screen.getByRole("button", { name: /browse as a guest/i }));
    if (feed === "events") fireEvent.click(screen.getByRole("button", { name: "Events" }));

    expect(await screen.findByText(title)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: retry }));
    expect(await screen.findByText("Recovered community card")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: heading })).toHaveFocus();
    expect(screen.queryByText(title)).not.toBeInTheDocument();
    expect(attempts).toBe(2);
  });

  it("shows a real not-found view and lets guests return to the feed", async () => {
    vi.stubGlobal("fetch", vi.fn(async () =>
      new Response(JSON.stringify({ currentPage: 1, hasNextPage: false, items: [] })),
    ));
    renderAppAt("/missing-route");
    expect(screen.getByRole("heading", { name: "Page not found" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /browse as a guest/i })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("link", { name: "Back to the feed" }));
    expect(await screen.findByRole("heading", { name: "SHOW US YOUR WORK" })).toBeInTheDocument();
  });

  it("opens the community feed in grid view by default", async () => {
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
      const isPostRequest = String(input).includes("/posts/getPosts");
      const payload = isPostRequest
        ? {
            currentPage: 1,
            hasNextPage: false,
            items: [{ _id: "grid-default", name: "Grid by default", description: "A public project", portfolio: "https://example.com", author: "creator" }],
          }
        : { currentPage: 1, hasNextPage: false, items: [] };
      return new Response(JSON.stringify(payload), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }));

    const { container } = renderAppAt("/");
    fireEvent.click(screen.getByRole("button", { name: /browse as a guest/i }));

    const post = await screen.findByRole("article");
    expect(post.parentElement).toHaveClass("grid");
    expect(container.querySelector(".project-card-cover")).not.toHaveAttribute("style");
  });

  it("keeps a guest's feed layout after returning to the app", async () => {
    vi.stubGlobal("fetch", vi.fn(async () =>
      new Response(JSON.stringify({ currentPage: 1, hasNextPage: false, items: [] })),
    ));
    const firstVisit = renderAppAt("/");
    fireEvent.click(screen.getByRole("button", { name: /browse as a guest/i }));
    fireEvent.click(await screen.findByRole("button", { name: "List" }));
    expect(screen.getByRole("button", { name: "List" })).toHaveAttribute("aria-pressed", "true");
    firstVisit.unmount();

    renderAppAt("/");
    fireEvent.click(screen.getByRole("button", { name: /browse as a guest/i }));
    expect(await screen.findByRole("button", { name: "List" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "Grid" })).toHaveAttribute("aria-pressed", "false");
  });

  it("searches the full project feed through the API, not the loaded page", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input), "https://community.example");
      const isProjectSearch = url.pathname.endsWith("/posts/getPosts") && url.searchParams.get("search") === "project on page three";
      const items = isProjectSearch
        ? [{ _id: "page-three", name: "Match from page three", description: "A public project", portfolio: "https://example.com" }]
        : [];
      return new Response(JSON.stringify({ currentPage: 1, hasNextPage: false, items }));
    });
    vi.stubGlobal("fetch", fetchMock);
    renderAppAt("/");
    fireEvent.click(screen.getByRole("button", { name: /browse as a guest/i }));
    expect(await screen.findByText(/no posts yet/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Toggle search" }));
    fireEvent.change(screen.getByRole("textbox", { name: "Search query" }), { target: { value: "project on page three" } });
    expect(await screen.findByText("Match from page three")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Toggle search" }));
    expect(await screen.findByText(/no posts yet/i)).toBeInTheDocument();
    expect(screen.queryByText("Match from page three")).not.toBeInTheDocument();
  });

  it("starts with an empty search after leaving guest mode and returning", async () => {
    const queries: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
      const query = new URL(String(input), "https://community.example").searchParams.get("search");
      if (query) queries.push(query);
      return new Response(JSON.stringify({ currentPage: 1, hasNextPage: false, items: query
        ? [{ _id: "guest-search-result", name: "Guest search result" }]
        : [] }));
    }));
    renderAppAt("/");
    fireEvent.click(screen.getByRole("button", { name: /browse as a guest/i }));
    await screen.findByText(/no posts yet/i);
    fireEvent.click(screen.getByRole("button", { name: "Toggle search" }));
    fireEvent.change(screen.getByRole("textbox", { name: "Search query" }), { target: { value: "old query" } });
    await screen.findByText("Guest search result");

    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
    fireEvent.click(await screen.findByRole("button", { name: /browse as a guest/i }));
    await screen.findByText(/no posts yet/i);
    fireEvent.click(screen.getByRole("button", { name: "Toggle search" }));
    expect(screen.getByRole("textbox", { name: "Search query" })).toHaveValue("");
    fireEvent.change(screen.getByRole("textbox", { name: "Search query" }), { target: { value: "fresh query" } });
    await screen.findByText("Guest search result");
    expect(queries).toEqual(["old query", "fresh query"]);
  });

  it("closes search with Escape, clears its query and returns focus to the toggle", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const search = new URL(String(input), "https://community.example").searchParams.get("search");
      return new Response(JSON.stringify({ currentPage: 1, hasNextPage: false, items: search
        ? [{ _id: "keyboard-match", name: "Keyboard match", description: "A project" }]
        : [] }));
    });
    vi.stubGlobal("fetch", fetchMock);
    renderAppAt("/");
    fireEvent.click(screen.getByRole("button", { name: /browse as a guest/i }));
    const toggle = screen.getByRole("button", { name: "Toggle search" });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(toggle);
    const input = screen.getByRole("textbox", { name: "Search query" });
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    expect(document.getElementById(toggle.getAttribute("aria-controls") ?? "")).toContainElement(input);

    input.focus();
    fireEvent.change(input, { target: { value: "keyboard" } });
    expect(await screen.findByText("Keyboard match")).toBeInTheDocument();
    fireEvent.keyDown(input, { key: "Escape", isComposing: true });
    expect(input).toHaveFocus();
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    fireEvent.keyDown(input, { key: "Escape" });

    expect(toggle).toHaveFocus();
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(input).not.toBeInTheDocument();
    expect(await screen.findByText(/no posts yet/i)).toBeInTheDocument();
    fireEvent.click(toggle);
    expect(screen.getByRole("textbox", { name: "Search query" })).toHaveValue("");
  });

  it("keeps the return-to-top button in the mint and teal design system", async () => {
    const scrollTo = vi.fn();
    vi.stubGlobal("scrollTo", scrollTo);
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("{}", { status: 202 })));
    renderAppAt("/");
    fireEvent.click(screen.getByRole("button", { name: /browse as a guest/i }));
    fireEvent.click(await screen.findByRole("button", { name: "Return to top" }));

    expect(scrollTo).toHaveBeenCalledWith({ top: 0, behavior: "smooth" });
  });

  it("opens the project composer from the floating plus on the feed page", async () => {
    signInLocallyAs("user");
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ currentPage: 1, hasNextPage: false, items: [] }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    })));
    renderAppAt("/");

    fireEvent.click(await screen.findByRole("button", { name: "Create project" }));

    expect(await screen.findByRole("heading", { name: "Share your project" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Publish project" })).toBeInTheDocument();
  });

  it("opens the event composer from the floating plus on the Events page", async () => {
    signInLocallyAs("user");
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ currentPage: 1, hasNextPage: false, items: [] }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    })));
    renderAppAt("/events");

    fireEvent.click(await screen.findByRole("button", { name: "Create event" }));

    expect(await screen.findByRole("heading", { name: "Create an event" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Publish event" })).toBeInTheDocument();
  });

  it("refreshes only the visible feed after a continuous pull without showing a refresh notice", async () => {
    const requestedUrls = new Set<string>();
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      requestedUrls.add(String(input));
      return new Response(JSON.stringify({ currentPage: 1, hasNextPage: false, items: [] }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
      });
    });
    vi.stubGlobal("fetch", fetchMock);
    renderAppAt("/");
    fireEvent.click(screen.getByRole("button", { name: /browse as a guest/i }));
    await screen.findByText(/No posts yet/i);

    const initialRequestCount = fetchMock.mock.calls.length;
    const main = document.querySelector("main.app-main");
    expect(main).not.toBeNull();
    fireEvent.touchStart(main!, { touches: [{ clientY: 100 }] });
    fireEvent.touchMove(main!, { touches: [{ clientY: 140 }] });
    fireEvent.touchMove(main!, { touches: [{ clientY: 170 }] });
    fireEvent.touchMove(main!, { touches: [{ clientY: 210 }] });
    fireEvent.touchEnd(main!);

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(initialRequestCount + 1));
    expect([...requestedUrls].some((url) => url.includes("/api/v1/posts/getPosts"))).toBe(true);
    expect([...requestedUrls].some((url) => url.includes("/api/v1/events/getEvents"))).toBe(false);
    expect(screen.queryByText(/refreshing the feed/i)).not.toBeInTheDocument();
  });

  it("does not refresh while pinching or panning a zoomed feed", async () => {
    const fetchMock = vi.fn<(input: RequestInfo | URL) => Promise<Response>>()
      .mockImplementation(async () => new Response(JSON.stringify({ currentPage: 1, hasNextPage: false, items: [] })));
    vi.stubGlobal("fetch", fetchMock);
    renderAppAt("/");
    fireEvent.click(screen.getByRole("button", { name: /browse as a guest/i }));
    await screen.findByText(/No posts yet/i);

    const main = document.querySelector("main.app-main")!;
    const countFeedRequests = () => fetchMock.mock.calls.filter(([url]) =>
      String(url).includes("/api/v1/posts/getPosts"),
    ).length;
    const initialCount = countFeedRequests();
    expect(initialCount).toBe(1);

    // A second finger lands after the original pull has already crossed the threshold.
    fireEvent.touchStart(main, { touches: [{ clientY: 100 }] });
    fireEvent.touchMove(main, { touches: [{ clientY: 205 }] });
    fireEvent.touchStart(main, { touches: [{ clientY: 205 }, { clientY: 145 }] });
    fireEvent.touchMove(main, { touches: [{ clientY: 320 }, { clientY: 90 }] });
    fireEvent.touchEnd(main, { touches: [{ clientY: 320 }] });
    fireEvent.touchMove(main, { touches: [{ clientY: 430 }] });
    fireEvent.touchEnd(main);
    expect(countFeedRequests()).toBe(initialCount);

    vi.stubGlobal("visualViewport", { scale: 1.5 });
    fireEvent.touchStart(main, { touches: [{ clientY: 100 }] });
    fireEvent.touchMove(main, { touches: [{ clientY: 225 }] });
    fireEvent.touchEnd(main);
    expect(countFeedRequests()).toBe(initialCount);
  });

  it("offers the intro tour to each new guest tab session", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("{}", { status: 200 })));
    const { unmount } = renderAppAt("/");
    fireEvent.click(screen.getByRole("button", { name: /browse as a guest/i }));

    expect(await screen.findByRole("dialog", { name: "Make your next move in tech" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Skip intro" }));

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(window.sessionStorage.getItem("snpl_tour_completed_guest")).toBe("1");
    expect(window.localStorage.getItem("snpl_tour_completed_guest")).toBeNull();

    unmount();
    window.sessionStorage.clear(); // Represents closing the tab and browsing again later.
    renderAppAt("/");
    fireEvent.click(screen.getByRole("button", { name: /browse as a guest/i }));
    expect(await screen.findByRole("dialog", { name: "Make your next move in tech" })).toBeInTheDocument();
  });

  it("opens the selected guest destination and persists the chosen project view", async () => {
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) =>
      Response.json(String(input).includes("/tech-jobs")
        ? { jobs: [], status: "ready", checkedAt: "2026-12-10T07:00:00Z" }
        : { items: [], currentPage: 1, hasNextPage: false }),
    ));
    renderAppAt("/");
    fireEvent.click(screen.getByRole("button", { name: /browse as a guest/i }));
    const tour = await screen.findByRole("dialog", { name: "Make your next move in tech" });
    const button = (name: string) => within(tour).getByRole("button", { name });
    fireEvent.click(button("Get started"));
    fireEvent.click(button("Continue"));
    fireEvent.click(within(tour).getByRole("checkbox", { name: /Tech Jobs/ }));
    fireEvent.click(button("Continue"));
    fireEvent.click(button("Continue"));
    fireEvent.click(within(tour).getByRole("radio", { name: "List" }));
    fireEvent.click(button("Continue"));
    fireEvent.click(button("Confirm plan"));
    fireEvent.click(button("Open Tech Jobs"));
    expect(await screen.findByRole("heading", { name: "Tech Jobs" })).toBeInTheDocument();
    expect(screen.getByTestId("current-route")).toHaveTextContent("/tech-jobs");
    expect(localStorage.getItem("snpl:feed-layout")).toBe("current");
    fireEvent.click(screen.getByRole("button", { name: "Feed" }));
    expect(await screen.findByRole("button", { name: "List" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("can replay the onboarding from FAQs after completion without forcing it again", async () => {
    sessionStorage.setItem("snpl_tour_completed_guest", "1");
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ items: [] })));
    renderAppAt("/faq");
    fireEvent.click(await screen.findByText("Can I take the welcome tour again?"));
    fireEvent.click(screen.getByRole("link", { name: "Replay the welcome tour" }));
    fireEvent.click(await screen.findByRole("button", { name: /browse as a guest/i }));
    expect(await screen.findByRole("dialog", { name: "Make your next move in tech" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Skip intro" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Toggle search" })).toHaveFocus();
    expect(screen.getByTestId("current-route")).toHaveTextContent("/");
  });

  it("shows the tour on a new account's first sign-in and not after signing in again", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("{}", { status: 200 })));
    signInLocallyAs("user");
    const { unmount } = renderAppAt("/");
    expect(await screen.findByRole("dialog", { name: "Make your next move in tech" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Skip intro" }));
    expect(window.localStorage.getItem("snpl_tour_completed_user_507f1f77bcf86cd799439012")).toBe("1");
    unmount();

    window.localStorage.removeItem("snpl_user");
    window.localStorage.removeItem("snpl_cookie_session");
    const { unmount: unmountLoggedOut } = renderAppAt("/");
    expect(screen.getAllByRole("button", { name: "Login" })).toHaveLength(2);
    unmountLoggedOut();
    signInLocallyAs("user");
    const { unmount: unmountReturningSession } = renderAppAt("/");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    unmountReturningSession();
  });
});
