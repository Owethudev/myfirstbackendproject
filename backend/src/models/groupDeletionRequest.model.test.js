import assert from "node:assert/strict";
import mongoose from "mongoose";
import test from "node:test";
import { GroupDeletionRequest, GROUP_DELETION_STATUSES } from "./groupDeletionRequest.model.js";

test("group deletion requests represent member decisions and per-contribution refund state", async () => {
  const owner = new mongoose.Types.ObjectId();
  const member = new mongoose.Types.ObjectId();
  const request = new GroupDeletionRequest({
    group: new mongoose.Types.ObjectId(),
    groupName: "AI tools",
    owner,
    totalAmountCents: 2500,
    memberVotes: [
      { user: owner, username: "owner", contributionAmountCents: 0, status: "ACCEPTED", receiptEmailStatus: "SENT" },
      { user: member, username: "member", contributionAmountCents: 2500, status: "PENDING" },
    ],
    contributionRefunds: [{
      contribution: new mongoose.Types.ObjectId(), user: member, amountCents: 2500, mode: "PAYSTACK_TEST",
      paymentReference: "snpl-payment-reference-1", refundReference: "snpl-rf-contribution-1-1", status: "NOT_STARTED",
    }],
  });
  await request.validate();
  assert.equal(request.status, "CONSENT_PENDING");
  assert.equal(request.memberVotes[1].receiptEmailStatus, "PENDING");
  assert.equal(request.contributionRefunds[0].status, "NOT_STARTED");
  assert.equal(request.contributionRefunds[0].paymentReference, "snpl-payment-reference-1");
  assert.deepEqual(GROUP_DELETION_STATUSES, ["CONSENT_PENDING", "CONSENT_DECLINED", "REFUNDING", "REFUND_FAILED", "COMPLETED"]);
});

test("group deletion requests are unique per group and keep provider references private", () => {
  const indexes = GroupDeletionRequest.schema.indexes();
  assert.ok(indexes.some(([keys, options]) => keys.group === 1 && options.unique));
  assert.equal(GroupDeletionRequest.schema.path("contributionRefunds").schema.path("paymentReference").options.select, false);
});
