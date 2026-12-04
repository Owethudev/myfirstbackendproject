import { afterEach, describe, expect, it } from "vitest";
import { hasCompletedAppTour, markAppTourCompleted } from "./appTour";

describe("first visit tour persistence", () => {
  afterEach(() => {
    localStorage.clear();
    sessionStorage.clear();
  });

  it("remembers guest completion only for the current tab session", () => {
    expect(hasCompletedAppTour(null)).toBe(false);
    markAppTourCompleted(null);
    expect(hasCompletedAppTour(null)).toBe(true);

    // A new tab starts a fresh session, even on the same device.
    sessionStorage.clear();
    expect(hasCompletedAppTour(null)).toBe(false);
  });

  it("keeps account tour completion across sessions and separate from guest completion", () => {
    const user = { id: "user-1", username: "member", email: "member@example.test" };
    expect(hasCompletedAppTour(null)).toBe(false);
    expect(hasCompletedAppTour(user)).toBe(false);

    markAppTourCompleted(null);
    expect(hasCompletedAppTour(null)).toBe(true);
    expect(hasCompletedAppTour(user)).toBe(false);

    markAppTourCompleted(user);
    expect(hasCompletedAppTour(user)).toBe(true);
    localStorage.clear();
    expect(hasCompletedAppTour(user)).toBe(false);
  });
});
