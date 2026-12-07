import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AppRoutes } from "../App.tsx";

const id = "507f1f77bcf86cd799439012";
const project = {
  _id: id,
  name: "Community portfolio",
  description: "A public description",
  author: "Creator",
  portfolio: "https://portfolio.example",
};
const renderLink = (projectId = id) => render(
  <MemoryRouter initialEntries={[`/projects/${projectId}`]}><AppRoutes /></MemoryRouter>,
);
const reply = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status });

afterEach(() => vi.unstubAllGlobals());

describe("public project permalink", () => {
  it("opens directly as a guest, shows the portfolio and offers its share link", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(reply({ post: project })));
    renderLink();

    expect(await screen.findByRole("heading", { name: project.name })).toBeInTheDocument();
    expect(screen.getByText(project.description)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "View project / portfolio" })).toHaveAttribute("href", "https://portfolio.example/");
    expect(screen.getByRole("navigation", { name: "Primary navigation" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Login" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Copy project link" }));
    // No clipboard in this browser harness; manual sharing remains available.
    expect(await screen.findByRole("textbox", { name: "Copy this project link" })).toHaveValue(
      new URL(`/projects/${id}`, window.location.origin).href,
    );
  });

  it("shows a not-found view for a missing project", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(reply({ message: "Project not found." }, 404)));
    renderLink();
    expect(await screen.findByRole("heading", { name: "Project not found" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /back to the feed/i })).toHaveAttribute("href", "/");
  });

  it("avoids requests for malformed project IDs and lets users retry transient failures", async () => {
    const fetcher = vi.fn()
      .mockResolvedValueOnce(reply({}, 503))
      .mockResolvedValueOnce(reply({ post: { ...project, portfolio: "mailto:creator@example.test" } }));
    vi.stubGlobal("fetch", fetcher);
    const invalid = renderLink("not-an-id");
    expect(await screen.findByRole("heading", { name: "Project not found" })).toBeInTheDocument();
    expect(fetcher).not.toHaveBeenCalled();
    invalid.unmount();

    renderLink();
    expect(await screen.findByRole("alert")).toHaveTextContent("Please try again.");
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("heading", { name: project.name })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "View project / portfolio" })).not.toBeInTheDocument();
  });
});
