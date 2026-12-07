import assert from "node:assert/strict";
import test from "node:test";
import { isPublicPost, publicPostVisibilityFilter } from "./publicPostVisibility.js";

test("public project visibility preserves approved and legacy posts only", () => {
  for (const post of [{ moderationStatus: "approved" }, {}, { moderationStatus: null }]) {
    assert.equal(isPublicPost(post), true);
  }
  for (const post of [null, { moderationStatus: "pending" }, { moderationStatus: "removed" }]) {
    assert.equal(isPublicPost(post), false);
  }
  assert.deepEqual(publicPostVisibilityFilter(), { moderationStatus: { $in: ["approved", null] } });
});
