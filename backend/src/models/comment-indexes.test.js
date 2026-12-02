import assert from "node:assert/strict";
import test from "node:test";
import { Comment } from "./comment.model.js";
import { Post } from "./post.model.js";

test("comment indexes support chronological post pagination and author history", () => {
  const indexes = Comment.schema.indexes().map(([keys]) => keys);
  assert.ok(indexes.some((keys) => keys.post === 1 && keys.createdAt === -1 && keys._id === -1));
  assert.ok(indexes.some((keys) => keys.author === 1 && keys.createdAt === -1));
});

test("posts expose a nonnegative denormalized comment count for feed cards", () => {
  const path = Post.schema.path("commentCount");
  assert.equal(path.defaultValue, 0);
  assert.equal(path.options.min, 0);
});
