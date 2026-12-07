import { fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { expect, it, vi } from "vitest";
import { NotFoundPage, PageError, PageLoading } from "./PageStates.tsx";

it("announces page loading once and hides the visual skeleton from assistive technology", () => {
  render(<PageLoading label="Loading your saved projects…" />);
  const loading = screen.getByRole("status");
  expect(loading).toHaveTextContent("Loading your saved projects…");
  expect(loading.querySelector(".snpl-skeleton")).toHaveAttribute("aria-hidden", "true");
  expect(within(loading).queryByRole("button")).not.toBeInTheDocument();
});

it("lets a visitor leave a missing page and focuses its heading", () => {
  const onBrowseFeed = vi.fn();
  render(<MemoryRouter><NotFoundPage onBrowseFeed={onBrowseFeed} /></MemoryRouter>);
  expect(screen.getByRole("heading", { name: "Page not found" })).toHaveFocus();
  expect(document.title).toBe("Page not found · SNPL PORT");
  const back = screen.getByRole("link", { name: "Back to the feed" });
  expect(back).toHaveAttribute("href", "/");
  fireEvent.click(back);
  expect(onBrowseFeed).toHaveBeenCalledOnce();
});

it("announces a page failure and invokes the supplied recovery action", () => {
  const onRetry = vi.fn();
  render(<PageError onRetry={onRetry} />);
  expect(screen.getByRole("alert")).toHaveTextContent("Page unavailable");
  fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  expect(onRetry).toHaveBeenCalledOnce();
});
