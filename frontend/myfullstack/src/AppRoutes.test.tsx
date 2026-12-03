import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AppRoutes } from "./App.tsx";

vi.mock("./components/GroupDiscoveryPage.tsx", () => ({
  GroupDiscoveryPage: () => <main>Group discovery page</main>,
}));

vi.mock("./components/GroupCreationPage.tsx", () => ({
  GroupCreationPage: () => <main>Create group page</main>,
}));

vi.mock("./components/AdminDashboard.tsx", () => ({
  AdminDashboard: () => <main>Admin dashboard page</main>,
}));

vi.mock("./components/NotificationCenter.tsx", () => ({
  NotificationCenter: () => null,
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

const renderAppAt = (path = "/groups") => render(
  <MemoryRouter initialEntries={[path]}>
    <AppRoutes />
  </MemoryRouter>,
);

describe("persistent community navigation", () => {
  beforeEach(() => window.localStorage.clear());

  it("stays visible while a signed-in user moves from groups to group creation", async () => {
    signInLocallyAs("user");
    renderAppAt();

    const nav = screen.getByRole("navigation", { name: "Primary navigation" });
    expect(nav).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Feed" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Events" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Groups" })).toHaveAttribute("aria-current", "page");
    fireEvent.click(screen.getByRole("button", { name: "Create group" }));

    expect(await screen.findByText("Create group page")).toBeInTheDocument();
    expect(screen.getByRole("navigation", { name: "Primary navigation" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Create group" })).toHaveAttribute("aria-current", "page");
  });

  it("stays visible in the admin dashboard and preserves the admin navigation item", async () => {
    signInLocallyAs("admin");
    renderAppAt();
    fireEvent.click(screen.getByRole("button", { name: "Dash" }));

    expect(await screen.findByText("Admin dashboard page")).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole("navigation", { name: "Primary navigation" })).toBeInTheDocument());
    expect(screen.getByRole("button", { name: "Dash" })).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("button", { name: "Create group" })).toBeInTheDocument();
  });

  it("keeps public navigation available without showing protected destinations", () => {
    renderAppAt();
    expect(screen.getByRole("navigation", { name: "Primary navigation" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Groups" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Create group" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Dash" })).not.toBeInTheDocument();
  });

  it("hides the community navigation on the sign-in screen until the user enters the app", () => {
    renderAppAt("/");

    expect(screen.getAllByRole("button", { name: "Login" })).toHaveLength(2);
    expect(screen.queryByRole("navigation", { name: "Primary navigation" })).not.toBeInTheDocument();
  });
});
