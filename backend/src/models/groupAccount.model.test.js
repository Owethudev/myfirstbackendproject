import assert from "node:assert/strict";
import mongoose from "mongoose";
import test from "node:test";
import { GroupAccount, GROUP_ACCOUNT_STATUSES } from "./groupAccount.model.js";

const validAccount = (overrides = {}) => new GroupAccount({
  group: new mongoose.Types.ObjectId(),
  accountName: "Community Trip Group Account",
  ...overrides,
});

const getValidationErrors = async (document) => {
  try {
    await document.validate();
    return {};
  } catch (error) {
    return error.errors;
  }
};

test("virtual group accounts start at zero cents in ZAR and provisioning state", async () => {
  const account = validAccount();

  assert.equal(account.currency, "ZAR");
  assert.equal(account.balanceCents, 0);
  assert.equal(account.status, "PROVISIONING");
  assert.match(account.accountReference, /^[0-9a-f-]{36}$/i);
  await account.validate();
  assert.equal(GroupAccount.schema.options.timestamps, true);
});

test("group accounts require a group and name and reject invalid balances", async () => {
  const errors = await getValidationErrors(new GroupAccount());
  assert.ok(errors.group);
  assert.ok(errors.accountName);

  assert.ok((await getValidationErrors(validAccount({ balanceCents: -1 }))).balanceCents);
  assert.ok((await getValidationErrors(validAccount({ balanceCents: 4.25 }))).balanceCents);
  assert.ok((await getValidationErrors(validAccount({ currency: "USD" }))).currency);
  assert.ok((await getValidationErrors(validAccount({ status: "PAID" }))).status);
});

test("account indexes enforce one account per group and unique account references", () => {
  const indexes = GroupAccount.schema.indexes();
  assert.ok(indexes.some(([keys, options]) => keys.group === 1 && options.unique));
  assert.ok(indexes.some(([keys, options]) => keys.accountReference === 1 && options.unique));
});

test("virtual account schema contains no bank, payment, or ledger fields", () => {
  for (const field of ["bankAccount", "accountNumber", "paystackAccountId", "paymentIntent", "ledger"]) {
    assert.equal(GroupAccount.schema.path(field), undefined);
  }
});

test("account lifecycle states remain limited to provisioning and internal account states", () => {
  assert.deepEqual(GROUP_ACCOUNT_STATUSES, ["PROVISIONING", "ACTIVE", "SUSPENDED", "CLOSED"]);
});
