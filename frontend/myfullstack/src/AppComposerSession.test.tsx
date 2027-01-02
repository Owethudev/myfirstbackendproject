import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MotionConfig } from "framer-motion";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AppRoutes } from "./App.tsx";
import { markAppTourCompleted } from "./services/appTour.ts";
import { clearAuthState, persistAuthState } from "./services/sessionManager.ts";

vi.mock("./components/OrbitalScene.tsx", () => ({ OrbitalScene: () => null }));

const first = { id: "fixture-first", username: "First member", email: "first@example.test" };
const next = { id: "fixture-next", username: "Next member", email: "next@example.test" };
const feed = () => Response.json({ currentPage: 1, hasNextPage: false, items: [] });

describe.each(["project", "event"] as const)("%s composer session boundary", (kind) => {
  const isProject = kind === "project";
  const label = isProject ? "Project title" : "Event name";
  const path = isProject ? "/" : "/events";
  const endpoint = isProject ? "/posts/create" : "/events/create";
  const open = async () => {
    fireEvent.click(await screen.findByRole("button", { name: `Create ${kind}` }));
    return screen.findByLabelText(label);
  };
  const fill = async (name: string) => {
    fireEvent.change(await open(), { target: { value: name } });
    if (isProject) {
      fireEvent.change(screen.getByLabelText("Description"), { target: { value: "Synthetic description" } });
      fireEvent.change(screen.getByLabelText("Portfolio link"), { target: { value: "https://example.test" } });
    } else {
      fireEvent.change(screen.getByLabelText("Location"), { target: { value: "Online" } });
      fireEvent.change(screen.getByLabelText("Theme"), { target: { value: "Fixture theme" } });
      fireEvent.click(screen.getByRole("button", { name: "Enter date manually" }));
      fireEvent.change(screen.getByLabelText("Enter event date"), { target: { value: "2028-02-29" } });
      fireEvent.change(screen.getByLabelText("Event time"), { target: { value: "16:20" } });
    }
  };
  const mount = () => render(<MotionConfig skipAnimations><MemoryRouter initialEntries={[path]}><AppRoutes /></MemoryRouter></MotionConfig>);
  const submit = () => fireEvent.click(screen.getByRole("button", { name: `Publish ${kind}` }));

  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    persistAuthState(first);
    markAppTourCompleted(first);
    markAppTourCompleted(next);
    vi.stubGlobal("fetch", vi.fn(async () => feed()));
  });
  afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); clearAuthState(); });

  it("preserves a same-member profile refresh but clears a draft on identity change", async () => {
    mount();
    await fill("First member draft");
    act(() => persistAuthState({ ...first, username: "Refreshed member" }));
    expect(screen.getByLabelText(label)).toHaveValue("First member draft");
    act(() => persistAuthState(next, { newSession: true }));
    expect(await open()).toHaveValue("");
    if (isProject) {
      expect(screen.getByLabelText("Description")).toHaveValue("");
      expect(screen.getByLabelText("Portfolio link")).toHaveValue("");
    } else {
      expect(screen.getByLabelText("Location")).toHaveValue("");
      expect(screen.getByLabelText("Theme")).toHaveValue("");
      expect(screen.getByLabelText("Event time")).toHaveValue("");
      expect(screen.getByRole("button", { name: "Pick a date" })).toBeInTheDocument();
    }
  });

  it("clears the draft on a fresh login for the same account", async () => {
    mount();
    await fill("Old session draft");
    act(() => persistAuthState(first, { newSession: true }));
    expect(await open()).toHaveValue("");
  });

  it.each([200, 400])("ignores a late %d response from a replaced session", async (status) => {
    let finish!: (response: Response) => void;
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      if (String(input).includes(endpoint)) return new Promise<Response>((resolve) => { finish = resolve; });
      return feed();
    });
    vi.stubGlobal("fetch", fetchMock);
    vi.spyOn(console, "error").mockImplementation(() => {});
    mount();
    await fill("Old draft");
    submit();
    await waitFor(() => expect(finish).toBeTypeOf("function"));
    act(() => persistAuthState(next, { newSession: true }));
    await open();
    fireEvent.change(screen.getByLabelText(label), { target: { value: "New member draft" } });
    await act(async () => { finish(Response.json({ message: "Obsolete response" }, { status })); });
    expect(screen.getByLabelText(label)).toHaveValue("New member draft");
    expect(screen.queryByText("Obsolete response")).not.toBeInTheDocument();
  });

  it("blocks repeated submits and in-flight edits, then permits a corrected retry", async () => {
    const finish: Array<(response: Response) => void> = [];
    const create = vi.fn<(input: RequestInfo | URL, init?: RequestInit) => Promise<Response>>(() => new Promise<Response>((resolve) => { finish.push(resolve); }));
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) =>
      String(input).includes(endpoint) ? create(input, init) : feed()));
    vi.spyOn(console, "error").mockImplementation(() => {});
    mount();
    await fill("Original draft");
    const input = screen.getByLabelText(label);
    const form = input.closest("form")!;
    act(() => { fireEvent.submit(form); fireEvent.submit(form); });
    expect(create).toHaveBeenCalledOnce();
    expect(input).toBeDisabled();
    expect(form).toHaveAttribute("aria-busy", "true");
    expect(screen.getByRole("button", { name: /publishing/i })).toBeDisabled();
    fireEvent.change(input, { target: { value: "Ignore this change" } });
    expect(input).toHaveValue("Original draft");
    expect(screen.getByRole("button", { name: "Close profile drawer" })).toBeEnabled();

    await act(async () => finish[0](Response.json({ message: "Please correct the details" }, { status: 400 })));
    expect(await screen.findByText("Please correct the details")).toBeVisible();
    expect(input).toBeEnabled();
    expect(input).toHaveValue("Original draft");
    fireEvent.change(input, { target: { value: "Corrected draft" } });
    submit();
    expect(create).toHaveBeenCalledTimes(2);
    expect(JSON.parse(create.mock.calls[1][1]!.body as string).name).toBe("Corrected draft");
    await act(async () => finish[1](Response.json({ message: "Fixture published" })));
    expect(await screen.findByText("Fixture published")).toBeVisible();
    expect(input).toHaveValue("");
    expect(input).toBeEnabled();
  });

  it("does not let an old request unlock a new session's pending submission", async () => {
    const finish: Array<(response: Response) => void> = [];
    const create = vi.fn(() => new Promise<Response>((resolve) => { finish.push(resolve); }));
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) =>
      String(input).includes(endpoint) ? create() : feed()));
    mount();
    await fill("Old session");
    submit();
    act(() => persistAuthState(next, { newSession: true }));
    await fill("New session");
    submit();
    expect(create).toHaveBeenCalledTimes(2);
    await act(async () => finish[0](Response.json({ message: "Old response" })));
    expect(screen.getByLabelText(label)).toHaveValue("New session");
    expect(screen.getByLabelText(label)).toBeDisabled();
    fireEvent.submit(screen.getByLabelText(label).closest("form")!);
    expect(create).toHaveBeenCalledTimes(2);
    await act(async () => finish[1](Response.json({ message: "New response" })));
    expect(await screen.findByText("New response")).toBeVisible();
    expect(screen.getByLabelText(label)).toBeEnabled();
    expect(screen.queryByText("Old response")).not.toBeInTheDocument();
  });

  it("keeps the current draft on failure and clears it on a successful retry", async () => {
    let submissions = 0;
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
      if (String(input).includes(endpoint)) {
        submissions++;
        return Response.json({ message: submissions === 1 ? "Fixture retry" : "Fixture published" }, { status: submissions === 1 ? 400 : 200 });
      }
      return feed();
    }));
    vi.spyOn(console, "error").mockImplementation(() => {});
    mount();
    await fill("Current draft");
    submit();
    expect(await screen.findByText("Fixture retry")).toBeInTheDocument();
    expect(screen.getByLabelText(label)).toHaveValue("Current draft");
    submit();
    expect(await screen.findByText("Fixture published")).toBeInTheDocument();
    expect(screen.getByLabelText(label)).toHaveValue("");
    expect(submissions).toBe(2);
    act(() => persistAuthState(next, { newSession: true }));
    await open();
    expect(screen.queryByText("Fixture published")).not.toBeInTheDocument();
  });
});
