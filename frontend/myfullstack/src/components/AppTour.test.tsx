import { fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AppTour } from "./AppTour";
import type { UserProfile } from "../types";

const user = { id: "tour-member", username: "Tester", email: "tester@example.test" } as UserProfile;
const click = (label: string) => fireEvent.click(screen.getByRole("button", { name: label }));
const show = (member: UserProfile | null = null) => {
  const onFinish = vi.fn();
  render(<AppTour user={member} initialLayout="grid" initialDestination="projects" onFinish={onFinish} />);
  return onFinish;
};
const start = () => {
  click("Get started");
  click("Continue");
};

describe("SNPL PORT onboarding", () => {
  afterEach(() => {
    localStorage.clear();
    sessionStorage.clear();
  });

  it("starts on the welcome screen with keyboard focus, traps Tab and skips on Escape", () => {
    const onFinish = show();
    const welcome = screen.getByRole("heading", { name: "Make your next move in tech" });
    const close = screen.getByRole("button", { name: "Close tour" });
    const skip = screen.getByRole("button", { name: "Skip intro" });
    expect(welcome).toHaveFocus();
    expect(fireEvent.keyDown(welcome, { key: "Tab", shiftKey: true })).toBe(false);
    expect(skip).toHaveFocus();
    expect(fireEvent.keyDown(skip, { key: "Tab" })).toBe(false);
    expect(close).toHaveFocus();
    fireEvent.keyDown(close, { key: "Escape", isComposing: true });
    expect(onFinish).not.toHaveBeenCalled();
    fireEvent.keyDown(close, { key: "Escape" });
    expect(onFinish).toHaveBeenCalledOnce();
    expect(onFinish).toHaveBeenCalledWith(undefined);
    expect(sessionStorage.getItem("snpl_tour_completed_guest")).toBe("1");
  });

  it("keeps existing product guidance, including the Groups test-only boundary", () => {
    show();
    click("Get started");
    expect(screen.getByRole("heading", { name: "Your tech community, in one place" })).toHaveFocus();
    expect(screen.getByText("Tech Jobs")).toBeInTheDocument();
    expect(screen.getByText(/Sign in to publish, comment, or save projects/)).toBeInTheDocument();
    const details = screen.getByText("How Groups work").closest("details")!;
    fireEvent.click(screen.getByText("How Groups work"));
    expect(details).toHaveAttribute("open");
    expect(within(details).getByText(/Paystack test checkout. No real money moves/)).toBeVisible();
    click("Back");
    expect(screen.getByRole("heading", { name: "Make your next move in tech" })).toHaveFocus();
  });

  it("suggests a start, keeps an explicit choice, supports review edits and finishes to the selected page", () => {
    const onFinish = show();
    start();
    expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "1");
    fireEvent.click(screen.getByRole("checkbox", { name: /Tech Jobs/ }));
    fireEvent.click(screen.getByRole("checkbox", { name: /Events/ }));
    expect(screen.getByRole("status")).toHaveTextContent("Suggested start: Tech Jobs");
    click("Continue");
    expect(screen.getByRole("radio", { name: /Tech Jobs/ })).toBeChecked();
    fireEvent.click(screen.getByRole("radio", { name: /Groups/ }));
    click("Continue");
    fireEvent.click(screen.getByRole("radio", { name: "List" }));
    click("Continue");
    expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "4");
    click("Edit interests");
    fireEvent.click(screen.getByRole("checkbox", { name: /Tech Jobs/ }));
    click("Save and review");
    expect(within(screen.getByRole("list", { name: "Selected interests" })).getByText("Events")).toBeInTheDocument();
    expect(screen.getByText("Groups")).toBeInTheDocument();
    click("Edit project view");
    expect(screen.getByRole("radio", { name: "List" })).toBeChecked();
    click("Back");
    expect(screen.getByRole("heading", { name: "Here’s your starting plan" })).toHaveFocus();
    click("Confirm plan");
    expect(screen.getByRole("heading", { name: "You’re all set" })).toHaveFocus();
    expect(screen.getByRole("list", { name: "Your first steps" })).toHaveTextContent("Starting page: Groups");
    click("Open Groups");
    expect(onFinish).toHaveBeenCalledWith({ layout: "current", destination: "/groups" });
  });

  it("does not change choices if skipped and uses account-specific completion for members", () => {
    const onFinish = show(user);
    start();
    fireEvent.click(screen.getByRole("checkbox", { name: /Events/ }));
    click("Skip intro");
    expect(onFinish).toHaveBeenCalledWith(undefined);
    expect(localStorage.getItem("snpl_tour_completed_user_tour-member")).toBe("1");
    expect(sessionStorage.getItem("snpl_tour_completed_guest")).toBeNull();
  });

  it("supports a member completing the setup with defaults and staying on the same page", () => {
    const onFinish = show(user);
    start();
    click("Continue");
    expect(screen.getByRole("radio", { name: /Projects/ })).toBeChecked();
    click("Continue");
    expect(screen.getByRole("radio", { name: "Grid" })).toBeChecked();
    click("Continue");
    click("Confirm plan");
    expect(screen.getByText(/Use the \+ button on the Feed/)).toBeInTheDocument();
    click("Keep browsing here");
    expect(onFinish).toHaveBeenCalledWith({ layout: "grid" });
  });
});
