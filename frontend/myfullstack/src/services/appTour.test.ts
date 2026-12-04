import { afterEach, describe, expect, it } from "vitest";
import { hasCompletedAppTour, markAppTourCompleted } from "./appTour";

describe("first visit tour persistence", () => {
  afterEach(() => localStorage.clear());

  it("tracks guest and account completion separately", () => {
    const user = { id: "user-1", username: "member", email: "member@example.test" };
    expect(hasCompletedAppTour(null)).toBe(false);
    expect(hasCompletedAppTour(user)).toBe(false);

    markAppTourCompleted(null);
    expect(hasCompletedAppTour(null)).toBe(true);
    expect(hasCompletedAppTour(user)).toBe(false);

    markAppTourCompleted(user);
    expect(hasCompletedAppTour(user)).toBe(true);
  });
});
