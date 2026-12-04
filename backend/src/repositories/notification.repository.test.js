import assert from "node:assert/strict";
import test from "node:test";
import { Notification } from "../models/notification.model.js";
import { markAllRead } from "./notification.repository.js";

test("mark all notifications read only updates unread rows for the recipient", async () => {
  const originalUpdateMany = Notification.updateMany;
  const calls = [];
  try {
    Notification.updateMany = async (...args) => { calls.push(args); return { modifiedCount: 2 }; };
    const recipientId = "507f1f77bcf86cd799439012";
    const result = await markAllRead({ recipientId });
    assert.equal(result.modifiedCount, 2);
    assert.deepEqual(calls[0][0], { recipient: recipientId, readAt: null });
    assert.deepEqual(calls[0][1].$set.readAt instanceof Date, true);
  } finally {
    Notification.updateMany = originalUpdateMany;
  }
});
