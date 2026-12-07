import assert from "node:assert/strict";
import test from "node:test";
import { Post } from "../models/post.model.js";
import { EventPost } from "../models/eventpost.model.js";
import { Comment } from "../models/comment.model.js";
import { cacheService } from "./cache.service.js";
import { createPost, deletePost, getPosts, updatePost } from "./post.service.js";
import { deleteEventPost, getEventPosts } from "./eventpost.service.js";

const recordId = "00112233445566778899aabb";
const ownerId = "1234567890abcdef12345678";
const otherId = "abcdef1234567890abcdef12";
const renamedOwner = { id: ownerId, username: "renamed_member", role: "user" };
const member = { id: otherId, username: "original_name", role: "user" };
const admin = { ...member, role: "admin" };
const project = { _id: recordId, author: "original_name", ownerId, name: "Project" };

test("project creation uses the server's account ID and keeps it private", async (t) => {
  const write = t.mock.method(Post, "create", async (payload) => ({ ...payload, _id: recordId }));
  t.mock.method(cacheService, "invalidate", async () => {});
  const result = await createPost(renamedOwner, {
    name: "Project", description: "A project", portfolio: "https://example.test", author: "other", ownerId: otherId,
  });
  assert.equal(result.statusCode, 201);
  assert.equal(write.mock.calls[0].arguments[0].ownerId, ownerId);
  assert.equal(write.mock.calls[0].arguments[0].author, renamedOwner.username);
  assert.equal(result.payload.post.canManage, true);
  assert.equal(Object.hasOwn(result.payload.post, "ownerId"), false);
});

test("project writes use the authorization filter and do not modify ownership", async (t) => {
  t.mock.method(Post, "findById", async () => project);
  const write = t.mock.method(Post, "findOneAndUpdate", async () => project);
  t.mock.method(cacheService, "invalidate", async () => {});
  const result = await updatePost(recordId, renamedOwner, { name: "Updated", ownerId: otherId });
  assert.equal(result.statusCode, 200);
  assert.deepEqual(write.mock.calls[0].arguments.slice(0, 2), [{ _id: recordId, ownerId }, { name: "Updated" }]);
  assert.equal((await updatePost(recordId, member, { name: "Updated" })).statusCode, 403);
  assert.equal(write.mock.callCount(), 1);
});

test("legacy project and event writes are reserved for administrators", async (t) => {
  const legacy = { _id: recordId, author: member.username };
  t.mock.method(Post, "findById", async () => legacy);
  t.mock.method(EventPost, "findById", async () => legacy);
  t.mock.method(Comment, "deleteMany", async () => ({ deletedCount: 0 }));
  t.mock.method(cacheService, "invalidate", async () => {});
  const projectWrite = t.mock.method(Post, "findOneAndDelete", async () => legacy);
  const eventWrite = t.mock.method(EventPost, "findOneAndDelete", async () => legacy);

  assert.equal((await updatePost(recordId, member, { name: "Prefers server permissions" })).statusCode, 403);
  assert.equal((await deletePost(recordId, member)).statusCode, 403);
  assert.equal((await deleteEventPost(recordId, member)).statusCode, 403);
  assert.equal(projectWrite.mock.callCount(), 0);
  assert.equal(eventWrite.mock.callCount(), 0);
  assert.equal((await deletePost(recordId, admin)).statusCode, 200);
  assert.equal((await deleteEventPost(recordId, admin)).statusCode, 200);
});

test("both feeds compute flags for the current viewer after reading shared cached data", async (t) => {
  t.mock.method(cacheService, "getOrLoad", async () => ({ items: [project], totalItems: 1 }));
  for (const getFeed of [getPosts, getEventPosts]) {
    const mine = (await getFeed({}, renamedOwner)).payload.items[0];
    const other = (await getFeed({}, member)).payload.items[0];
    const guest = (await getFeed()).payload.items[0];
    assert.equal(mine.canManage, true);
    assert.equal(other.canManage, false);
    assert.equal(Object.hasOwn(guest, "canManage"), false);
    assert.equal([mine, other, guest].every((item) => !Object.hasOwn(item, "ownerId")), true);
  }
});
