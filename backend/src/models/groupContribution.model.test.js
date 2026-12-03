import assert from "node:assert/strict";
import mongoose from "mongoose";
import test from "node:test";
import { GroupContribution, GROUP_CONTRIBUTION_MODES, GROUP_CONTRIBUTION_STATUSES } from "./groupContribution.model.js";

test("mock contributions require positive whole cents and default to simulated ZAR completion", async () => {
  const contribution = new GroupContribution({ group: new mongoose.Types.ObjectId(), user: new mongoose.Types.ObjectId(), idempotencyKey: "contribution-001", amountCents: 1250 });
  assert.equal(contribution.currency, "ZAR");
  assert.equal(contribution.status, "COMPLETED");
  assert.equal(contribution.mode, "MOCK");
  await contribution.validate();

  const invalidAmount = new GroupContribution({ group: contribution.group, user: contribution.user, idempotencyKey: "contribution-002", amountCents: 1.5 });
  await assert.rejects(invalidAmount.validate(), (error) => Boolean(error.errors.amountCents));
});

test("contribution schema prevents duplicate retries and stores no payment credentials", () => {
  const indexes = GroupContribution.schema.indexes();
  assert.ok(indexes.some(([keys, options]) => keys.group === 1 && keys.user === 1 && keys.idempotencyKey === 1 && options.unique));
  for (const field of ["cardNumber", "cvv", "bankAccount", "paystackReference", "paymentToken"]) {
    assert.equal(GroupContribution.schema.path(field), undefined);
  }
  assert.deepEqual(GROUP_CONTRIBUTION_STATUSES, ["COMPLETED"]);
  assert.deepEqual(GROUP_CONTRIBUTION_MODES, ["MOCK"]);
});
