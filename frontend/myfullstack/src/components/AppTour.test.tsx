import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AppTour } from "./AppTour";

describe("AppTour desktop spotlight regression", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
    sessionStorage.clear();
  });

  it("cuts a transparent spotlight around a desktop target and tracks resize", async () => {
    Object.defineProperty(window, "innerWidth", { configurable: true, value: 1440 });
    Object.defineProperty(window, "innerHeight", { configurable: true, value: 900 });
    const feed = document.createElement("section");
    feed.dataset.tour = "feed";
    feed.getBoundingClientRect = () => ({
      x: 120, y: 180, top: 180, left: 120, right: 1320, bottom: 460,
      width: 1200, height: 280, toJSON: () => ({}),
    });
    feed.scrollIntoView = vi.fn();
    document.body.append(feed);
    render(<AppTour user={null} onFinish={() => {}} />);

    await act(async () => {
      window.dispatchEvent(new Event("resize"));
      await new Promise((resolve) => window.setTimeout(resolve, 0));
    });

    expect(feed).toHaveClass("app-tour-highlight");
    expect(screen.getByTestId("app-tour-scrim-top")).toHaveStyle({ height: "172px" });
    expect(screen.getByTestId("app-tour-scrim-left")).toHaveStyle({ width: "112px" });
    expect(screen.getByTestId("app-tour-scrim-right")).toHaveStyle({ left: "1328px" });
    expect(screen.getByTestId("app-tour-scrim-bottom")).toHaveStyle({ top: "468px" });
    expect(feed.scrollIntoView).toHaveBeenCalledWith({ behavior: "smooth", block: "center" });

    feed.getBoundingClientRect = () => ({
      x: 200, y: 240, top: 240, left: 200, right: 1200, bottom: 500,
      width: 1000, height: 260, toJSON: () => ({}),
    });
    await act(async () => {
      window.dispatchEvent(new Event("resize"));
      await new Promise((resolve) => window.setTimeout(resolve, 0));
    });
    expect(screen.getByTestId("app-tour-scrim-top")).toHaveStyle({ height: "232px" });
    expect(screen.getByTestId("app-tour-scrim-right")).toHaveStyle({ left: "1208px" });
  });

  it("places keyboard focus inside the tour, wraps Tab and restores focus on Escape", () => {
    const onFinish = vi.fn();
    render(<div data-tour="header-tools"><button className="header-search-toggle">Search</button></div>);
    const { unmount } = render(<AppTour user={null} onFinish={onFinish} />);
    const close = screen.getByRole("button", { name: "Close tour" });
    const next = screen.getByRole("button", { name: "Next" });

    expect(close).toHaveFocus();
    expect(fireEvent.keyDown(close, { key: "Tab", shiftKey: true })).toBe(false);
    expect(next).toHaveFocus();
    expect(fireEvent.keyDown(next, { key: "Tab" })).toBe(false);
    expect(close).toHaveFocus();

    fireEvent.keyDown(close, { key: "Escape", isComposing: true });
    expect(onFinish).not.toHaveBeenCalled();
    fireEvent.keyDown(close, { key: "Escape" });
    expect(onFinish).toHaveBeenCalledOnce();
    expect(sessionStorage.getItem("snpl_tour_completed_guest")).toBe("1");
    unmount();
    expect(screen.getByRole("button", { name: "Search" })).toHaveFocus();
  });

  it("advances through the tour and restores highlighting to the current feature", async () => {
    const layout = document.createElement("div");
    layout.dataset.tour = "post-layout";
    layout.getBoundingClientRect = () => ({ x: 0, y: 0, top: 0, left: 0, right: 300, bottom: 50, width: 300, height: 50, toJSON: () => ({}) });
    layout.scrollIntoView = vi.fn();
    document.body.append(layout);
    render(<AppTour user={null} onFinish={() => {}} />);

    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    expect(await screen.findByRole("heading", { name: "Choose grid or list" })).toBeInTheDocument();
    expect(layout).toHaveClass("app-tour-highlight");

    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    expect(await screen.findByRole("heading", { name: "Build a group and share the cost" })).toBeInTheDocument();
    expect(screen.getByText(/team up to buy useful tech tools at a lower cost per person/i)).toBeInTheDocument();
    expect(screen.getByText(/hosted TEST checkout/i)).toBeInTheDocument();
    expect(screen.getByText(/does not debit a real account or move real money/i)).toBeInTheDocument();
    expect(screen.getByText(/does not yet buy a subscription, pay a supplier, or connect real accounts/i)).toBeInTheDocument();
    expect(screen.queryByText(/Live payment keys are rejected by the server/i)).not.toBeInTheDocument();
  });
});
