import assert from "node:assert/strict";
import mongoose from "mongoose";
import test from "node:test";
import { Group, GROUP_STATUSES, GROUP_VISIBILITIES } from "./group.model.js";

const validGroup = (overrides = {}) => new Group({
  name: "Community Trip",
  category: "Subscriptions",
  owner: new mongoose.Types.ObjectId(),
  targetAmountCents: 125000,
  maxMembers: 12,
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

test("groups default to ZAR, public discovery, provisioning, and the owner as first member", async () => {
  const group = validGroup();

  assert.equal(group.currency, "ZAR");
  assert.equal(group.visibility, "PUBLIC");
  assert.equal(group.status, "PROVISIONING");
  assert.equal(group.currentMemberCount, 1);
  assert.match(group.groupReference, /^[0-9a-f-]{36}$/i);
  await group.validate();
  assert.equal(Group.schema.options.timestamps, true);
});

test("groups require an owner, name, positive integer-cent target, and valid capacity", async () => {
  const missingFields = new Group();
  const errors = await getValidationErrors(missingFields);
  assert.ok(errors.name);
  assert.ok(errors.owner);
  assert.ok(errors.targetAmountCents);
  assert.ok(errors.maxMembers);
  assert.ok(errors.category);

  assert.ok((await getValidationErrors(validGroup({ targetAmountCents: 10.5 }))).targetAmountCents);
  assert.ok((await getValidationErrors(validGroup({ targetAmountCents: 0 }))).targetAmountCents);
  assert.ok((await getValidationErrors(validGroup({ maxMembers: 0 }))).maxMembers);
  assert.ok((await getValidationErrors(validGroup({ maxMembers: 2, currentMemberCount: 3 }))).currentMemberCount);
});

test("group schema constrains discoverability and lifecycle states", async () => {
  assert.deepEqual(GROUP_VISIBILITIES, ["PUBLIC"]);
  assert.ok(GROUP_STATUSES.includes("ACTIVE"));
  assert.ok((await getValidationErrors(validGroup({ visibility: "PRIVATE" }))).visibility);
  assert.ok((await getValidationErrors(validGroup({ status: "UNKNOWN" }))).status);
});

test("group indexes support unique references, public discovery, and owner listings", () => {
  const indexes = Group.schema.indexes();
  assert.ok(indexes.some(([keys, options]) => keys.groupReference === 1 && options.unique));
  assert.ok(indexes.some(([keys]) => keys.visibility === 1 && keys.status === 1 && keys.createdAt === -1));
  assert.ok(indexes.some(([keys]) => keys.visibility === 1 && keys.status === 1 && keys.category === 1 && keys.createdAt === -1));
  assert.ok(indexes.some(([keys]) => keys.owner === 1 && keys.createdAt === -1));
  assert.ok(indexes.some(([keys, options]) =>
    keys.owner === 1 &&
    keys.creationIdempotencyKey === 1 &&
    options.unique &&
    options.partialFilterExpression?.creationIdempotencyKey?.$type === "string",
  ));
});

test("group schema does not store account credentials or payment provider data", () => {
  for (const field of ["password", "bankAccount", "accountNumber", "paystackKey", "paymentCredentials"]) {
    assert.equal(Group.schema.path(field), undefined);
  }
});
