import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { MotionConfig } from "framer-motion";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AppRoutes } from "./App.tsx";

const tour = vi.hoisted(() => ({ fails: false }));

vi.mock("./components/OrbitalScene.tsx", () => ({
  OrbitalScene: () => null,
}));

vi.mock("./components/AppTour.tsx", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./components/AppTour.tsx")>();
  return {
    AppTour: (props: Parameters<typeof actual.AppTour>[0]) => {
      if (tour.fails) throw new Error("Optional intro failed");
      return <actual.AppTour {...props} />;
    },
  };
});

describe("first entry to the community", () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    tour.fails = false;
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) =>
      Response.json(String(input).includes("/users/login")
        ? { user: { id: "first-entry-test", username: "Tester", email: "tester@example.test" } }
        : { currentPage: 1, hasNextPage: false, items: [] }),
    ));
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  const enter = (mode: "guest" | "member", onCaughtError?: (error: unknown) => void) => {
    // Keep actual mount/unmount and error-boundary behavior while removing
    // frame scheduling from the first-entry assertions.
    render(<MotionConfig skipAnimations><MemoryRouter><AppRoutes /></MemoryRouter></MotionConfig>, { onCaughtError });
    if (mode === "guest") {
      fireEvent.click(screen.getByRole("button", { name: /browse as a guest/i }));
    } else {
      fireEvent.change(screen.getByPlaceholderText("you@example.com"), { target: { value: "tester@example.test" } });
      fireEvent.change(screen.getByPlaceholderText("Enter your password"), { target: { value: "fixture-password" } });
      fireEvent.submit(screen.getByPlaceholderText("you@example.com").closest("form")!);
    }
  };

  it.each(["guest", "member"] as const)("lets a fresh %s see and dismiss the intro", async (mode) => {
    enter(mode);
    const heading = await screen.findByRole("heading", { name: "Make your next move in tech" });
    expect(heading).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Skip intro" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(await screen.findByRole("heading", { name: "SHOW US YOUR WORK" })).toBeInTheDocument();
  });

  it.each(["guest", "member"] as const)("still loads projects for a %s when the optional intro throws", async (mode) => {
    tour.fails = true;
    const onCaughtError = vi.fn();
    enter(mode, onCaughtError);
    expect(await screen.findByText("No posts yet")).toBeInTheDocument();
    expect(onCaughtError).toHaveBeenCalledWith(expect.objectContaining({ message: "Optional intro failed" }), expect.anything());
    expect(screen.queryByRole("heading", { name: "This page couldn’t load" })).not.toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
});
