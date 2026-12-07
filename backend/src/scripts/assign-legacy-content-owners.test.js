import assert from "node:assert/strict";
import test from "node:test";
import { validateMappings } from "./assign-legacy-content-owners.js";

const entry = {
  kind: "post",
  contentId: "ABCDEF1234567890ABCDEF12",
  ownerId: "1234567890abcdef12345678",
  expectedAuthor: "former_name",
};

test("legacy ownership assignments require explicit content and verified account IDs", () => {
  assert.deepEqual(validateMappings([entry]), [{ ...entry, contentId: entry.contentId.toLowerCase() }]);
  assert.throws(() => validateMappings([{ ...entry, ownerId: "former_name" }]), /Invalid mapping at row 1/);
  assert.throws(() => validateMappings([entry, { ...entry, contentId: entry.contentId.toLowerCase() }]), /Duplicate content at row 2/);
});
