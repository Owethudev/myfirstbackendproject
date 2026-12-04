import assert from "node:assert/strict";
import mongoose from "mongoose";
import test from "node:test";
import { GroupContribution, GROUP_CONTRIBUTION_MODES, GROUP_CONTRIBUTION_STATUSES } from "./groupContribution.model.js";

test("legacy mock and Paystack test contributions require positive whole cents in ZAR", async () => {
  const contribution = new GroupContribution({ group: new mongoose.Types.ObjectId(), user: new mongoose.Types.ObjectId(), idempotencyKey: "contribution-001", amountCents: 1250 });
  assert.equal(contribution.currency, "ZAR");
  assert.equal(contribution.status, "COMPLETED");
  assert.equal(contribution.mode, "MOCK");
  await contribution.validate();

  const invalidAmount = new GroupContribution({ group: contribution.group, user: contribution.user, idempotencyKey: "contribution-002", amountCents: 1.5 });
  await assert.rejects(invalidAmount.validate(), (error) => Boolean(error.errors.amountCents));
});

test("contribution schema prevents duplicate retries, stores safe test references, and no payment credentials", () => {
  const indexes = GroupContribution.schema.indexes();
  assert.ok(indexes.some(([keys, options]) => keys.group === 1 && keys.user === 1 && keys.idempotencyKey === 1 && options.unique));
  for (const field of ["cardNumber", "cvv", "bankAccount", "paymentToken"]) {
    assert.equal(GroupContribution.schema.path(field), undefined);
  }
  assert.equal(GroupContribution.schema.path("paymentReference").options.select, false);
  assert.ok(indexes.some(([keys, options]) => keys.paymentReference === 1 && options.unique));
  assert.deepEqual(GROUP_CONTRIBUTION_STATUSES, ["PENDING", "COMPLETED", "FAILED", "REFUND_PENDING", "REFUNDED", "REFUND_FAILED"]);
  assert.equal(GroupContribution.schema.path("refundReference").options.select, false);
  assert.deepEqual(GROUP_CONTRIBUTION_MODES, ["MOCK", "PAYSTACK_TEST"]);
});
