import assert from "node:assert/strict";
import test from "node:test";
import { Post } from "../models/post.model.js";
import { EventPost } from "../models/eventpost.model.js";
import { getPosts } from "./post.service.js";
import { getEventPosts } from "./eventpost.service.js";

function stubPagedModel(t, model, expectedField) {
  const matching = [{ _id: "result", name: "React & C++" }];
  let skip = 0;
  let limit = 0;
  const query = {
    sort(order) { assert.equal(order._id, -1); return this; },
    skip(value) { skip = value; return this; },
    limit(value) { limit = value; return this; },
    lean() { return this; },
    maxTimeMS(value) { assert.equal(value, 2000); assert.equal(skip, 2); assert.equal(limit, 2); return Promise.resolve(matching); },
  };
  const find = t.mock.method(model, "find", (filter) => {
    const pattern = filter.$or.find((item) => expectedField in item)[expectedField];
    assert.equal(pattern.test("react & c++"), true);
    assert.equal(pattern.test("react & c"), false);
    return query;
  });
  t.mock.method(model, "countDocuments", (filter) => {
    assert.equal(filter, find.mock.calls[0].arguments[0]);
    return { maxTimeMS(value) { assert.equal(value, 2000); return Promise.resolve(3); } };
  });
  return find;
}

test("project search filters the full dataset before pagination and retains moderation filtering", async (t) => {
  const find = stubPagedModel(t, Post, "description");
  const result = await getPosts({ search: "  React & C++  ", page: "2", limit: "2" });
  assert.equal(result.statusCode, 200);
  assert.deepEqual(find.mock.calls[0].arguments[0].moderationStatus, { $in: ["approved", null] });
  assert.equal(result.payload.currentPage, 2);
  assert.equal(result.payload.totalItems, 3);
  assert.equal(result.payload.hasNextPage, false);
  assert.equal(result.payload.items[0].name, "React & C++");
});

test("event search queries event fields and retains pagination metadata", async (t) => {
  stubPagedModel(t, EventPost, "location");
  const result = await getEventPosts({ search: "React & C++", page: "2", limit: "2" });
  assert.equal(result.statusCode, 200);
  assert.equal(result.payload.currentPage, 2);
  assert.equal(result.payload.totalItems, 3);
});

test("invalid public search terms do not reach the database", async () => {
  assert.equal((await getPosts({ search: "x".repeat(81) })).statusCode, 400);
  assert.equal((await getEventPosts({ search: ["a", "b"] })).statusCode, 400);
});
