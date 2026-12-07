import assert from "node:assert/strict";
import { once } from "node:events";
import test from "node:test";
import express from "express";
import { createBookmarkRouter } from "./bookmark.route.js";

test("signed-out bookmark requests are rejected without invoking storage and cannot be cached", async () => {
  let calls = 0;
  const rejectUnexpectedCall = () => { calls++; };
  const service = Object.fromEntries(["list", "statuses", "save", "remove"].map((method) => [method, rejectUnexpectedCall]));
  const app = express();
  app.use("/api/v1/bookmarks", createBookmarkRouter(service));
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  try {
    const bookmarkUrl = `http://127.0.0.1:${server.address().port}/api/v1/bookmarks`;
    for (const [method, path] of [["GET", ""], ["GET", "/status"], ["POST", "/project"], ["DELETE", "/project"]]) {
      const res = await fetch(bookmarkUrl + path, { method });
      assert.equal(res.status, 401);
      assert.match(res.headers.get("cache-control"), /no-store/);
      await res.text();
    }
    assert.equal(calls, 0);
  } finally {
    server.close();
    await once(server, "close");
  }
});
