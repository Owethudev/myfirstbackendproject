import assert from "node:assert/strict";
import mongoose from "mongoose";
import test from "node:test";
import {
  GroupMembership,
  GROUP_MEMBERSHIP_STATUSES,
} from "./groupMembership.model.js";

const validMembership = (overrides = {}) => new GroupMembership({
  group: new mongoose.Types.ObjectId(),
  user: new mongoose.Types.ObjectId(),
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

test("membership requests default to PENDING and approved-member records can be represented", async () => {
  const membership = validMembership();
  assert.equal(membership.status, "PENDING");
  assert.equal(membership.isCurrent, true);
  await membership.validate();

  const approved = validMembership({ status: "APPROVED" });
  await approved.validate();
  assert.equal(approved.isCurrent, true);
});

test("rejected requests are historical and a resubmission can use a new current record", async () => {
  const rejected = validMembership({ status: "REJECTED" });
  await rejected.validate();
  assert.equal(rejected.isCurrent, false);

  const resubmitted = validMembership();
  await resubmitted.validate();
  assert.equal(resubmitted.isCurrent, true);
  assert.notEqual(String(rejected._id), String(resubmitted._id));
});

test("membership records require group and user references and a valid state", async () => {
  const errors = await getValidationErrors(new GroupMembership());
  assert.ok(errors.group);
  assert.ok(errors.user);
  assert.ok((await getValidationErrors(validMembership({ status: "INVITED" }))).status);
});

test("membership indexes prevent duplicate current membership and support owner/member queries", () => {
  const indexes = GroupMembership.schema.indexes();
  assert.ok(indexes.some(([keys, options]) =>
    keys.group === 1 &&
    keys.user === 1 &&
    options.unique &&
    options.partialFilterExpression?.isCurrent === true,
  ));
  assert.ok(indexes.some(([keys]) => keys.group === 1 && keys.status === 1 && keys.createdAt === -1));
  assert.ok(indexes.some(([keys]) => keys.user === 1 && keys.createdAt === -1));
  assert.deepEqual(GROUP_MEMBERSHIP_STATUSES, ["PENDING", "APPROVED", "REJECTED"]);
});
