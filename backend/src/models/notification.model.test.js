import assert from "node:assert/strict";
import mongoose from "mongoose";
import test from "node:test";
import { Notification, NOTIFICATION_TYPES } from "./notification.model.js";

test("notifications store a recipient, group context, and read timestamp without private contact fields", async () => {
  const notification = new Notification({
    recipient: new mongoose.Types.ObjectId(),
    actor: new mongoose.Types.ObjectId(),
    type: "GROUP_INVITATION",
    title: "Group invitation",
    message: "An SNPL member invited you.",
    group: new mongoose.Types.ObjectId(),
    invitation: new mongoose.Types.ObjectId(),
  });
  await notification.validate();
  assert.equal(notification.readAt, null);
  for (const field of ["email", "phone", "token", "payload"]) assert.equal(Notification.schema.path(field), undefined);
  assert.deepEqual(NOTIFICATION_TYPES, ["GROUP_INVITATION", "GROUP_MEMBERSHIP_REQUEST", "GROUP_DELETION_CONSENT", "GROUP_DELETION_UPDATE", "GROUP_REIMBURSEMENT_COMPLETE"]);
});

test("notifications index recipients and prevent duplicate invite notices", () => {
  const indexes = Notification.schema.indexes();
  assert.ok(indexes.some(([keys]) => keys.recipient === 1 && keys.createdAt === -1));
  assert.ok(indexes.some(([keys, options]) => keys.recipient === 1 && keys.invitation === 1 && options.unique));
  assert.ok(indexes.some(([keys, options]) => keys.recipient === 1 && keys.groupDeletionRequest === 1 && options.unique));
});
