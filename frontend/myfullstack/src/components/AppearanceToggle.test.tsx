import documentShell from "../../index.html?raw";
import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AppearanceToggle } from "./AppearanceToggle.tsx";
import { APPEARANCE_KEY, applyAppearance, observeStoredAppearance } from "../services/appearance.ts";

const bootstrap = documentShell.match(/<script>([\s\S]*?)<\/script>/)?.[1] ?? "";

beforeEach(() => {
  const meta = document.createElement("meta");
  meta.name = "theme-color";
  document.head.append(meta);
  localStorage.clear();
  applyAppearance("light");
});

afterEach(() => {
  vi.restoreAllMocks();
  document.querySelector('meta[name="theme-color"]')?.remove();
  localStorage.clear();
  applyAppearance("light");
});

describe("site appearance", () => {
  it("restores a saved dark palette before the app renders", () => {
    expect(bootstrap).not.toBe("");
    localStorage.setItem(APPEARANCE_KEY, "dark");
    new Function(bootstrap)();
    expect(document.documentElement.dataset.theme).toBe("dark");
    expect(document.querySelector('meta[name="theme-color"]')).toHaveAttribute("content", "#101b1d");
  });

  it("preserves the original light default for missing or invalid settings", () => {
    for (const value of [null, "invalid"]) {
      if (value !== null) localStorage.setItem(APPEARANCE_KEY, value);
      new Function(bootstrap)();
      expect(document.documentElement.dataset.theme).toBe("light");
    }
  });

  it("toggles both ways and keeps styling, browser chrome and saved state in sync", () => {
    const { unmount } = render(<AppearanceToggle />);
    fireEvent.click(screen.getByRole("button", { name: "Dark mode", pressed: false }));
    expect(screen.getByRole("button", { name: "Dark mode", pressed: true })).toBeVisible();
    expect(localStorage.getItem(APPEARANCE_KEY)).toBe("dark");

    unmount();
    render(<AppearanceToggle />);
    fireEvent.click(screen.getByRole("button", { name: "Dark mode", pressed: true }));
    expect(document.documentElement.dataset.theme).toBe("light");
    expect(localStorage.getItem(APPEARANCE_KEY)).toBe("light");
    expect(document.querySelector('meta[name="theme-color"]')).toHaveAttribute("content", "#e3f6f4");
  });

  it("can switch on the current page when the browser blocks storage", () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("Storage blocked"); });
    render(<AppearanceToggle />);
    fireEvent.click(screen.getByRole("button", { name: "Dark mode", pressed: false }));
    expect(screen.getByRole("button", { name: "Dark mode", pressed: true })).toBeVisible();
  });

  it("reflects changes from another tab and ignores unrelated storage events", () => {
    const stop = observeStoredAppearance();
    try {
      window.dispatchEvent(new StorageEvent("storage", {
        key: "other-setting", newValue: "dark", storageArea: localStorage,
      }));
      expect(document.documentElement.dataset.theme).toBe("light");
      window.dispatchEvent(new StorageEvent("storage", {
        key: APPEARANCE_KEY, newValue: "dark", storageArea: localStorage,
      }));
      expect(document.documentElement.dataset.theme).toBe("dark");
    } finally {
      stop();
    }
  });
});
