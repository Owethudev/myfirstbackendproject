import assert from "node:assert/strict";
import test from "node:test";
import {
  contentWriteFilter,
  getContentOwnerId,
  isContentOwner,
  getContentAuthor,
  pickPostContentUpdates,
} from "./contentOwnership.js";

test("content author is derived from the authenticated user", () => {
  assert.equal(getContentAuthor({ role: "user", username: " owner " }), "owner");
  assert.equal(getContentAuthor({ role: "user", username: "attacker" }), "attacker");
  assert.equal(getContentAuthor({ role: "guest", username: "owner" }), null);
  assert.equal(getContentAuthor({ role: "user", username: "" }), null);
  assert.equal(getContentAuthor(null), null);
});

const ownerId = "1234567890abcdef12345678";
const differentId = "abcdef1234567890abcdef12";
const member = { id: ownerId, role: "user", username: "renamed_member" };
const admin = { id: differentId, role: "admin", username: "staff" };

test("content management follows the account ID, not the author label", () => {
  const record = { ownerId, author: "previous_name" };
  assert.equal(getContentOwnerId(member), ownerId);
  assert.equal(getContentOwnerId({ ...member, id: "invalid" }), null);
  assert.equal(isContentOwner(member, record), true);
  assert.deepEqual(contentWriteFilter(member, record), { ownerId });
  assert.equal(isContentOwner({ ...member, id: differentId, username: record.author }, record), false);
  assert.equal(contentWriteFilter({ ...member, role: "guest" }, record), null);
  assert.deepEqual(contentWriteFilter(admin, record), {});
});

test("unverified historical records cannot be managed by matching usernames", () => {
  const record = { author: member.username };
  assert.equal(isContentOwner(member, record), false);
  assert.equal(contentWriteFilter(member, record), null);
  assert.deepEqual(contentWriteFilter(admin, record), {});
});

test("post updates allow content fields but exclude ownership and moderation fields", () => {
  assert.deepEqual(
    pickPostContentUpdates({
      name: "Updated",
      description: "New description",
      portfolio: "https://example.test",
      author: "attacker",
      ownerId: differentId,
      reported: true,
      reportReason: "reason",
      moderationStatus: "removed",
    }),
    {
      name: "Updated",
      description: "New description",
      portfolio: "https://example.test",
    },
  );
  assert.deepEqual(pickPostContentUpdates({ author: "attacker" }), {});
});
