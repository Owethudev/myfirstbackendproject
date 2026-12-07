import assert from "node:assert/strict";
import test from "node:test";
import { createCommentService } from "./comment.service.js";

const postId = "507f1f77bcf86cd799439011";
const ownerId = "507f1f77bcf86cd799439012";
const otherId = "507f1f77bcf86cd799439013";
const commentId = "507f1f77bcf86cd799439014";

const createHarness = () => {
  const posts = new Map([[postId, { _id: postId, commentCount: 0, moderationStatus: "approved" }]]);
  const comments = new Map();
  const invalidated = [];
  const repository = {
    findPostById: async (id) => posts.get(String(id)) ?? null,
    createComment: async (payload) => {
      const value = { _id: commentId, ...payload, createdAt: "2026-12-02T09:00:00.000Z", updatedAt: "2026-12-02T09:00:00.000Z" };
      comments.set(commentId, value);
      return value;
    },
    deleteCommentById: async (id) => comments.delete(String(id)),
    adjustPostCommentCount: async (id, amount) => {
      const post = posts.get(String(id));
      if (!post) return null;
      post.commentCount = (post.commentCount || 0) + amount;
      return { commentCount: post.commentCount };
    },
    findCommentsByPost: async ({ postId: id, skip, limit }) =>
      [...comments.values()]
        .filter((comment) => comment.post === id)
        .slice(skip, skip + limit)
        .map((comment) => ({ ...comment, author: { _id: comment.author, username: "member" }, email: "private@example.test" })),
    findCommentById: async (id) => {
      const comment = comments.get(String(id));
      return comment ? { _id: id, author: comment.author, post: comment.post } : null;
    },
    updateCommentByOwner: async ({ id, authorId: author, content }) => {
      const comment = comments.get(String(id));
      if (!comment || comment.author !== author) return null;
      Object.assign(comment, { content, updatedAt: "2026-12-02T09:01:00.000Z" });
      return { ...comment, author: { _id: author, username: "member" } };
    },
    deleteCommentByOwner: async ({ id, authorId: author }) => {
      const comment = comments.get(String(id));
      if (!comment || comment.author !== author) return null;
      comments.delete(String(id));
      return comment;
    },
  };
  const cache = { invalidate: async (key) => invalidated.push(key) };
  return { service: createCommentService({ repository, cache }), posts, comments, invalidated };
};

const member = { id: ownerId, role: "user", username: "member" };

test("create trims content, derives the author from the verified principal, updates count, and invalidates feed cache", async () => {
  const { service, posts, comments, invalidated } = createHarness();
  const result = await service.create(postId, member, { content: "  Hello community  " });

  assert.equal(result.statusCode, 201);
  assert.equal(result.payload.comment.content, "Hello community");
  assert.equal(result.payload.comment.author.username, "member");
  assert.equal(result.payload.commentCount, 1);
  assert.equal(comments.get(commentId).author, ownerId);
  assert.equal(posts.get(postId).commentCount, 1);
  assert.deepEqual(invalidated, ["public-posts"]);
});

test("create rejects guests, invalid IDs, forged fields, blank content, overlong content, and missing or removed posts", async () => {
  const { service, posts } = createHarness();
  assert.equal((await service.create(postId, null, { content: "Hi" })).statusCode, 401);
  assert.equal((await service.create("bad-id", member, { content: "Hi" })).statusCode, 400);
  assert.equal((await service.create(postId, member, { content: "Hi", author: otherId })).statusCode, 400);
  assert.equal((await service.create(postId, member, { content: "  " })).statusCode, 400);
  assert.equal((await service.create(postId, member, { content: "x".repeat(1001) })).statusCode, 400);
  assert.equal((await service.create("507f1f77bcf86cd799439099", member, { content: "Hi" })).statusCode, 404);
  posts.get(postId).moderationStatus = "removed";
  assert.equal((await service.create(postId, member, { content: "Hi" })).statusCode, 404);
});

test("list paginates and returns only public author fields", async () => {
  const { service, posts } = createHarness();
  await service.create(postId, member, { content: "One" });
  const result = await service.list(postId, { page: "1", limit: "1" });

  assert.equal(result.statusCode, 200);
  assert.equal(result.payload.totalItems, 1);
  assert.equal(result.payload.hasNextPage, false);
  assert.deepEqual(result.payload.items[0].author, { id: ownerId, username: "member" });
  assert.equal(Object.hasOwn(result.payload.items[0], "email"), false);
  assert.equal(Object.hasOwn(result.payload.items[0].author, "email"), false);
  assert.equal((await service.list("invalid", {})).statusCode, 400);
  assert.equal((await service.list(postId, { limit: "51" })).statusCode, 400);
  assert.equal((await service.list(postId, { page: "1e3" })).statusCode, 400);
  assert.equal((await service.list("507f1f77bcf86cd799439099", {})).statusCode, 404);
  posts.get(postId).moderationStatus = "removed";
  assert.equal((await service.list(postId, {})).statusCode, 404);
});

test("only the comment owner can edit and edits remain plain user content", async () => {
  const { service } = createHarness();
  await service.create(postId, member, { content: "Original" });
  const xssText = "<script>alert(1)</script>";
  const edited = await service.edit(commentId, member, { content: xssText });

  assert.equal(edited.statusCode, 200);
  assert.equal(edited.payload.comment.content, xssText);
  assert.equal((await service.edit(commentId, { ...member, id: otherId }, { content: "stolen" })).statusCode, 403);
  assert.equal((await service.edit(commentId, null, { content: "No session" })).statusCode, 401);
  assert.equal((await service.edit("bad-id", member, { content: "valid" })).statusCode, 400);
  assert.equal((await service.edit(commentId, member, { content: { $gt: "" } })).statusCode, 400);
  assert.equal((await service.edit(commentId, member, { content: " " })).statusCode, 400);
  assert.equal((await service.edit(commentId, member, { content: "x".repeat(1001) })).statusCode, 400);
  assert.equal((await service.edit("507f1f77bcf86cd799439099", member, { content: "valid" })).statusCode, 404);
});

test("only the comment owner can delete and deletion decrements the post count", async () => {
  const { service, posts, invalidated } = createHarness();
  await service.create(postId, member, { content: "Remove me" });
  assert.equal((await service.remove(commentId, { ...member, id: otherId })).statusCode, 403);
  assert.equal((await service.remove(commentId, null)).statusCode, 401);
  assert.equal((await service.remove("bad-id", member)).statusCode, 400);
  const removed = await service.remove(commentId, member);
  assert.equal(removed.statusCode, 200);
  assert.equal(removed.payload.commentCount, 0);
  assert.equal(posts.get(postId).commentCount, 0);
  assert.equal(invalidated.length, 2);
  assert.equal((await service.remove(commentId, member)).statusCode, 404);
});

test("comment creation rolls back the inserted comment when the count update fails", async () => {
  let rolledBackId;
  const repository = {
    findPostById: async () => ({ _id: postId, commentCount: 0, moderationStatus: "approved" }),
    createComment: async () => ({ _id: commentId, post: postId, author: ownerId, content: "Hi" }),
    adjustPostCommentCount: async () => { throw new Error("database unavailable"); },
    deleteCommentById: async (id) => { rolledBackId = id; },
  };
  const rollbackService = createCommentService({ repository, cache: { invalidate: async () => {} } });
  await assert.rejects(rollbackService.create(postId, member, { content: "Hi" }), /database unavailable/);
  assert.equal(rolledBackId, commentId);
});

test("pending projects do not accept new comments or expose their discussion", async () => {
  const { service, posts } = createHarness();
  posts.get(postId).moderationStatus = "pending";
  assert.equal((await service.list(postId)).statusCode, 404);
  assert.equal((await service.create(postId, member, { content: "Hello" })).statusCode, 404);
});
