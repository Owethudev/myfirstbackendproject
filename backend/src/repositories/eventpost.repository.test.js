import assert from "node:assert/strict";
import test from "node:test";
import { EventPost } from "../models/eventpost.model.js";
import { deleteExpiredEventPosts } from "./eventpost.repository.js";

test("expired-event cleanup removes elapsed canonical dates and old legacy local dates", async (t) => {
  const originalDeleteMany = EventPost.deleteMany;
  let query;
  EventPost.deleteMany = async (value) => { query = value; return { deletedCount: 2 }; };
  t.after(() => { EventPost.deleteMany = originalDeleteMany; });

  const now = new Date("2026-12-04T12:00:00.000Z");
  const result = await deleteExpiredEventPosts(now);

  assert.equal(result.deletedCount, 2);
  assert.deepEqual(query.$or[0], { eventAt: { $lte: now } });
  assert.equal(query.$or[1].eventAt.$exists, false);
  assert.equal(query.$or[1].time.$type, "string");
  assert.equal(query.$or[1].time.$lte, "2026-12-04T14:00");
  assert.equal(query.$or[1].time.$regex.test("2026-12-04T13:30"), true);
});
