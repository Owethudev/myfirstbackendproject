import assert from "node:assert/strict";
import test from "node:test";
import { normalizePortfolioUrl } from "./portfolioUrl.js";

test("portfolio URL normalization accepts absolute HTTP and HTTPS URLs", () => {
  assert.equal(normalizePortfolioUrl(" https://example.test/work "), "https://example.test/work");
  assert.equal(normalizePortfolioUrl("http://example.test"), "http://example.test/");
});

test("portfolio URL normalization rejects executable, relative, and malformed URLs", () => {
  for (const value of [
    "javascript:alert(1)",
    "data:text/html,<script>alert(1)</script>",
    "//example.test/work",
    "/work",
    "not a URL",
    "https://user:password@example.test/work",
    "",
    null,
  ]) {
    assert.equal(normalizePortfolioUrl(value), null, String(value));
  }
});
