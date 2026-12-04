import assert from "node:assert/strict";
import test from "node:test";
import { EventPost } from "../models/eventpost.model.js";
import { cacheService } from "./cache.service.js";
import { cleanupExpiredEventPosts, createEventPost } from "./eventpost.service.js";

test("event creation stores its validated absolute expiration time", async (t) => {
  const originalCreate = EventPost.create;
  const originalInvalidate = cacheService.invalidate;
  let createdPayload;
  EventPost.create = async (payload) => { createdPayload = payload; return payload; };
  cacheService.invalidate = async () => {};
  t.after(() => {
    EventPost.create = originalCreate;
    cacheService.invalidate = originalInvalidate;
  });

  const result = await createEventPost(
    { id: "user-1", username: "event_host", role: "user" },
    { name: "Dev Meetup", location: "Online", theme: "AI tools", time: "2026-12-04T12:00", eventAt: "2026-12-04T10:00:00.000Z" },
  );

  assert.equal(result.statusCode, 201);
  assert.equal(createdPayload.eventAt.toISOString(), "2026-12-04T10:00:00.000Z");
  assert.equal(createdPayload.time, "2026-12-04T12:00");
});

test("event creation rejects unparseable dates", async () => {
  const result = await createEventPost(
    { id: "user-1", username: "event_host", role: "user" },
    { name: "Dev Meetup", location: "Online", theme: "AI tools", time: "not-a-date" },
  );

  assert.equal(result.statusCode, 400);
  assert.match(result.payload.message, /valid event date and time/i);
});

test("expired-event cleanup invalidates the public-events cache only after deletions", async (t) => {
  const originalDeleteMany = EventPost.deleteMany;
  const originalInvalidate = cacheService.invalidate;
  const invalidated = [];
  EventPost.deleteMany = async () => ({ deletedCount: 3 });
  cacheService.invalidate = async (resource) => { invalidated.push(resource); };
  t.after(() => {
    EventPost.deleteMany = originalDeleteMany;
    cacheService.invalidate = originalInvalidate;
  });

  assert.equal(await cleanupExpiredEventPosts(new Date("2026-12-04T12:00:00Z")), 3);
  assert.deepEqual(invalidated, ["public-events"]);
});
