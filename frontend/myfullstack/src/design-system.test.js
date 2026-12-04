import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const designSystem = readFileSync("src/design-system.css", "utf8");
const documentShell = readFileSync("index.html", "utf8");

describe("SNPL PORT visual design system", () => {
  it("defines the UI kit's aqua, mint, teal, and light-surface palette", () => {
    expect(designSystem).toContain("--snpl-aqua: #e3f6f4");
    expect(designSystem).toContain("--snpl-mint: #f0faf8");
    expect(designSystem).toContain("--snpl-teal: #1596a0");
    expect(designSystem).toContain("--snpl-card: #ffffff");
  });

  it("themes the existing feed, navigation, group, auth, and profile surfaces", () => {
    for (const selector of [
      ".site-header",
      ".auth-panel",
      ".content-card",
      ".community-nav",
      ".group-page-shell",
      ".profile-drawer",
    ]) {
      expect(designSystem).toContain(selector);
    }
  });

  it("uses the SNPL PORT logo as the browser tab icon", () => {
    expect(documentShell).toContain('rel="icon" type="image/png" href="/snpl-port-logo.png"');
  });
});
