import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import mongoose from "mongoose";
import test from "node:test";
import { AuditLog } from "../models/auditlog.model.js";
import { GroupAccount } from "../models/groupAccount.model.js";
import { GroupContribution } from "../models/groupContribution.model.js";
import { GroupInvitation } from "../models/groupInvitation.model.js";
import { GroupMembership } from "../models/groupMembership.model.js";
import { Group } from "../models/group.model.js";
import { Notification } from "../models/notification.model.js";
import { User } from "../models/user.model.js";
import { createGroupRepository } from "./group.repository.js";

const uri = process.env.TEST_MONGODB_URI;
const databaseName = (value) => value?.match(/^mongodb(?:\+srv)?:\/\/[^/]+\/([^?]+)/)?.[1];

test("group discovery and membership approval are private, audited, idempotent, and capacity safe on test replica set", { skip: !uri }, async () => {
  assert.equal(databaseName(uri), "snpl_groups_test", "Refusing to use a non-test database.");
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 12000 });
  const suffix = randomUUID().replace(/-/g, "").slice(0, 12);
  const userNames = [`owner_${suffix}`, `member_${suffix}`, `left_${suffix}`, `right_${suffix}`];
  let groups = [];
  let users = [];
  try {
    await Promise.all([Group.init(), GroupAccount.init(), GroupContribution.init(), GroupInvitation.init(), GroupMembership.init(), Notification.init(), AuditLog.init(), User.init()]);
    users = await User.create(userNames.map((username) => ({ username, email: `${username}@example.test`, password: "groups-test-password", verified: true, suspended: false })));
    const [owner, member, left, right] = users;
    groups = await Group.create([
      { name: `Mountain Walk ${suffix}`, description: "Public fixture", category: "Outdoors", owner: owner._id, targetAmountCents: 90000, currency: "ZAR", maxMembers: 3, currentMemberCount: 1, visibility: "PUBLIC", status: "ACTIVE" },
      { name: `Capacity Race ${suffix}`, description: "Concurrent fixture", category: "Testing", owner: owner._id, targetAmountCents: 90000, currency: "ZAR", maxMembers: 2, currentMemberCount: 1, visibility: "PUBLIC", status: "ACTIVE" },
    ]);
    const [group, raceGroup] = groups;
    await GroupAccount.create([
      { group: group._id, accountName: `Mountain Walk ${suffix} Group Account`, balanceCents: 0, currency: "ZAR", status: "ACTIVE" },
      { group: raceGroup._id, accountName: `Capacity Race ${suffix} Group Account`, balanceCents: 0, currency: "ZAR", status: "ACTIVE" },
    ]);
    await GroupMembership.create([
      { group: group._id, user: owner._id, status: "APPROVED", isCurrent: true },
      { group: raceGroup._id, user: owner._id, status: "APPROVED", isCurrent: true },
    ]);
    const repository = createGroupRepository();

    const discovery = await repository.discoverGroups({ page: 1, limit: 10, search: `Mountain Walk ${suffix}`, status: "ACTIVE" });
    assert.equal(discovery.total, 1);
    assert.equal(discovery.groups[0].owner.username, owner.username);
    assert.equal(Object.hasOwn(discovery.groups[0], "email"), false);
    assert.equal(Object.hasOwn(discovery.groups[0], "account"), false);
    const details = await repository.getPublicGroup({ groupId: group._id, userId: member._id });
    assert.equal(details.group.currentMemberCount, 1);
    assert.equal(details.ownMembership, null);
    assert.equal(details.members, null);
    assert.equal(details.virtualAccount, null);
    assert.deepEqual(details.permissions, { isOwner: false, isMember: false, canViewMembers: false });
    assert.equal((await repository.requestMembership({ groupId: group._id, userId: owner._id })).kind, "owner");

    const pending = await repository.requestMembership({ groupId: group._id, userId: member._id });
    assert.equal(pending.kind, "created");
    assert.equal(pending.membership.status, "PENDING");
    assert.equal(await AuditLog.countDocuments({ action: "group.membership_requested", resourceId: group._id }), 1);
    assert.equal((await repository.requestMembership({ groupId: group._id, userId: member._id })).kind, "duplicate");
    assert.equal((await repository.listMembershipRequests({ groupId: group._id, ownerId: member._id })).kind, "forbidden");
    assert.equal((await repository.listMembershipRequests({ groupId: group._id, ownerId: owner._id })).requests.length, 1);
    const pendingDetails = await repository.getPublicGroup({ groupId: group._id, userId: member._id });
    assert.equal(pendingDetails.ownMembership.status, "PENDING");
    assert.equal(pendingDetails.virtualAccount, null);
    assert.equal((await repository.listMyGroups({ userId: member._id })).total, 0);
    const ownerDetails = await repository.getPublicGroup({ groupId: group._id, userId: owner._id });
    assert.equal(ownerDetails.permissions.isOwner, true);
    assert.equal(ownerDetails.permissions.canViewMembers, true);
    assert.equal(ownerDetails.virtualAccount.status, "ACTIVE");

    const rejected = await repository.decideMembership({ groupId: group._id, requestId: pending.membership._id, ownerId: owner._id, decision: "REJECTED" });
    assert.equal(rejected.membership.status, "REJECTED");
    assert.equal(await AuditLog.countDocuments({ action: "group.membership_rejected", resourceId: group._id }), 1);
    assert.equal((await repository.getPublicGroup({ groupId: group._id, userId: member._id })).ownMembership.status, "REJECTED");
    assert.equal((await repository.getPublicGroup({ groupId: group._id, userId: member._id })).virtualAccount, null);
    const resubmitted = await repository.requestMembership({ groupId: group._id, userId: member._id });
    assert.equal(resubmitted.kind, "created");
    assert.equal((await repository.getPublicGroup({ groupId: group._id, userId: member._id })).ownMembership.status, "PENDING");
    const approved = await repository.decideMembership({ groupId: group._id, requestId: resubmitted.membership._id, ownerId: owner._id, decision: "APPROVED" });
    assert.equal(approved.membership.status, "APPROVED");
    const memberGroups = await repository.listMyGroups({ userId: member._id });
    assert.equal(memberGroups.total, 1);
    assert.equal(String(memberGroups.groups[0]._id), String(group._id));
    const paymentReference = `snpl-${group._id}-${suffix}${"a".repeat(20)}`;
    const contribution = await repository.createPendingContribution({ groupId: group._id, userId: member._id, amountCents: 1250, idempotencyKey: `test-payment-${suffix}`, paymentReference });
    assert.equal(contribution.kind, "created");
    assert.equal(contribution.contribution.mode, "PAYSTACK_TEST");
    assert.equal(contribution.contribution.status, "PENDING");
    assert.equal(contribution.email, member.email);
    assert.equal((await repository.createPendingContribution({ groupId: group._id, userId: member._id, amountCents: 1250, idempotencyKey: `test-payment-${suffix}`, paymentReference: `snpl-${group._id}-${suffix}${"b".repeat(20)}` })).kind, "replayed");
    assert.equal((await repository.createPendingContribution({ groupId: group._id, userId: member._id, amountCents: 1500, idempotencyKey: `test-payment-${suffix}`, paymentReference: `snpl-${group._id}-${suffix}${"c".repeat(20)}` })).kind, "conflict");
    assert.equal((await repository.createPendingContribution({ groupId: group._id, userId: left._id, amountCents: 100, idempotencyKey: `not-member-${suffix}`, paymentReference: `snpl-${group._id}-${suffix}${"d".repeat(20)}` })).kind, "not-member");
    assert.equal((await repository.createPendingContribution({ groupId: group._id, userId: member._id, amountCents: 90001, idempotencyKey: `over-target-${suffix}`, paymentReference: `snpl-${group._id}-${suffix}${"e".repeat(20)}` })).kind, "target-reached");
    const checkout = await repository.saveContributionCheckout({ contributionId: contribution.contribution._id, authorizationUrl: "https://checkout.paystack.com/test-fixture" });
    assert.equal(checkout.checkoutUrl, "https://checkout.paystack.com/test-fixture");
    assert.equal((await repository.getContributionForVerification({ groupId: group._id, userId: left._id, paymentReference })).kind, "not-found");
    const completed = await repository.completePaystackTestContribution({ contributionId: contribution.contribution._id, providerTransactionId: 123456 });
    assert.equal(completed.kind, "completed");
    assert.equal(completed.balanceCents, 1250);
    assert.equal((await repository.completePaystackTestContribution({ contributionId: contribution.contribution._id, providerTransactionId: 123456 })).kind, "replayed");
    const failedAttempt = await repository.createPendingContribution({ groupId: group._id, userId: member._id, amountCents: 100, idempotencyKey: `cancelled-payment-${suffix}`, paymentReference: `snpl-${group._id}-${suffix}${"f".repeat(20)}` });
    assert.equal((await repository.failPaystackTestContribution({ contributionId: failedAttempt.contribution._id })).kind, "failed");
    const approvedDetails = await repository.getPublicGroup({ groupId: group._id, userId: member._id });
    assert.equal(approvedDetails.members.length, 2);
    assert.ok(approvedDetails.members.every((entry) => entry.user?.username));
    assert.deepEqual({
      balanceCents: approvedDetails.virtualAccount.balanceCents,
      currency: approvedDetails.virtualAccount.currency,
      status: approvedDetails.virtualAccount.status,
    }, { balanceCents: 1250, currency: "ZAR", status: "ACTIVE" });
    assert.equal(await GroupContribution.countDocuments({ group: group._id }), 2);
    assert.equal(await AuditLog.countDocuments({ action: "group.paystack_test_contribution_verified", resourceId: group._id }), 1);
    assert.equal(approvedDetails.permissions.isMember, true);

    const candidates = await repository.searchInviteCandidates({ groupId: group._id, inviterId: member._id, search: `right_${suffix}` });
    assert.deepEqual(candidates.candidates.map((candidate) => candidate.id), [String(right._id)]);
    const invitation = await repository.createInvitation({
      groupId: group._id,
      inviterId: member._id,
      inviteeId: right._id,
      tokenHash: "b".repeat(64),
      tokenExpiresAt: new Date(Date.now() + 60_000),
    });
    assert.equal(invitation.kind, "created");
    assert.equal(await Notification.countDocuments({ recipient: right._id, type: "GROUP_INVITATION" }), 1);
    assert.equal((await repository.searchInviteCandidates({ groupId: group._id, inviterId: member._id, search: `right_${suffix}` })).candidates.length, 0);
    assert.equal((await repository.createInvitation({ groupId: group._id, inviterId: member._id, inviteeId: right._id, tokenHash: "c".repeat(64), tokenExpiresAt: new Date(Date.now() + 60_000) })).kind, "duplicate");
    const invitationResponse = await repository.respondToInvitation({ invitationId: invitation.invitation._id, userId: right._id, decision: "ACCEPTED" });
    assert.equal(invitationResponse.status, "ACCEPTED");
    assert.equal(invitationResponse.membershipStatus, "APPROVED");
    assert.equal(await GroupMembership.countDocuments({ group: group._id, user: right._id, status: "APPROVED", isCurrent: true }), 1);
    assert.equal(await Notification.countDocuments({ recipient: owner._id, type: "GROUP_MEMBERSHIP_REQUEST", group: group._id }), 0);
    assert.equal((await Notification.findOne({ invitation: invitation.invitation._id }).lean()).readAt instanceof Date, true);
    assert.equal((await repository.decideMembership({ groupId: group._id, requestId: resubmitted.membership._id, ownerId: owner._id, decision: "APPROVED" })).kind, "replayed");
    assert.equal((await Group.findById(group._id).lean()).currentMemberCount, 3);
    assert.equal(await AuditLog.countDocuments({ action: "group.membership_approved", resourceId: group._id }), 1);
    assert.equal((await repository.requestMembership({ groupId: group._id, userId: left._id })).kind, "created");
    const overCapacityRequest = await GroupMembership.findOne({ group: group._id, user: left._id }).lean();
    assert.equal((await repository.decideMembership({ groupId: group._id, requestId: overCapacityRequest._id, ownerId: owner._id, decision: "APPROVED" })).kind, "full");

    const [leftRequest, rightRequest] = await Promise.all([
      repository.requestMembership({ groupId: raceGroup._id, userId: left._id }),
      repository.requestMembership({ groupId: raceGroup._id, userId: right._id }),
    ]);
    const outcomes = await Promise.all([
      repository.decideMembership({ groupId: raceGroup._id, requestId: leftRequest.membership._id, ownerId: owner._id, decision: "APPROVED" }),
      repository.decideMembership({ groupId: raceGroup._id, requestId: rightRequest.membership._id, ownerId: owner._id, decision: "APPROVED" }),
    ]);
    assert.equal(outcomes.filter((entry) => entry.kind === "updated").length, 1);
    assert.equal(outcomes.filter((entry) => entry.kind === "full").length, 1);
    assert.equal((await Group.findById(raceGroup._id).lean()).currentMemberCount, 2);
    assert.equal(await GroupMembership.countDocuments({ group: raceGroup._id, status: "APPROVED", isCurrent: true }), 2);

    const raceWinner = outcomes.findIndex((entry) => entry.kind === "updated") === 0 ? left : right;
    const paymentAttempts = await Promise.all([owner, raceWinner].map((payer, index) => repository.createPendingContribution({
      groupId: raceGroup._id,
      userId: payer._id,
      amountCents: 60000,
      idempotencyKey: `target-race-${suffix}-${index}`,
      paymentReference: `snpl-${raceGroup._id}-${suffix}${index}${"g".repeat(20)}`,
    })));
    assert.ok(paymentAttempts.every((entry) => entry.kind === "created"));
    const paymentOutcomes = await Promise.all(paymentAttempts.map((entry) => repository.completePaystackTestContribution({ contributionId: entry.contribution._id })));
    assert.equal(paymentOutcomes.filter((entry) => entry.kind === "completed").length, 1);
    assert.equal(paymentOutcomes.filter((entry) => entry.kind === "target-reached").length, 1);
    assert.equal((await GroupAccount.findOne({ group: raceGroup._id }).lean()).balanceCents, 60000);
  } finally {
    const ids = groups.map((group) => group._id);
    await AuditLog.deleteMany({ resourceType: "group", resourceId: { $in: ids } });
    await GroupMembership.deleteMany({ group: { $in: ids } });
    await GroupContribution.deleteMany({ group: { $in: ids } });
    await GroupInvitation.deleteMany({ group: { $in: ids } });
    await Notification.deleteMany({ group: { $in: ids } });
    await GroupAccount.deleteMany({ group: { $in: ids } });
    await Group.deleteMany({ _id: { $in: ids } });
    await User.deleteMany({ _id: { $in: users.map((user) => user._id) } });
    await mongoose.disconnect();
  }
});
