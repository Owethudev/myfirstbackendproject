import { act, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AppRoutes } from "../App.tsx";
import { TechJobsPage } from "./TechJobsPage.tsx";

const list = [
  { id: 1, title: "Frontend Developer", company: "First employer", location: "Anywhere", level: "Junior", arrangement: "Remote", source: "Jobicy", url: "https://jobicy.com/jobs/first", category: "Engineering", publishedAt: "2026-12-09T18:00:00Z" },
  { id: 2, title: "Engineering Intern", company: "Other employer", location: "EMEA", level: "Internship", arrangement: "Remote", source: "Jobicy", url: "https://jobicy.com/jobs/second", category: "Engineering", publishedAt: "2026-12-09T18:00:00Z" },
];
const reply = (jobs = list, status = "ready") => Response.json({ jobs, status, checkedAt: "2026-12-09T20:00:00Z" });
const visit = () => render(<MemoryRouter initialEntries={["/tech-jobs"]}><AppRoutes /></MemoryRouter>);
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe("public Tech Jobs page", () => {
  it("shows attributed links, navigates as a guest, and combines and clears filters", async () => {
    const fetcher = vi.fn().mockImplementation(async (url: string) => url.endsWith("/tech-jobs") ? reply() : Response.json({ success: true, data: [] }));
    vi.stubGlobal("fetch", fetcher);
    visit();
    const nav = await screen.findByRole("button", { name: "Tech Jobs" });
    expect(nav).toHaveAttribute("aria-current", "page");
    expect(await screen.findByRole("link", { name: /view frontend developer on jobicy/i })).toHaveAttribute("href", list[0].url);
    expect(screen.getAllByText("Source: Jobicy")).toHaveLength(2);
    expect(screen.getByText(/no dedicated south africa or gauteng feed/i)).toBeInTheDocument();
    expect(screen.queryByRole("option", { name: "South Africa" })).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Hiring region"), { target: { value: "EMEA" } });
    expect(screen.queryByRole("heading", { name: "Frontend Developer" })).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Experience"), { target: { value: "Junior" } });
    expect(screen.getByRole("heading", { name: "No matching jobs" })).toBeInTheDocument();
    const clearFilters = screen.getByRole("button", { name: "Clear filters" });
    clearFilters.focus();
    fireEvent.click(clearFilters);
    const search = screen.getByRole("searchbox", { name: "Search roles" });
    expect(search).toHaveFocus();
    expect(screen.getByLabelText("Hiring region")).toHaveValue("");
    expect(screen.getByLabelText("Experience")).toHaveValue("");
    expect(screen.getByRole("heading", { name: "Engineering Intern" })).toBeInTheDocument();
    fireEvent.change(search, { target: { value: "first employer" } });
    expect(screen.queryByRole("heading", { name: "Engineering Intern" })).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Frontend Developer" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Events" }));
    expect(await screen.findByRole("heading", { name: /find your next room/i })).toBeInTheDocument();
  });

  it("offers South Africa when the snapshot includes it and retains the region while searching", async () => {
    const local = { ...list[0], id: 3, title: "QA Intern", location: "South Africa", level: "Internship" };
    vi.stubGlobal("fetch", vi.fn().mockImplementation(async () => reply([...list, local])));
    visit();
    const region = await screen.findByLabelText("Hiring region");
    expect(screen.getAllByRole("option").slice(0, 4).map((option) => option.textContent))
      .toEqual(["All hiring regions", "Anywhere", "EMEA", "South Africa"]);
    fireEvent.change(region, { target: { value: "South Africa" } });
    expect(screen.getByRole("heading", { name: local.title })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: list[0].title })).not.toBeInTheDocument();
    fireEvent.change(screen.getByRole("searchbox", { name: "Search roles" }), { target: { value: "no-such-role" } });
    expect(screen.getByRole("heading", { name: "No matching jobs" })).toBeInTheDocument();
    expect(region).toHaveValue("South Africa");
    fireEvent.click(screen.getByRole("button", { name: "Clear filters" }));
    expect(region).toHaveValue("");
    expect(screen.getByRole("heading", { name: list[0].title })).toBeInTheDocument();
  });

  it("keeps focus during a retry and distinguishes an empty, successful refresh", async () => {
    let finishRetry: (response: Response) => void = () => {};
    const retryResponse = new Promise<Response>((resolve) => { finishRetry = resolve; });
    const jobsFetch = vi.fn()
      .mockResolvedValueOnce(new Response("", { status: 503 }))
      .mockReturnValueOnce(retryResponse);
    vi.stubGlobal("fetch", vi.fn((url: string) => url.endsWith("/tech-jobs") ? jobsFetch() : Promise.resolve(Response.json({}))));
    visit();
    const retry = await screen.findByRole("button", { name: "Try again" });
    const heading = screen.getByRole("heading", { name: "Tech Jobs", level: 1 });
    expect(heading).not.toHaveFocus();
    retry.focus();
    fireEvent.click(retry);
    expect(screen.getByText("Loading tech jobs…")).toBeInTheDocument();
    expect(heading).toHaveFocus();
    expect(screen.queryByRole("heading", { name: "No matching openings yet" })).not.toBeInTheDocument();
    finishRetry(reply([]));
    expect(await screen.findByRole("heading", { name: "No matching openings yet" })).toBeInTheDocument();
    expect(heading).toHaveFocus();
    expect(screen.getByLabelText("Hiring region").querySelectorAll("option")).toHaveLength(1);
    expect(jobsFetch).toHaveBeenCalledTimes(2);
  });

  it("keeps a slow first request alive and explains the wait without sending it again", async () => {
    vi.useFakeTimers();
    let finish: (response: Response) => void = () => {};
    const fetcher = vi.fn((_url: string, options: RequestInit) => new Promise<Response>((resolve, reject) => {
      finish = resolve;
      options.signal?.addEventListener("abort", () => reject(options.signal?.reason), { once: true });
    }));
    vi.stubGlobal("fetch", fetcher);
    render(<TechJobsPage />);
    await act(() => vi.advanceTimersByTimeAsync(30_000));
    expect(fetcher.mock.calls[0][1].signal?.aborted).toBe(false);
    expect(screen.getByRole("status")).toHaveTextContent(/still loading tech jobs/i);
    expect(screen.queryByRole("button", { name: "Try again" })).not.toBeInTheDocument();
    await act(async () => { finish(reply()); });
    expect(screen.getByRole("heading", { name: "Frontend Developer" })).toBeInTheDocument();
    expect(screen.queryByText(/still loading tech jobs/i)).not.toBeInTheDocument();
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it("still bounds a stalled first request and cancels it when leaving the page", async () => {
    vi.useFakeTimers();
    const fetcher = vi.fn((_url: string, options: RequestInit) => new Promise<Response>((_resolve, reject) => {
      options.signal?.addEventListener("abort", () => reject(options.signal?.reason), { once: true });
    }));
    vi.stubGlobal("fetch", fetcher);
    const first = render(<TechJobsPage />);
    await act(() => vi.advanceTimersByTimeAsync(59_999));
    expect(fetcher.mock.calls[0][1].signal?.aborted).toBe(false);
    await act(() => vi.advanceTimersByTimeAsync(1));
    expect(fetcher.mock.calls[0][1].signal?.aborted).toBe(true);
    expect(screen.getByRole("button", { name: "Try again" })).toBeInTheDocument();
    first.unmount();
    const second = render(<TechJobsPage />);
    second.unmount();
    expect(fetcher.mock.calls[1][1].signal?.aborted).toBe(true);
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(vi.getTimerCount()).toBe(0);
  });

  it.each([
    ["missing row", null],
    ["missing searchable category", { ...list[0], category: null }],
    ["missing job title", { ...list[0], title: "" }],
    ["duplicate job identifier", list[1]],
    ["unattributed link", { ...list[0], url: "https://example.com/jobs/first" }],
  ])("recovers from an invalid listing (%s) without losing navigation", async (_label, invalid) => {
    const jobsFetch = vi.fn()
      .mockResolvedValueOnce(Response.json({ jobs: [list[1], invalid], status: "ready", checkedAt: "2026-12-09T20:00:00Z" }))
      .mockResolvedValueOnce(reply());
    vi.stubGlobal("fetch", vi.fn((url: string) => url.endsWith("/tech-jobs") ? jobsFetch() : Promise.resolve(Response.json({}))));
    visit();
    expect(await screen.findByRole("heading", { name: "Jobs feed unavailable" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "No matching openings yet" })).not.toBeInTheDocument();
    const heading = screen.getByRole("heading", { name: "Tech Jobs", level: 1 });
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("link", { name: /view frontend developer on jobicy/i })).toHaveAttribute("href", list[0].url);
    expect(heading).toHaveFocus();
    fireEvent.change(screen.getByRole("searchbox", { name: "Search roles" }), { target: { value: "frontend" } });
    expect(screen.getByRole("heading", { name: list[0].title })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: list[1].title })).not.toBeInTheDocument();
    expect(jobsFetch).toHaveBeenCalledTimes(2);
  });

  it("keeps results visible with a stale-feed warning", async () => {
    vi.stubGlobal("fetch", vi.fn().mockImplementation(async () => reply(list, "stale")));
    visit();
    expect(await screen.findByText(/latest refresh is delayed/i)).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Engineering Intern" })).toBeInTheDocument();
  });
});
