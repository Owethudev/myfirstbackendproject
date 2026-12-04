import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import mongoose from "mongoose";
import test from "node:test";
import { AuditLog } from "../models/auditlog.model.js";
import { GroupAccount } from "../models/groupAccount.model.js";
import { GroupContribution } from "../models/groupContribution.model.js";
import { GroupDeletionRequest } from "../models/groupDeletionRequest.model.js";
import { GroupInvitation } from "../models/groupInvitation.model.js";
import { GroupMembership } from "../models/groupMembership.model.js";
import { Group } from "../models/group.model.js";
import { Notification } from "../models/notification.model.js";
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

test("accepting an invitation immediately joins once and enforces capacity on the isolated replica set", {
  skip: !testUri,
}, async () => {
  assert.equal(getDatabaseName(testUri), "snpl_groups_test", "Refusing to use a non-test database.");
  try {
    await mongoose.connect(testUri, { serverSelectionTimeoutMS: 12000 });
  } catch (error) {
    throw new Error(`TEST_MONGODB_URI connection failed (${error?.name ?? "Error"}${error?.code ? `/${error.code}` : ""}).`);
  }

  const suffix = randomUUID().replace(/-/g, "").slice(0, 12);
  const users = [];
  let group;
  try {
    await Promise.all([Group.init(), GroupInvitation.init(), GroupMembership.init(), Notification.init(), AuditLog.init(), User.init()]);
    const owner = await User.create({ username: `invite_owner_${suffix}`, email: `invite_owner_${suffix}@example.test`, password: "invite-test-password", verified: true, suspended: false });
    const invitee = await User.create({ username: `invite_user_${suffix}`, email: `invite_user_${suffix}@example.test`, password: "invite-test-password", verified: true, suspended: false });
    const overflowInvitee = await User.create({ username: `invite_overflow_${suffix}`, email: `invite_overflow_${suffix}@example.test`, password: "invite-test-password", verified: true, suspended: false });
    users.push(owner, invitee, overflowInvitee);
    group = await Group.create({ name: "Invitation test group", description: "", category: "Testing", owner: owner._id, targetAmountCents: 10000, maxMembers: 2, currentMemberCount: 1, visibility: "PUBLIC", status: "ACTIVE" });
    await GroupMembership.create({ group: group._id, user: owner._id, status: "APPROVED", isCurrent: true });
    const repository = createGroupRepository();
    const createInvite = async (user) => repository.createInvitation({
      groupId: group._id,
      inviterId: owner._id,
      inviteeId: user._id,
      tokenHash: createHash("sha256").update(randomUUID()).digest("hex"),
      tokenExpiresAt: new Date(Date.now() + 60_000),
    });
    const invitation = await createInvite(invitee);
    assert.equal(invitation.kind, "created");
    const accepted = await repository.respondToInvitation({ invitationId: invitation.invitation._id, userId: invitee._id, decision: "ACCEPTED" });
    assert.equal(accepted.kind, "updated");
    assert.equal(accepted.membershipStatus, "APPROVED");
    const membership = await GroupMembership.findOne({ group: group._id, user: invitee._id }).lean();
    assert.equal(membership.status, "APPROVED");
    assert.equal((await Group.findById(group._id).lean()).currentMemberCount, 2);
    assert.equal(await Notification.countDocuments({ group: group._id, type: "GROUP_MEMBERSHIP_REQUEST" }), 0);

    const replay = await repository.respondToInvitation({ invitationId: invitation.invitation._id, userId: invitee._id, decision: "ACCEPTED" });
    assert.equal(replay.kind, "replayed");
    assert.equal(await GroupMembership.countDocuments({ group: group._id, user: invitee._id }), 1);
    assert.equal((await Group.findById(group._id).lean()).currentMemberCount, 2);
    assert.equal(await AuditLog.countDocuments({ action: "group.invitation_accepted", resourceId: group._id }), 1);

    const overflowInvitation = await createInvite(overflowInvitee);
    assert.equal(overflowInvitation.kind, "created");
    const full = await repository.respondToInvitation({ invitationId: overflowInvitation.invitation._id, userId: overflowInvitee._id, decision: "ACCEPTED" });
    assert.equal(full.kind, "full");
    assert.equal(await GroupMembership.countDocuments({ group: group._id, user: overflowInvitee._id }), 0);
    assert.equal((await GroupInvitation.findById(overflowInvitation.invitation._id).lean()).status, "PENDING");
  } finally {
    if (group?._id) {
      await AuditLog.deleteMany({ resourceId: group._id });
      await Notification.deleteMany({ group: group._id });
      await GroupInvitation.deleteMany({ group: group._id });
      await GroupMembership.deleteMany({ group: group._id });
      await Group.deleteOne({ _id: group._id });
    }
    if (users.length) await User.deleteMany({ _id: { $in: users.map(({ _id }) => _id) } });
    await mongoose.disconnect();
  }
});

test("group deletion requires member consent, supports resend after decline, and completes after reimbursement on the isolated replica set", {
  skip: !testUri,
}, async () => {
  assert.equal(getDatabaseName(testUri), "snpl_groups_test", "Refusing to use a non-test database.");
  try {
    await mongoose.connect(testUri, { serverSelectionTimeoutMS: 12000 });
  } catch (error) {
    throw new Error(`TEST_MONGODB_URI connection failed (${error?.name ?? "Error"}${error?.code ? `/${error.code}` : ""}).`);
  }

  const suffix = randomUUID().replace(/-/g, "").slice(0, 12);
  const users = [];
  const groups = [];
  try {
    await Promise.all([Group.init(), GroupAccount.init(), GroupContribution.init(), GroupDeletionRequest.init(), GroupMembership.init(), GroupInvitation.init(), Notification.init(), AuditLog.init(), User.init()]);
    const owner = await User.create({ username: `delete_owner_${suffix}`, email: `delete_owner_${suffix}@example.test`, password: "delete-test-password", verified: true, suspended: false });
    const member = await User.create({ username: `delete_member_${suffix}`, email: `delete_member_${suffix}@example.test`, password: "delete-test-password", verified: true, suspended: false });
    users.push(owner, member);
    const group = await Group.create({ name: `Delete test ${suffix}`, description: "", category: "Testing", owner: owner._id, targetAmountCents: 50000, maxMembers: 2, currentMemberCount: 2, visibility: "PUBLIC", status: "ACTIVE" });
    groups.push(group);
    await GroupAccount.create({ group: group._id, accountName: `Delete test ${suffix} account`, balanceCents: 1250, currency: "ZAR", status: "ACTIVE" });
    await GroupMembership.create([
      { group: group._id, user: owner._id, status: "APPROVED", isCurrent: true },
      { group: group._id, user: member._id, status: "APPROVED", isCurrent: true },
    ]);
    const contribution = await GroupContribution.create({ group: group._id, user: member._id, amountCents: 1250, currency: "ZAR", status: "COMPLETED", mode: "MOCK", idempotencyKey: `delete-test-${suffix}` });
    const repository = createGroupRepository();

    const started = await repository.startGroupDeletionRequest({ groupId: group._id, ownerId: owner._id });
    assert.equal(started.kind, "created");
    assert.equal(started.request.status, "CONSENT_PENDING");
    assert.equal(started.request.memberVotes.find((vote) => String(vote.user) === String(owner._id)).status, "ACCEPTED");
    assert.equal((await Group.findById(group._id).lean()).status, "CLOSING");
    assert.equal(await Notification.countDocuments({ recipient: member._id, type: "GROUP_DELETION_CONSENT" }), 1);

    const declined = await repository.decideGroupDeletionRequest({ requestId: started.request._id, userId: member._id, decision: "DECLINED" });
    assert.equal(declined.request.status, "CONSENT_DECLINED");
    assert.ok(await Group.findById(group._id));
    assert.equal(await Notification.countDocuments({ recipient: owner._id, type: "GROUP_DELETION_UPDATE" }), 1);

    const resent = await repository.resendGroupDeletionRequest({ groupId: group._id, requestId: started.request._id, ownerId: owner._id, memberId: member._id });
    assert.equal(resent.kind, "resent");
    assert.equal(resent.request.status, "CONSENT_PENDING");
    assert.equal(await Notification.countDocuments({ recipient: member._id, type: "GROUP_DELETION_CONSENT" }), 1);
    assert.equal((await Notification.findOne({ recipient: member._id, type: "GROUP_DELETION_CONSENT" }).lean()).readAt, null);

    const accepted = await repository.decideGroupDeletionRequest({ requestId: started.request._id, userId: member._id, decision: "ACCEPTED" });
    assert.equal(accepted.request.status, "REFUNDING");
    assert.equal((await GroupContribution.findById(contribution._id).lean()).status, "REFUNDED");
    assert.equal((await GroupAccount.findOne({ group: group._id }).lean()).balanceCents, 0);
    const receipts = await repository.listGroupDeletionReceipts({ requestId: started.request._id });
    assert.equal(receipts.length, 1);
    assert.equal(receipts[0].email, member.email);
    assert.equal(receipts[0].amountCents, 1250);
    await repository.markGroupDeletionReceiptSent({ requestId: started.request._id, userId: member._id });
    const completed = await repository.completeGroupDeletion({ requestId: started.request._id });
    assert.equal(completed.kind, "completed");
    assert.equal(await Group.exists({ _id: group._id }), null);
    assert.equal(await GroupAccount.countDocuments({ group: group._id }), 0);
    assert.equal(await GroupMembership.countDocuments({ group: group._id }), 0);
    assert.equal(await Notification.countDocuments({ groupDeletionRequest: started.request._id, type: "GROUP_REIMBURSEMENT_COMPLETE" }), 2);
    assert.equal((await repository.completeGroupDeletion({ requestId: started.request._id })).kind, "replayed");

    const zeroGroup = await Group.create({ name: `Zero balance ${suffix}`, description: "", category: "Testing", owner: owner._id, targetAmountCents: 50000, maxMembers: 2, currentMemberCount: 1, visibility: "PUBLIC", status: "ACTIVE" });
    groups.push(zeroGroup);
    await GroupAccount.create({ group: zeroGroup._id, accountName: `Zero balance ${suffix} account`, balanceCents: 0, currency: "ZAR", status: "ACTIVE" });
    await GroupMembership.create({ group: zeroGroup._id, user: owner._id, status: "APPROVED", isCurrent: true });
    assert.equal((await repository.startGroupDeletionRequest({ groupId: zeroGroup._id, ownerId: owner._id })).kind, "deleted");
    assert.equal(await Group.exists({ _id: zeroGroup._id }), null);
  } finally {
    if (groups.length) {
      const groupIds = groups.map(({ _id }) => _id);
      await GroupDeletionRequest.deleteMany({ group: { $in: groupIds } });
      await AuditLog.deleteMany({ resourceId: { $in: groupIds } });
      await Notification.deleteMany({ group: { $in: groupIds } });
      await GroupInvitation.deleteMany({ group: { $in: groupIds } });
      await GroupContribution.deleteMany({ group: { $in: groupIds } });
      await GroupMembership.deleteMany({ group: { $in: groupIds } });
      await GroupAccount.deleteMany({ group: { $in: groupIds } });
      await Group.deleteMany({ _id: { $in: groupIds } });
    }
    if (users.length) await User.deleteMany({ _id: { $in: users.map(({ _id }) => _id) } });
    await mongoose.disconnect();
  }
});
