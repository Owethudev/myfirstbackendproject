import assert from "node:assert/strict";
import express from "express";
import test from "node:test";
import { commentWriteLimiter } from "../middleware/rateLimiter.middleware.js";
import { createCommentRouter } from "./comment.route.js";

const startServer = async (service, principal) => {
  const app = express();
  app.use(express.json());
  app.use((req, res, next) => {
    req.user = principal;
    next();
  });
  app.use("/api/v1", createCommentRouter(service));
  const server = app.listen(0);
  await new Promise((resolve) => server.once("listening", resolve));
  const address = server.address();
  assert.ok(address && typeof address === "object");
  return {
    request: (path, init) => fetch(`http://127.0.0.1:${address.port}${path}`, init),
    close: () => new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve())),
  };
};

const json = (method, body) => ({
  method,
  headers: { "Content-Type": "application/json" },
  ...(body === undefined ? {} : { body: JSON.stringify(body) }),
});

test("comment write routes enforce their per-IP rate limit", async () => {
  let writes = 0;
  const service = {
    list: async () => ({ statusCode: 200, payload: { items: [] } }),
    create: async () => { writes += 1; return { statusCode: 201, payload: { success: true } }; },
    edit: async () => ({ statusCode: 200, payload: { success: true } }),
    remove: async () => ({ statusCode: 200, payload: { success: true } }),
  };
  const server = await startServer(service, { id: "507f1f77bcf86cd799439012", role: "user" });

  try {
    const statuses = [];
    for (let index = 0; index < 21; index += 1) {
      const response = await server.request(
        "/api/v1/posts/507f1f77bcf86cd799439011/comments",
        json("POST", { content: "Rate limit test" }),
      );
      statuses.push(response.status);
    }
    assert.equal(statuses.filter((status) => status === 201).length, 20);
    assert.equal(statuses.at(-1), 429);
    assert.equal(writes, 20);
  } finally {
    await server.close();
    commentWriteLimiter.resetKey("127.0.0.1");
  }
});

test("comment API exposes the documented paginated read and protected write routes", async () => {
  const calls = [];
  const service = {
    list: async (...args) => { calls.push(["list", ...args]); return { statusCode: 200, payload: { items: [], currentPage: 2 } }; },
    create: async (...args) => { calls.push(["create", ...args]); return { statusCode: 201, payload: { success: true } }; },
    edit: async (...args) => { calls.push(["edit", ...args]); return { statusCode: 200, payload: { success: true } }; },
    remove: async (...args) => { calls.push(["remove", ...args]); return { statusCode: 200, payload: { success: true } }; },
  };
  const principal = { id: "507f1f77bcf86cd799439012", role: "user", username: "member" };
  const server = await startServer(service, principal);

  try {
    const read = await server.request("/api/v1/posts/507f1f77bcf86cd799439011/comments?page=2&limit=5");
    assert.equal(read.status, 200);
    assert.equal(calls[0][0], "list");
    assert.equal(calls[0][1], "507f1f77bcf86cd799439011");
    assert.deepEqual({ ...calls[0][2] }, { page: "2", limit: "5" });

    assert.equal((await server.request("/api/v1/posts/507f1f77bcf86cd799439011/comments", json("POST", { content: "Hello" }))).status, 201);
    assert.equal((await server.request("/api/v1/comments/507f1f77bcf86cd799439014", json("PATCH", { content: "Updated" }))).status, 200);
    assert.equal((await server.request("/api/v1/comments/507f1f77bcf86cd799439014", json("DELETE"))).status, 200);
    assert.deepEqual(calls.slice(1).map(([name]) => name), ["create", "edit", "remove"]);
    assert.equal(calls[1][2].id, principal.id);
    assert.deepEqual(calls[1][3], { content: "Hello" });
  } finally {
    await server.close();
  }
});

test("write routes reject unauthenticated users before invoking the service", async () => {
  let writes = 0;
  const service = {
    list: async () => ({ statusCode: 200, payload: { items: [] } }),
    create: async () => { writes += 1; return { statusCode: 201, payload: {} }; },
    edit: async () => { writes += 1; return { statusCode: 200, payload: {} }; },
    remove: async () => { writes += 1; return { statusCode: 200, payload: {} }; },
  };
  const server = await startServer(service, null);

  try {
    for (const [path, init] of [
      ["/api/v1/posts/507f1f77bcf86cd799439011/comments", json("POST", { content: "Hi" })],
      ["/api/v1/comments/507f1f77bcf86cd799439014", json("PATCH", { content: "Hi" })],
      ["/api/v1/comments/507f1f77bcf86cd799439014", json("DELETE")],
    ]) {
      const response = await server.request(path, init);
      assert.equal(response.status, 401);
    }
    assert.equal(writes, 0);
  } finally {
    await server.close();
  }
});
