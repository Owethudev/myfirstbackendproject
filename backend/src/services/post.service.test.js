import assert from "node:assert/strict";
import test from "node:test";
import { cacheService } from "./cache.service.js";
import { getPosts } from "./post.service.js";

test("public feed returns display fields only, even when the cache contains internal fields", async (t) => {
  const publicPost = {
    _id: "post-id",
    name: "Community project",
    description: "Description",
    portfolio: "https://portfolio.example",
    author: "member",
    commentCount: 2,
    createdAt: "2026-12-01T00:00:00.000Z",
    updatedAt: "2026-12-02T00:00:00.000Z",
  };
  t.mock.method(cacheService, "getOrLoad", async (_namespace, key) => {
    assert.equal(key.startsWith("visibility-v2:"), true);
    return {
      items: [{
        ...publicPost,
        reported: true,
        reportReason: "Internal review notes",
        moderationStatus: "approved",
        extraInternalField: "not part of the public contract",
      }],
      totalItems: 1,
    };
  });

  const result = await getPosts({ page: "1", limit: "12" });
  assert.equal(result.statusCode, 200);
  assert.equal(result.payload.totalItems, 1);
  assert.deepEqual(result.payload.items, [publicPost]);
});
