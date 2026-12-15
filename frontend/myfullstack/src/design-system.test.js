import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const designSystem = readFileSync("src/design-system.css", "utf8").replace(/\r\n/g, "\n");
const appStyles = readFileSync("src/App.css", "utf8").replace(/\r\n/g, "\n");
const datePickerStyles = readFileSync("src/components/EventDatePicker.css", "utf8");
const documentShell = readFileSync("index.html", "utf8");

describe("SNPL PORT visual design system", () => {
  it("defines the UI kit's aqua, mint, teal, and light-surface palette", () => {
    expect(designSystem).toContain("--snpl-aqua: #e3f6f4");
    expect(designSystem).toContain("--snpl-mint: #f0faf8");
    expect(designSystem).toContain("--snpl-teal: #1596a0");
    expect(designSystem).toContain("--snpl-tertiary: #e9eeee");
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

  it("styles the return-to-top control with the teal and mint palette", () => {
    expect(designSystem).toContain(".return-top {");
    expect(designSystem).toContain("background: var(--snpl-accent-fill);");
    expect(designSystem).toContain("border-color: var(--snpl-line);");
    expect(designSystem).toContain(".return-top:hover");
    expect(designSystem).toContain("background: var(--snpl-accent-hover);");
  });

  it("lets the unread count hover above the navigation pill", () => {
    expect(designSystem).toContain(".community-nav--single-row { flex-wrap: nowrap; white-space: nowrap; scrollbar-width: none; overflow: visible; }");
    expect(designSystem).toContain(".community-nav .notification-unread-badge { top: -5px; right: -6px; z-index: 1; }");
  });

  it("uses the SNPL PORT logo as the browser tab icon", () => {
    expect(documentShell).toContain('rel="icon" type="image/png" href="/snpl-port-logo.png"');
  });

  it("aligns the group view pill with the create group pill", () => {
    expect(appStyles).toContain(".group-view-tabs { display: inline-flex; height: 44px; align-items: center;");
    expect(designSystem).toContain(".group-create-link {\n  display: inline-flex;\n  min-height: 44px;");
    expect(designSystem).toContain("margin-top: 0;");
  });

  it("keeps feed and comment content readable with touch-friendly controls", () => {
    for (const refinement of [
      ".comment-item + .comment-item",
      ".comment-meta time",
      ".content-card-description { font-size: 0.9rem; line-height: 1.65",
      "min-height: 42px",
      "@media (max-width: 700px)",
      "@media (max-width: 430px)",
      ".comment-form textarea,\n  .comment-edit-form textarea { min-height: 76px; font-size: 16px",
      ".content-card:hover",
      ".comment-meta strong",
      ".group-card-action,\n.group-membership-action,\n.group-filter-button { min-height: 42px;",
    ]) {
      expect(designSystem).toContain(refinement);
    }
  });

  it("keeps the current brand palette and defines mobile and tablet refinement breakpoints", () => {
    expect(designSystem).toContain("--snpl-aqua: #e3f6f4");
    expect(designSystem).toContain("--snpl-mint: #f0faf8");
    expect(designSystem).toContain("--snpl-teal: #1596a0");
    expect(designSystem).toContain("@media (max-width: 700px)");
    expect(designSystem).toContain("@media (max-width: 430px)");
    expect(designSystem).toContain("@media (hover: none)");
  });

  it("keeps the event form and animated picker on the shared theme accents", () => {
    const eventFormRules = [appStyles, designSystem, datePickerStyles]
      .flatMap((sheet) => [...sheet.matchAll(/[^{}]*\.profile-event-form-card[^{}]*\{([^{}]*)\}/g)])
      .map((rule) => rule[1]);
    for (const rule of eventFormRules) {
      expect(rule).not.toMatch(/--(?:drawer-accent|snpl-accent-fill)[\w-]*\s*:/);
    }
    expect(designSystem).toContain(".profile-form-submit { color: var(--snpl-on-accent); background: var(--snpl-accent-fill); }");
    expect(datePickerStyles).toContain(".event-date-trigger svg { color: var(--snpl-accent-fill); }");
    expect(datePickerStyles).toMatch(/\.event-date-drops\s*\{[^}]*color:\s*var\(--snpl-accent-fill\)/);
  });

  it("lets only the Events heading card shrink to its content", () => {
    expect(designSystem).toMatch(
      /\.event-feed > \.feed-heading\s*\{\s*min-height: 0;\s*padding-block: 10px;\s*\}/,
    );
    expect(designSystem).toContain(".feed-heading { min-height: 82px; padding: 15px 16px; }");
    expect(designSystem).toContain(".view-switch button { min-height: 40px;");
  });

  it("uses a grey-to-white surface with dark text for project and event covers", () => {
    expect(designSystem).toContain(".project-card-cover,\n.event-card-cover {");
    expect(designSystem).toContain("background: linear-gradient(135deg, var(--snpl-tertiary) 0%, var(--snpl-card) 100%);");
    expect(designSystem).toContain(".project-card-cover::before,\n.event-card-cover::before { display: none; }");
    expect(designSystem).toContain(".project-card-cover .card-title,\n.event-card-cover .card-title { color: var(--snpl-ink); }");
  });
});

describe("appearance palette contrast", () => {
  const [lightPage, darkAndPage] = designSystem.split(':root[data-theme="dark"] {');
  const palettes = [lightPage, darkAndPage.split("}")[0]];
  const luminance = (palette, token) => {
    const [, hex] = palette.match(new RegExp(`--snpl-${token}: #([0-9a-f]{3,6});`));
    const full = hex.length === 3 ? [...hex].map((c) => c.repeat(2)).join("") : hex;
    const channels = full.match(/../g).map((c) => Number.parseInt(c, 16) / 255);
    return channels.reduce((sum, channel, i) => {
      const linear = channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
      return sum + linear * [0.2126, 0.7152, 0.0722][i];
    }, 0);
  };

  it("switches the welcome surface along with its text and keeps both gradient stops readable", () => {
    const story = designSystem.match(/\.auth-story\s*\{([^}]+)\}/)?.[1];
    expect(story).toContain("linear-gradient(145deg, var(--snpl-auth-story-start), var(--snpl-auth-story-end) 72%)");
    for (const palette of palettes) {
      for (const background of ["auth-story-start", "auth-story-end"]) {
        for (const foreground of ["ink", "body-text", "teal-dark"]) {
          const values = [foreground, background].map((token) => luminance(palette, token));
          expect((Math.max(...values) + 0.05) / (Math.min(...values) + 0.05), `${foreground} on ${background}`)
            .toBeGreaterThanOrEqual(4.5);
        }
      }
    }
  });

  it("uses a readable text token for inactive sign-in and feed view controls", () => {
    expect(designSystem).toMatch(/\.auth-mode-switch button \{ color: var\(--snpl-body-text\); \}/);
    expect(designSystem).toMatch(/\.view-switch button \{ color: var\(--snpl-body-text\); \}/);
    for (const palette of palettes) {
      const values = ["body-text", "tertiary"].map((token) => luminance(palette, token));
      expect((Math.max(...values) + 0.05) / (Math.min(...values) + 0.05)).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("keeps text hints in themed auth, recovery, profile, and comment inputs", () => {
    const placeholderRule = designSystem.match(/\.auth-field input::placeholder,[^{}]+\{[^{}]+\}/)?.[0];
    for (const selector of [
      ".auth-field input", ".recovery-card input", ".profile-form-field input",
      ".profile-form-field textarea", ".comment-form textarea", ".comment-edit-form textarea",
    ]) {
      expect(placeholderRule).toContain(`${selector}::placeholder`);
    }
    expect(placeholderRule).toContain("color: var(--snpl-placeholder); opacity: 1;");
  });

  it("keeps the admin heading label readable on the page in both modes", () => {
    const adminStyles = readFileSync("src/components/AdminDashboard.tsx", "utf8");
    expect(adminStyles).toContain('className="admin-eyebrow ');
    expect(designSystem).toContain(".admin-shell .admin-eyebrow { color: var(--snpl-teal-dark); }");
    for (const palette of palettes) {
      const values = ["teal-dark", "mint"].map((token) => luminance(palette, token));
      expect((Math.max(...values) + 0.05) / (Math.min(...values) + 0.05)).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("pairs recovery text and requirements with the shared palette", () => {
    expect(designSystem).toContain(".recovery-card .recovery-eyebrow,\n.recovery-card .recovery-back,");
    expect(designSystem).toContain(".recovery-card .password-requirements strong { color: var(--snpl-teal-dark); }");
    expect(designSystem).toMatch(/\.recovery-card \.password-requirements \{[^}]*background: var\(--snpl-soft\)/);
    expect(designSystem).toMatch(/\.recovery-card \[role="alert"\] \{[^}]*color: var\(--snpl-danger-ink\); background: var\(--snpl-danger-surface\)/);
  });

  it("keeps key foreground and background combinations readable in both modes", () => {
    for (const palette of palettes) {
      for (const [foreground, background] of [
        ["ink", "mint"], ["ink", "card"], ["muted", "card"], ["body-text", "soft"],
        ["ink", "input"], ["placeholder", "input"], ["teal-dark", "card"], ["teal-dark", "soft"],
        ["on-accent", "accent-fill"], ["on-accent", "accent-hover"], ["danger-ink", "danger-surface"],
      ]) {
        const values = [foreground, background].map((token) => luminance(palette, token));
        expect((Math.max(...values) + 0.05) / (Math.min(...values) + 0.05), `${foreground} on ${background}`)
          .toBeGreaterThanOrEqual(4.5);
      }
    }
  });
});
