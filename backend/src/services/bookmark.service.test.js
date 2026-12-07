import assert from "node:assert/strict";
import test from "node:test";
import { Bookmark } from "../models/bookmark.model.js";
import { bookmarkRepository } from "../repositories/bookmark.repository.js";
import { createBookmarkService } from "./bookmark.service.js";

const alice = { id: "507f1f77bcf86cd799439011", role: "user" };
const bob = { id: "507f1f77bcf86cd799439012", role: "admin" };
const project = "607f1f77bcf86cd799439011";
const removed = "607f1f77bcf86cd799439012";

test("bookmarks remain private even from another signed-in administrator; save and remove are idempotent", async () => {
  const rows = new Set();
  const service = createBookmarkService({
    isAvailable: async (id) => String(id) === project,
    save: async (owner, post) => rows.add(`${owner}:${post}`),
    remove: async (owner, post) => rows.delete(`${owner}:${post}`),
    statuses: async (owner, ids) => ids.filter((post) => rows.has(`${owner}:${post}`)).map((post) => ({ post })),
    list: async (owner) => rows.has(`${owner}:${project}`) ? [{ _id: project, name: "Project", reportReason: "Private review" }] : [],
  });
  assert.equal((await service.list(null)).statusCode, 401);
  assert.equal((await service.save(null, project)).statusCode, 401);
  assert.equal((await service.remove(null, project)).statusCode, 401);
  assert.equal((await service.statuses(null, project)).statusCode, 401);
  assert.equal((await service.save(alice, "not an object id")).statusCode, 400);
  assert.equal((await service.save(alice, removed)).statusCode, 404);
  assert.equal((await service.save(alice, project)).payload.saved, true);
  assert.equal((await service.save(alice, project)).payload.saved, true);
  assert.equal(rows.size, 1);
  assert.deepEqual((await service.statuses(alice, project)).payload.savedIds, [project]);
  assert.deepEqual((await service.statuses(bob, project)).payload.savedIds, []);
  assert.deepEqual((await service.list(bob)).payload.items, []);
  assert.ok(!(await service.list(alice)).payload.items[0].reportReason);
  assert.equal((await service.remove(bob, project)).payload.saved, false);
  assert.equal(rows.size, 1);
  assert.equal((await service.remove(alice, project)).payload.saved, false);
  assert.equal((await service.remove(alice, project)).payload.saved, false);
  assert.equal(rows.size, 0);
});

test("the repository filters unavailable posts before pagination and never projects moderation data", async (t) => {
  const mock = t.mock.method(Bookmark, "aggregate", async () => []);
  await createBookmarkService().list(alice, "2");
  const [stages] = mock.mock.calls[0].arguments;
  assert.equal(String(stages[0].$match.owner), alice.id);
  const lookup = stages.find((stage) => stage.$lookup).$lookup;
  assert.deepEqual(lookup.pipeline[0], { $match: { moderationStatus: { $in: ["approved", null] } } });
  assert.equal(Object.hasOwn(lookup.pipeline[1].$project, "reportReason"), false);
  assert.ok(stages.findIndex((stage) => stage.$unwind) < stages.findIndex((stage) => stage.$skip));
  assert.deepEqual(stages.slice(-3, -1), [{ $skip: 24 }, { $limit: 25 }]);
});

test("pagination limits matches and validates client inputs", async () => {
  const service = createBookmarkService({
    list: async () => Array.from({ length: 25 }, (_, i) => ({ _id: String(i) })),
  });
  const result = await service.list(alice, "1");
  assert.equal(result.payload.hasNextPage, true);
  assert.equal(result.payload.items.length, 24);
  assert.equal((await service.list(alice, ["1"])).statusCode, 400);
  assert.equal((await service.statuses(alice, Array.from({ length: 51 }, () => project).join(","))).statusCode, 400);
});
