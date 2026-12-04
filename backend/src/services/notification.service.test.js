import assert from "node:assert/strict";
import mongoose from "mongoose";
import test from "node:test";
import { createNotificationService } from "./notification.service.js";

const userId = new mongoose.Types.ObjectId().toString();

test("notification list requires an authenticated user and returns safe group invitation details", async () => {
  const calls = [];
  const invitationId = new mongoose.Types.ObjectId();
  const service = createNotificationService({ repository: {
    listForRecipient: async (input) => {
      calls.push(input);
      return {
        unreadCount: 1,
        items: [{
          _id: new mongoose.Types.ObjectId(),
          type: "GROUP_INVITATION",
          title: "Group invitation",
          message: "You were invited.",
          group: { _id: new mongoose.Types.ObjectId(), name: "Walk club", owner: "private" },
          invitation: { _id: invitationId, status: "PENDING" },
          readAt: null,
          createdAt: new Date("2026-12-03T10:00:00Z"),
          email: "private@example.test",
        }],
      };
    },
  } });

  assert.equal((await service.list(null)).statusCode, 401);
  const result = await service.list({ id: userId, role: "user" });
  assert.equal(result.statusCode, 200);
  assert.deepEqual(calls, [{ recipientId: userId, limit: 30 }]);
  assert.equal(result.payload.unreadCount, 1);
  assert.equal(result.payload.data[0].group.name, "Walk club");
  assert.equal(result.payload.data[0].invitationId, String(invitationId));
  assert.equal(Object.hasOwn(result.payload.data[0], "email"), false);
});

test("notification list hides invitation actions after an invitation was accepted or declined", async () => {
  const acceptedId = new mongoose.Types.ObjectId();
  const rejectedId = new mongoose.Types.ObjectId();
  const service = createNotificationService({ repository: {
    listForRecipient: async () => ({
      unreadCount: 0,
      items: [
        { _id: new mongoose.Types.ObjectId(), type: "GROUP_INVITATION", title: "Accepted", message: "Joined", invitation: { _id: acceptedId, status: "ACCEPTED" }, readAt: new Date(), createdAt: new Date() },
        { _id: new mongoose.Types.ObjectId(), type: "GROUP_INVITATION", title: "Declined", message: "Declined", invitation: { _id: rejectedId, status: "REJECTED" }, readAt: new Date(), createdAt: new Date() },
      ],
    }),
  } });

  const result = await service.list({ id: userId, role: "user" });
  assert.deepEqual(result.payload.data.map(({ invitationId }) => invitationId), [null, null]);
});

test("mark read validates the session and notification ID and scopes writes to the recipient", async () => {
  const calls = [];
  const service = createNotificationService({ repository: {
    markRead: async (input) => { calls.push(input); return { _id: input.notificationId, readAt: new Date() }; },
  } });
  const notificationId = new mongoose.Types.ObjectId().toString();
  assert.equal((await service.markRead(null, notificationId)).statusCode, 401);
  assert.equal((await service.markRead({ id: userId, role: "user" }, "bad-id")).statusCode, 400);
  assert.equal((await service.markRead({ id: userId, role: "user" }, notificationId)).statusCode, 200);
  assert.deepEqual(calls, [{ notificationId, recipientId: userId }]);
});

test("mark all read validates the session and scopes the update to the authenticated recipient", async () => {
  const calls = [];
  const service = createNotificationService({ repository: {
    markAllRead: async (input) => { calls.push(input); return { modifiedCount: 3 }; },
  } });
  assert.equal((await service.markAllRead(null)).statusCode, 401);
  const result = await service.markAllRead({ id: userId, role: "user" });
  assert.equal(result.statusCode, 200);
  assert.equal(result.payload.data.markedCount, 3);
  assert.deepEqual(calls, [{ recipientId: userId }]);
});
