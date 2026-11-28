import assert from "node:assert/strict";
import test from "node:test";
import { escapeHtml } from "./emailHtml.js";

test("HTML escaping encodes markup and both quote characters", () => {
  assert.equal(
    escapeHtml(`<img src=x onerror="run()" title='unsafe'>&`),
    "&lt;img src=x onerror=&quot;run()&quot; title=&#39;unsafe&#39;&gt;&amp;",
  );
});

test("HTML escaping converts nullish values to an empty string", () => {
  assert.equal(escapeHtml(null), "");
  assert.equal(escapeHtml(undefined), "");
});
