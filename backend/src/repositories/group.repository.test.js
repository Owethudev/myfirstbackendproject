import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import mongoose from "mongoose";
import test from "node:test";
import { AuditLog } from "../models/auditlog.model.js";
import { GroupAccount } from "../models/groupAccount.model.js";
import { GroupMembership } from "../models/groupMembership.model.js";
import { Group } from "../models/group.model.js";
import { User } from "../models/user.model.js";
import { createGroupRepository } from "./group.repository.js";

const testUri = process.env.TEST_MONGODB_URI;
const getDatabaseName = (uri) => {
  const match = uri.match(/^mongodb(?:\+srv)?:\/\/[^/]+\/([^?]+)/);
  return match ? decodeURIComponent(match[1]) : "";
};

const hash = (value) => createHash("sha256").update(JSON.stringify(value)).digest("hex");

test("group provisioning is atomic, idempotent, audited, and owner-gated on the isolated replica set", {
  skip: !testUri,
}, async () => {
  assert.equal(getDatabaseName(testUri), "snpl_groups_test", "Refusing to use a non-test database.");

  try {
    await mongoose.connect(testUri, { serverSelectionTimeoutMS: 12000 });
  } catch (error) {
    throw new Error(`TEST_MONGODB_URI connection failed (${error?.name ?? "Error"}${error?.code ? `/${error.code}` : ""}).`);
  }

  const ownerIdSuffix = randomUUID().replace(/-/g, "").slice(0, 12);
  let owner;
  let ineligibleUser;
  const idempotencyKeys = [
    `group-test-${randomUUID()}`,
    `group-race-${randomUUID()}`,
    `group-fail-${randomUUID()}`,
    `group-audit-fail-${randomUUID()}`,
  ];

  try {
    await Promise.all([Group.init(), GroupAccount.init(), GroupMembership.init(), AuditLog.init(), User.init()]);
    owner = await User.create({
      username: `group_test_${ownerIdSuffix}`,
      email: `group_test_${ownerIdSuffix}@example.test`,
      password: "groups-test-password",
      verified: true,
      suspended: false,
    });
    ineligibleUser = await User.create({
      username: `group_pending_${ownerIdSuffix}`,
      email: `group_pending_${ownerIdSuffix}@example.test`,
      password: "groups-test-password",
      verified: false,
      suspended: false,
    });

    const repository = createGroupRepository();
    const groupPayload = {
      name: "Test Group",
      description: "Disposable integration fixture",
      category: "Testing",
      targetAmountCents: 200000,
      currency: "ZAR",
      maxMembers: 4,
    };
    const requestHash = hash(groupPayload);
    const command = {
      ownerId: owner._id,
      role: owner.role,
      group: groupPayload,
      accountName: "Test Group Group Account",
      idempotencyKey: idempotencyKeys[0],
      requestHash,
    };

    const created = await repository.createGroupWithProvisioning(command);
    assert.equal(created.kind, "created");
    assert.equal(created.group.owner.toString(), owner._id.toString());
    assert.equal(created.group.status, "ACTIVE");
    assert.equal(created.group.visibility, "PUBLIC");
    assert.equal(created.group.currentMemberCount, 1);
    assert.equal(created.account.balanceCents, 0);
    assert.equal(created.account.status, "ACTIVE");

    const membership = await GroupMembership.findOne({ group: created.group._id, user: owner._id }).lean();
    assert.equal(membership.status, "APPROVED");
    assert.equal(membership.isCurrent, true);

    const audit = await AuditLog.findOne({ action: "group.created", resourceId: created.group._id }).lean();
    assert.equal(audit.userId.toString(), owner._id.toString());
    assert.equal(audit.statusCode, 201);

    const replay = await repository.createGroupWithProvisioning(command);
    assert.equal(replay.kind, "replayed");
    assert.equal(replay.group._id.toString(), created.group._id.toString());
    assert.equal(await Group.countDocuments({ owner: owner._id, creationIdempotencyKey: idempotencyKeys[0] }), 1);
    assert.equal(await GroupAccount.countDocuments({ group: created.group._id }), 1);
    assert.equal(await AuditLog.countDocuments({ action: "group.created", resourceId: created.group._id }), 1);

    const conflictingReplay = await repository.createGroupWithProvisioning({
      ...command,
      requestHash: hash({ ...groupPayload, targetAmountCents: 250000 }),
    });
    assert.equal(conflictingReplay.kind, "conflict");

    const concurrentCommand = { ...command, idempotencyKey: idempotencyKeys[1] };
    const concurrentResults = await Promise.all([
      repository.createGroupWithProvisioning(concurrentCommand),
      repository.createGroupWithProvisioning(concurrentCommand),
    ]);
    assert.deepEqual(concurrentResults.map((result) => result.kind).sort(), ["created", "replayed"]);
    assert.equal(await Group.countDocuments({ owner: owner._id, creationIdempotencyKey: idempotencyKeys[1] }), 1);
    const concurrentGroup = await Group.findOne({ owner: owner._id, creationIdempotencyKey: idempotencyKeys[1] });
    assert.equal(await AuditLog.countDocuments({ action: "group.created", resourceId: concurrentGroup._id }), 1);

    const failingAccountModel = class {
      constructor() {}
      async save() {
        throw new Error("Injected account creation failure");
      }
    };
    const failingRepository = createGroupRepository({
      models: { Group, GroupAccount: failingAccountModel, GroupMembership, User },
      writeAuditEvent: async () => { throw new Error("Audit must not run after failed account provisioning"); },
    });
    await assert.rejects(
      failingRepository.createGroupWithProvisioning({
        ...command,
        idempotencyKey: idempotencyKeys[2],
      }),
      /Injected account creation failure/,
    );
    assert.equal(await Group.countDocuments({ owner: owner._id, creationIdempotencyKey: idempotencyKeys[2] }), 0);

    let failedAuditGroupId;
    const failingAuditRepository = createGroupRepository({
      writeAuditEvent: async (event) => {
        failedAuditGroupId = event.resourceId;
        throw new Error("Injected audit failure");
      },
    });
    await assert.rejects(
      failingAuditRepository.createGroupWithProvisioning({
        ...command,
        idempotencyKey: idempotencyKeys[3],
      }),
      /Injected audit failure/,
    );
    assert.equal(await Group.countDocuments({ owner: owner._id, creationIdempotencyKey: idempotencyKeys[3] }), 0);
    assert.equal(await GroupAccount.countDocuments({ group: failedAuditGroupId }), 0);
    assert.equal(await GroupMembership.countDocuments({ group: failedAuditGroupId }), 0);

    const ineligibleResult = await repository.createGroupWithProvisioning({
      ...command,
      ownerId: ineligibleUser._id,
      idempotencyKey: `group-ineligible-${randomUUID()}`,
    });
    assert.equal(ineligibleResult.kind, "ineligible");
  } finally {
    if (owner?._id) {
      const groupIds = await Group.distinct("_id", {
        owner: owner._id,
        creationIdempotencyKey: { $in: idempotencyKeys },
      });
      await AuditLog.deleteMany({ userId: owner._id, resourceId: { $in: groupIds }, action: "group.created" });
      await GroupMembership.deleteMany({ group: { $in: groupIds } });
      await GroupAccount.deleteMany({ group: { $in: groupIds } });
      await Group.deleteMany({ _id: { $in: groupIds }, owner: owner._id });
      await User.deleteOne({ _id: owner._id });
    }
    if (ineligibleUser?._id) await User.deleteOne({ _id: ineligibleUser._id });
    await mongoose.disconnect();
  }
});
