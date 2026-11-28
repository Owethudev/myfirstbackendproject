import { describe, expect, it } from "vitest";
import { getSafeExternalUrl } from "./utils";

describe("getSafeExternalUrl", () => {
  it("normalizes absolute HTTP and HTTPS URLs", () => {
    expect(getSafeExternalUrl(" https://example.test/work ")).toBe("https://example.test/work");
    expect(getSafeExternalUrl("http://example.test")).toBe("http://example.test/");
  });

  it("rejects executable, relative, malformed, and credentialed URLs", () => {
    for (const value of [
      "javascript:alert(1)",
      "data:text/html,<script>alert(1)</script>",
      "//example.test/work",
      "/work",
      "not a URL",
      "https://user:password@example.test/work",
      "",
    ]) {
      expect(getSafeExternalUrl(value)).toBeNull();
    }
  });
});
