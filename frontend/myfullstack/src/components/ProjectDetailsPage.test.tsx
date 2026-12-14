import { act, fireEvent, render, screen } from "@testing-library/react";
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

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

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

  it("animates only a successful permalink copy, keeps focus and restores the control for reuse", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(reply({ post: project })));
    let finishCopy!: () => void;
    const writeText = vi.fn()
      .mockImplementationOnce(() => new Promise<void>((resolve) => { finishCopy = resolve; }))
      .mockResolvedValue(undefined);
    vi.spyOn(window, "navigator", "get").mockReturnValue({ clipboard: { writeText } } as unknown as Navigator);
    renderLink();
    await screen.findByRole("heading", { name: project.name });
    const button = screen.getByRole("button", { name: "Copy project link" });
    button.focus();
    vi.useFakeTimers();
    fireEvent.click(button);
    fireEvent.click(button);
    expect(writeText).toHaveBeenCalledExactlyOnceWith(new URL(`/projects/${id}`, window.location.origin).href);
    expect(screen.getByText("Copy", { exact: true })).toBeVisible();
    expect(screen.queryByText("Copied to clipboard")).not.toBeInTheDocument();

    await act(async () => finishCopy());
    expect(screen.getByText("Copied to clipboard")).toBeVisible();
    expect(button).toHaveFocus();
    const firstFill = button.querySelector(".project-share-fill");
    expect(firstFill).toHaveTextContent("Copied");
    await act(async () => fireEvent.click(button));
    expect(writeText).toHaveBeenCalledTimes(2);
    expect(button.querySelector(".project-share-fill")).not.toBe(firstFill);

    act(() => vi.advanceTimersByTime(2850));
    expect(screen.getByText("Copy", { exact: true })).toBeVisible();
    expect(screen.getByText("Copied to clipboard")).toBeVisible();
    act(() => vi.advanceTimersByTime(430));
    expect(screen.queryByText("Copied to clipboard")).not.toBeInTheDocument();
    expect(button).toHaveFocus();
  });

  it("keeps the full link selectable when clipboard permission is denied", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(reply({ post: project })));
    const writeText = vi.fn().mockRejectedValue(new DOMException("Denied", "NotAllowedError"));
    vi.spyOn(window, "navigator", "get").mockReturnValue({ clipboard: { writeText } } as unknown as Navigator);
    renderLink();
    fireEvent.click(await screen.findByRole("button", { name: "Copy project link" }));
    const field = await screen.findByRole<HTMLInputElement>("textbox", { name: "Copy this project link" });
    field.focus();
    expect(field).toHaveAttribute("readonly");
    expect(field.selectionStart).toBe(0);
    expect(field.selectionEnd).toBe(field.value.length);
    expect(screen.queryByText("Copied to clipboard")).not.toBeInTheDocument();
  });

  it("shows a not-found view for a missing project", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(reply({ message: "Project not found." }, 404)));
    renderLink();
    expect(await screen.findByRole("heading", { name: "Project not found" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /back to the feed/i })).toHaveAttribute("href", "/");
  });

  it("keeps keyboard focus in project details while a shared link is retried", async () => {
    let finish!: (response: Response) => void;
    const secondResponse = new Promise<Response>((resolve) => { finish = resolve; });
    vi.stubGlobal("fetch", vi.fn()
      .mockResolvedValueOnce(reply({}, 503))
      .mockReturnValueOnce(secondResponse));
    renderLink();

    const retry = await screen.findByRole("button", { name: "Try again" });
    const details = screen.getByRole("region", { name: "Project details" });
    retry.focus();
    fireEvent.click(retry);
    expect(screen.getByText("Loading project…")).toBeVisible();
    expect(details).toHaveFocus();

    finish(reply({ post: project }));
    expect(await screen.findByRole("heading", { name: project.name })).toBeVisible();
    expect(details).toHaveFocus();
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
