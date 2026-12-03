import assert from "node:assert/strict";
import mongoose from "mongoose";
import test from "node:test";
import { GroupInvitation, GROUP_INVITATION_EMAIL_STATUSES, GROUP_INVITATION_STATUSES } from "./groupInvitation.model.js";

test("group invitations default to pending with an expiring hashed bearer token", async () => {
  const invitation = new GroupInvitation({
    group: new mongoose.Types.ObjectId(),
    inviter: new mongoose.Types.ObjectId(),
    invitee: new mongoose.Types.ObjectId(),
    tokenHash: "a".repeat(64),
    tokenExpiresAt: new Date(Date.now() + 60_000),
  });
  assert.equal(invitation.status, "PENDING");
  assert.equal(invitation.emailStatus, "PENDING");
  await invitation.validate();
  assert.equal(GroupInvitation.schema.path("tokenHash").options.select, false);
});

test("invitation indexes prevent duplicate pending invites and support expiry checks", () => {
  const indexes = GroupInvitation.schema.indexes();
  assert.ok(indexes.some(([keys, options]) => keys.group === 1 && keys.invitee === 1 && options.unique && options.partialFilterExpression.status === "PENDING"));
  assert.ok(indexes.some(([keys, options]) => keys.tokenHash === 1 && options.unique));
  assert.deepEqual(GROUP_INVITATION_STATUSES, ["PENDING", "ACCEPTED", "REJECTED", "EXPIRED"]);
  assert.deepEqual(GROUP_INVITATION_EMAIL_STATUSES, ["PENDING", "SENT", "FAILED"]);
});
