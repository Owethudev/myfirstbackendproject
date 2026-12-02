import assert from "node:assert/strict";
import test from "node:test";
import { Comment } from "../models/comment.model.js";
import { Post } from "../models/post.model.js";
import {
  adjustPostCommentCount,
  deleteCommentsForPost,
  findCommentsByPost,
} from "./comment.repository.js";

test("comment list query scopes to one post, sorts newest first, and bounds its page", async () => {
  const originalFind = Comment.find;
  const calls = [];
  const query = {
    sort(value) { calls.push(["sort", value]); return this; },
    skip(value) { calls.push(["skip", value]); return this; },
    limit(value) { calls.push(["limit", value]); return this; },
    populate(value) { calls.push(["populate", value]); return this; },
    lean() { calls.push(["lean"]); return Promise.resolve([]); },
  };
  Comment.find = (filter) => { calls.push(["find", filter]); return query; };

  try {
    await findCommentsByPost({ postId: "507f1f77bcf86cd799439011", skip: 20, limit: 20 });
    assert.deepEqual(calls[0], ["find", { post: "507f1f77bcf86cd799439011" }]);
    assert.deepEqual(calls[1], ["sort", { createdAt: -1, _id: -1 }]);
    assert.deepEqual(calls[2], ["skip", 20]);
    assert.deepEqual(calls[3], ["limit", 20]);
    assert.deepEqual(calls[4], ["populate", { path: "author", select: "username" }]);
  } finally {
    Comment.find = originalFind;
  }
});

test("post deletion removes its comments and comment writes update the denormalized count", async () => {
  const originalDeleteMany = Comment.deleteMany;
  const originalFindByIdAndUpdate = Post.findByIdAndUpdate;
  let deletedFilter;
  let updateCall;
  Comment.deleteMany = async (filter) => { deletedFilter = filter; return { deletedCount: 3 }; };
  Post.findByIdAndUpdate = (...args) => {
    updateCall = args;
    return { lean: async () => ({ commentCount: 4 }) };
  };

  try {
    await deleteCommentsForPost("507f1f77bcf86cd799439011");
    const updated = await adjustPostCommentCount("507f1f77bcf86cd799439011", 1);
    assert.deepEqual(deletedFilter, { post: "507f1f77bcf86cd799439011" });
    assert.deepEqual(updateCall, [
      "507f1f77bcf86cd799439011",
      { $inc: { commentCount: 1 } },
      { new: true, projection: "commentCount" },
    ]);
    assert.deepEqual(updated, { commentCount: 4 });
  } finally {
    Comment.deleteMany = originalDeleteMany;
    Post.findByIdAndUpdate = originalFindByIdAndUpdate;
  }
});
