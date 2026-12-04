import mongoose from "mongoose";
import { GroupAccount } from "../models/groupAccount.model.js";
import { GroupContribution } from "../models/groupContribution.model.js";
import { GroupDeletionRequest } from "../models/groupDeletionRequest.model.js";
import { GroupInvitation } from "../models/groupInvitation.model.js";
import { GroupMembership } from "../models/groupMembership.model.js";
import { Group } from "../models/group.model.js";
import { Notification } from "../models/notification.model.js";
import { User } from "../models/user.model.js";
import { createAuditEvent } from "./audit.repository.js";

const DEFAULT_MODELS = { Group, GroupAccount, GroupContribution, GroupDeletionRequest, GroupInvitation, GroupMembership, Notification, User };
const IDEMPOTENCY_INDEX_NAME = "unique_group_creation_idempotency_key_per_owner";

const isIdempotencyDuplicateKey = (error) =>
  error?.code === 11000 && (
    Boolean(error.keyPattern?.creationIdempotencyKey) ||
    String(error.message || "").includes(IDEMPOTENCY_INDEX_NAME)
  );

const createGroupRepository = ({
  models = DEFAULT_MODELS,
  startSession = () => mongoose.startSession(),
  writeAuditEvent = createAuditEvent,
} = {}) => {
  const discoverGroups = async ({ page = 1, limit = 20, search, category, status = "ACTIVE" }) => {
    const query = { visibility: "PUBLIC", status };
    if (category) query.category = category;
    if (search) query.name = { $regex: search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), $options: "i" };
    const [total, groups] = await Promise.all([
      models.Group.countDocuments(query),
      models.Group.find(query)
        .select("groupReference name description category owner targetAmountCents currency currentMemberCount maxMembers status createdAt")
        .populate({ path: "owner", select: "username" })
        .sort({ createdAt: -1, _id: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
    ]);
    return { groups, total, page, limit, pages: Math.ceil(total / limit) };
  };

  const listMyGroups = async ({ userId, page = 1, limit = 20, search, category }) => {
    const memberships = await models.GroupMembership.find({ user: userId, status: "APPROVED", isCurrent: true }).distinct("group");
    const query = {
      _id: { $in: memberships },
      visibility: "PUBLIC",
      status: { $in: ["ACTIVE", "CLOSING"] },
    };
    if (category) query.category = category;
    if (search) query.name = { $regex: search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), $options: "i" };
    const [total, groups] = await Promise.all([
      models.Group.countDocuments(query),
      models.Group.find(query)
        .select("groupReference name description category owner targetAmountCents currency currentMemberCount maxMembers status createdAt")
        .populate({ path: "owner", select: "username" })
        .sort({ createdAt: -1, _id: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
    ]);
    return { groups, total, page, limit, pages: Math.ceil(total / limit) };
  };

  const getPublicGroup = async ({ groupId, userId }) => {
    const group = await models.Group.findOne({
      _id: groupId,
      visibility: "PUBLIC",
      status: { $in: ["ACTIVE", "CLOSING", "SUSPENDED", "ARCHIVED"] },
    })
      .select("groupReference name description category owner targetAmountCents currency currentMemberCount maxMembers visibility status createdAt updatedAt")
      .populate({ path: "owner", select: "username" })
      .lean();
    if (!group) return null;
    const [approvedCount, ownMembership] = await Promise.all([
      models.GroupMembership.countDocuments({ group: groupId, status: "APPROVED", isCurrent: true }),
      userId ? models.GroupMembership.findOne({ group: groupId, user: userId }).select("status createdAt updatedAt").sort({ createdAt: -1, _id: -1 }).lean() : null,
    ]);
    const ownerId = String(group.owner?._id ?? group.owner);
    const canViewMembers = Boolean(userId && (ownerId === String(userId) || ownMembership?.status === "APPROVED"));
    const members = canViewMembers
      ? await models.GroupMembership.find({ group: groupId, status: "APPROVED", isCurrent: true })
        .select("createdAt")
        .populate({ path: "user", select: "username" })
        .sort({ createdAt: 1, _id: 1 }).lean()
      : null;
    const virtualAccount = canViewMembers
      ? await models.GroupAccount.findOne({ group: groupId }).select("balanceCents currency status").lean()
      : null;
    return {
      group: { ...group, currentMemberCount: approvedCount },
      ownMembership,
      members,
      virtualAccount,
      permissions: { isOwner: Boolean(userId && ownerId === String(userId)), isMember: ownMembership?.status === "APPROVED", canViewMembers },
    };
  };

  const createPendingContribution = async ({ groupId, userId, amountCents, idempotencyKey, paymentReference }) => {
    const session = await startSession();
    let result;
    try {
      await session.withTransaction(async () => {
        const prior = await models.GroupContribution.findOne({ group: groupId, user: userId, idempotencyKey }).select("+paymentReference +checkoutUrl").session(session).lean();
        if (prior) {
          result = prior.amountCents === amountCents && prior.mode === "PAYSTACK_TEST"
            ? { kind: "replayed", contribution: prior }
            : { kind: "conflict" };
          return;
        }

        const group = await models.Group.findOneAndUpdate(
          { _id: groupId, visibility: "PUBLIC", status: "ACTIVE" },
          { $inc: { lifecycleVersion: 1 } },
          { new: true, session },
        ).select("targetAmountCents currency").lean();
        const user = await models.User.findById(userId).select("verified suspended email").session(session).lean();
        const membership = await models.GroupMembership.findOne({ group: groupId, user: userId, status: "APPROVED", isCurrent: true }).session(session).lean();
        const account = await models.GroupAccount.findOne({ group: groupId, status: "ACTIVE" }).select("_id balanceCents currency").session(session).lean();
        if (!group) { result = { kind: "not-found" }; return; }
        if (!user || !user.verified || user.suspended) { result = { kind: "ineligible" }; return; }
        if (!membership) { result = { kind: "not-member" }; return; }
        if (!account) throw new Error("Active group account is missing.");
        if (account.balanceCents > group.targetAmountCents - amountCents) { result = { kind: "target-reached" }; return; }

        const [contribution] = await models.GroupContribution.create([{
          group: groupId,
          user: userId,
          amountCents,
          currency: group.currency,
          status: "PENDING",
          mode: "PAYSTACK_TEST",
          idempotencyKey,
          paymentReference,
        }], { session });
        await writeAuditEvent({
          userId,
          role: "user",
          method: "POST",
          path: `/api/v1/groups/${groupId}/contributions`,
          statusCode: 202,
          action: "group.paystack_test_contribution_initiated",
          resourceType: "group",
          resourceId: groupId,
        }, session);
        result = { kind: "created", contribution: contribution.toObject(), email: user.email };
      });
    } catch (error) {
      if (error?.code !== 11000) throw error;
      const prior = await models.GroupContribution.findOne({ group: groupId, user: userId, idempotencyKey }).select("+paymentReference +checkoutUrl").lean();
      if (!prior) throw error;
      result = prior.amountCents === amountCents && prior.mode === "PAYSTACK_TEST"
        ? { kind: "replayed", contribution: prior }
        : { kind: "conflict" };
    } finally {
      await session.endSession();
    }
    return result;
  };

  const saveContributionCheckout = async ({ contributionId, authorizationUrl }) =>
    models.GroupContribution.findOneAndUpdate(
      { _id: contributionId, status: "PENDING", mode: "PAYSTACK_TEST" },
      { $set: { checkoutUrl: authorizationUrl } },
      { new: true },
    ).select("+paymentReference +checkoutUrl").lean();

  const getContributionForVerification = async ({ groupId, userId, paymentReference }) => {
    const contribution = await models.GroupContribution.findOne({
      group: groupId,
      user: userId,
      paymentReference,
      mode: "PAYSTACK_TEST",
    }).select("+paymentReference +checkoutUrl").lean();
    if (!contribution) return { kind: "not-found" };
    if (contribution.status === "COMPLETED") {
      const account = await models.GroupAccount.findOne({ group: groupId }).select("balanceCents").lean();
      return { kind: "completed", contribution, balanceCents: account?.balanceCents };
    }
    if (contribution.status !== "PENDING") return { kind: "failed", contribution };
    return { kind: "pending", contribution };
  };

  const completePaystackTestContribution = async ({ contributionId }) => {
    const session = await startSession();
    let result;
    try {
      await session.withTransaction(async () => {
        const contribution = await models.GroupContribution.findOne({ _id: contributionId, mode: "PAYSTACK_TEST" }).session(session);
        if (!contribution) { result = { kind: "not-found" }; return; }
        if (contribution.status === "COMPLETED") {
          const account = await models.GroupAccount.findOne({ group: contribution.group }).select("balanceCents").session(session).lean();
          result = { kind: "replayed", contribution: contribution.toObject(), balanceCents: account?.balanceCents };
          return;
        }
        if (contribution.status !== "PENDING") { result = { kind: "invalid-transition" }; return; }
        const group = await models.Group.findById(contribution.group).select("targetAmountCents").session(session).lean();
        if (!group) { result = { kind: "not-found" }; return; }
        const accountUpdate = await models.GroupAccount.updateOne(
          { group: contribution.group, status: "ACTIVE", balanceCents: { $lte: group.targetAmountCents - contribution.amountCents } },
          { $inc: { balanceCents: contribution.amountCents } },
          { session },
        );
        if (accountUpdate.modifiedCount !== 1) {
          contribution.status = "FAILED";
          contribution.verifiedAt = new Date();
          await contribution.save({ session });
          await writeAuditEvent({ userId: contribution.user, role: "user", method: "POST", path: `/api/v1/groups/${contribution.group}/contributions/verify`, statusCode: 409, action: "group.paystack_test_contribution_target_reached", resourceType: "group", resourceId: contribution.group }, session);
          result = { kind: "target-reached", contribution: contribution.toObject() };
          return;
        }
        contribution.status = "COMPLETED";
        contribution.verifiedAt = new Date();
        await contribution.save({ session });
        const account = await models.GroupAccount.findOne({ group: contribution.group }).select("balanceCents").session(session).lean();
        await writeAuditEvent({
          userId: contribution.user,
          role: "user",
          method: "POST",
          path: `/api/v1/groups/${contribution.group}/contributions/verify`,
          statusCode: 200,
          action: "group.paystack_test_contribution_verified",
          resourceType: "group",
          resourceId: contribution.group,
        }, session);
        result = { kind: "completed", contribution: contribution.toObject(), balanceCents: account?.balanceCents };
      });
    } finally { await session.endSession(); }
    return result;
  };

  const failPaystackTestContribution = async ({ contributionId }) => {
    const session = await startSession();
    let result;
    try {
      await session.withTransaction(async () => {
        const contribution = await models.GroupContribution.findOne({ _id: contributionId, mode: "PAYSTACK_TEST" }).session(session);
        if (!contribution) { result = { kind: "not-found" }; return; }
        if (contribution.status !== "PENDING") { result = { kind: contribution.status === "FAILED" ? "replayed" : "completed", contribution: contribution.toObject() }; return; }
        contribution.status = "FAILED";
        contribution.verifiedAt = new Date();
        await contribution.save({ session });
        await writeAuditEvent({ userId: contribution.user, role: "user", method: "POST", path: `/api/v1/groups/${contribution.group}/contributions/verify`, statusCode: 200, action: "group.paystack_test_contribution_failed", resourceType: "group", resourceId: contribution.group }, session);
        result = { kind: "failed", contribution: contribution.toObject() };
      });
    } finally { await session.endSession(); }
    return result;
  };

  const searchInviteCandidates = async ({ groupId, inviterId, search }) => {
    const group = await models.Group.findOne({ _id: groupId, visibility: "PUBLIC", status: "ACTIVE" }).select("_id").lean();
    if (!group) return { kind: "not-found" };
    const inviterMembership = await models.GroupMembership.findOne({ group: groupId, user: inviterId, status: "APPROVED", isCurrent: true }).lean();
    if (!inviterMembership) return { kind: "not-member" };
    const escapedSearch = search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const candidates = await models.User.find({
      _id: { $ne: inviterId },
      verified: true,
      suspended: false,
      username: { $regex: escapedSearch, $options: "i" },
    }).select("username").sort({ username: 1 }).limit(20).lean();
    if (!candidates.length) return { kind: "ok", candidates: [] };
    const candidateIds = candidates.map((candidate) => candidate._id);
    const memberships = await models.GroupMembership.find({ group: groupId, user: { $in: candidateIds }, isCurrent: true }).select("user").lean();
    const invitations = await models.GroupInvitation.find({ group: groupId, invitee: { $in: candidateIds }, status: "PENDING" }).select("invitee tokenExpiresAt").lean();
    const unavailable = new Set([
      ...memberships.map((membership) => String(membership.user)),
      ...invitations.filter((invitation) => invitation.tokenExpiresAt > new Date()).map((invitation) => String(invitation.invitee)),
    ]);
    return { kind: "ok", candidates: candidates.filter((candidate) => !unavailable.has(String(candidate._id))).map((candidate) => ({ id: String(candidate._id), username: candidate.username })) };
  };

  const createInvitation = async ({ groupId, inviterId, inviteeId, tokenHash, tokenExpiresAt }) => {
    const session = await startSession();
    let result;
    try {
      await session.withTransaction(async () => {
        const group = await models.Group.findOne({ _id: groupId, visibility: "PUBLIC", status: "ACTIVE" }).session(session).lean();
        if (!group) { result = { kind: "not-found" }; return; }
        const inviter = await models.User.findOne({ _id: inviterId, verified: true, suspended: false }).select("username").session(session).lean();
        if (!inviter) { result = { kind: "ineligible-inviter" }; return; }
        const inviterMembership = await models.GroupMembership.findOne({ group: groupId, user: inviterId, status: "APPROVED", isCurrent: true }).session(session).lean();
        if (!inviterMembership) { result = { kind: "not-member" }; return; }
        if (String(inviteeId) === String(inviterId)) { result = { kind: "self" }; return; }
        const invitee = await models.User.findOne({ _id: inviteeId, verified: true, suspended: false }).select("username email").session(session).lean();
        if (!invitee) { result = { kind: "ineligible-invitee" }; return; }
        const membership = await models.GroupMembership.findOne({ group: groupId, user: inviteeId, isCurrent: true }).session(session).lean();
        if (membership) { result = { kind: membership.status === "APPROVED" ? "already-member" : "membership-pending" }; return; }
        const pendingInvitation = await models.GroupInvitation.findOne({ group: groupId, invitee: inviteeId, status: "PENDING" }).session(session);
        if (pendingInvitation) {
          if (pendingInvitation.tokenExpiresAt > new Date()) { result = { kind: "duplicate", invitation: pendingInvitation.toObject() }; return; }
          pendingInvitation.status = "EXPIRED";
          pendingInvitation.decidedAt = new Date();
          await pendingInvitation.save({ session });
          await models.Notification.updateOne({ invitation: pendingInvitation._id }, { $set: { readAt: new Date() } }, { session });
        }

        const [invitation] = await models.GroupInvitation.create([{
          group: groupId,
          inviter: inviterId,
          invitee: inviteeId,
          tokenHash,
          tokenExpiresAt,
          status: "PENDING",
          emailStatus: "PENDING",
        }], { session });
        await models.Notification.create([{
          recipient: inviteeId,
          actor: inviterId,
          type: "GROUP_INVITATION",
          title: "Group invitation",
          message: `${inviter.username} invited you to join ${group.name}. Accept to join the group.`,
          group: groupId,
          invitation: invitation._id,
        }], { session });
        await writeAuditEvent({
          userId: inviterId,
          role: "user",
          method: "POST",
          path: `/api/v1/groups/${groupId}/invitations`,
          statusCode: 201,
          action: "group.invitation_sent",
          resourceType: "group",
          resourceId: groupId,
        }, session);
        result = {
          kind: "created",
          invitation: invitation.toObject(),
          invitee: { id: String(invitee._id), username: invitee.username, email: invitee.email },
          inviter: { username: inviter.username },
          group: { id: String(group._id), name: group.name },
        };
      });
    } catch (error) {
      // The partial unique index is the final guard if two invites race after
      // both transactions check for an existing pending invite.
      if (error?.code !== 11000) throw error;
      result = { kind: "duplicate" };
    } finally {
      await session.endSession();
    }
    return result;
  };

  const updateInvitationEmailStatus = async ({ invitationId, emailStatus }) =>
    models.GroupInvitation.updateOne({ _id: invitationId }, { $set: { emailStatus } });

  const respondToInvitation = async ({ invitationId, userId, tokenHash, decision, now = new Date() }) => {
    const session = await startSession();
    let result;
    try {
      await session.withTransaction(async () => {
        const invitation = await models.GroupInvitation.findById(invitationId).select("+tokenHash").session(session);
        if (!invitation) { result = { kind: "not-found" }; return; }
        if (userId && String(invitation.invitee) !== String(userId)) { result = { kind: "forbidden" }; return; }
        if (tokenHash && invitation.tokenHash !== tokenHash) { result = { kind: "invalid-token" }; return; }
        if (!userId && !tokenHash) { result = { kind: "unauthorized" }; return; }
        if (invitation.tokenExpiresAt <= now && invitation.status === "PENDING") {
          invitation.status = "EXPIRED";
          invitation.decidedAt = now;
          await invitation.save({ session });
          await models.Notification.updateOne({ invitation: invitation._id }, { $set: { readAt: now } }, { session });
          result = { kind: "expired" };
          return;
        }
        if (invitation.status === decision) { result = { kind: "replayed", invitationId: String(invitation._id), groupId: String(invitation.group) }; return; }
        if (invitation.status !== "PENDING") { result = { kind: "invalid-transition" }; return; }

        const group = await models.Group.findOne({ _id: invitation.group, status: "ACTIVE" }).select("owner name maxMembers").session(session).lean();
        if (!group) { result = { kind: "not-found" }; return; }
        let membershipStatus = null;
        if (decision === "ACCEPTED") {
          const currentMembership = await models.GroupMembership.findOne({ group: invitation.group, user: invitation.invitee, isCurrent: true }).session(session);
          if (currentMembership?.status === "APPROVED") {
            membershipStatus = "APPROVED";
          } else {
            const capacity = await models.Group.updateOne(
              { _id: invitation.group, status: "ACTIVE", currentMemberCount: { $lt: group.maxMembers } },
              { $inc: { currentMemberCount: 1 } },
              { session },
            );
            if (capacity.modifiedCount !== 1) { result = { kind: "full" }; return; }
            if (currentMembership) {
              currentMembership.status = "APPROVED";
              currentMembership.isCurrent = true;
              await currentMembership.save({ session });
              membershipStatus = "APPROVED";
            } else {
              const [membership] = await models.GroupMembership.create([{
                group: invitation.group,
                user: invitation.invitee,
                status: "APPROVED",
                isCurrent: true,
              }], { session });
              membershipStatus = membership.status;
            }
          }
        }
        invitation.status = decision;
        invitation.decidedAt = now;
        await invitation.save({ session });
        await models.Notification.updateOne({ invitation: invitation._id }, { $set: { readAt: now } }, { session });
        await writeAuditEvent({
          userId: userId || invitation.invitee,
          role: userId ? "user" : "guest",
          method: "PATCH",
          path: `/api/v1/group-invitations/${invitation._id}`,
          statusCode: 200,
          action: `group.invitation_${decision.toLowerCase()}`,
          resourceType: "group",
          resourceId: invitation.group,
        }, session);
        result = { kind: "updated", invitationId: String(invitation._id), groupId: String(invitation.group), status: invitation.status, membershipStatus };
      });
    } finally {
      await session.endSession();
    }
    return result;
  };

  const requestMembership = async ({ groupId, userId }) => {
    const session = await startSession();
    let result;
    try {
      await session.withTransaction(async () => {
        // MongoDB sessions do not support parallel operations in one transaction.
        const group = await models.Group.findOne({ _id: groupId, visibility: "PUBLIC", status: "ACTIVE" }).session(session).lean();
        if (!group) { result = { kind: "not-found" }; return; }
        const user = await models.User.findOne({ _id: userId, verified: true, suspended: false }).select("_id role").session(session).lean();
        if (!user) { result = { kind: "ineligible" }; return; }
        if (String(group.owner) === String(userId)) { result = { kind: "owner" }; return; }
        const existing = await models.GroupMembership.findOne({ group: groupId, user: userId, isCurrent: true }).session(session).lean();
        if (existing) { result = { kind: "duplicate", membership: existing }; return; }
        const [membership] = await models.GroupMembership.create([{ group: groupId, user: userId, status: "PENDING", isCurrent: true }], { session });
        await writeAuditEvent({ userId, role: user.role, method: "POST", path: `/api/v1/groups/${groupId}/membership-requests`, statusCode: 201, action: "group.membership_requested", resourceType: "group", resourceId: groupId }, session);
        result = { kind: "created", membership: membership.toObject() };
      });
    } catch (error) {
      if (error?.code !== 11000) throw error;
      result = { kind: "duplicate" };
    } finally { await session.endSession(); }
    return result;
  };

  const listMembershipRequests = async ({ groupId, ownerId }) => {
    const group = await models.Group.findById(groupId).select("owner").lean();
    if (!group) return { kind: "not-found" };
    if (String(group.owner) !== String(ownerId)) return { kind: "forbidden" };
    const requests = await models.GroupMembership.find({ group: groupId, status: "PENDING", isCurrent: true })
      .select("status createdAt updatedAt")
      .populate({ path: "user", select: "username" })
      .sort({ createdAt: 1, _id: 1 }).lean();
    return { kind: "ok", requests };
  };

  const decideMembership = async ({ groupId, requestId, ownerId, decision }) => {
    const session = await startSession();
    let result;
    try {
      await session.withTransaction(async () => {
        const group = await models.Group.findById(groupId).session(session).lean();
        if (!group) { result = { kind: "not-found" }; return; }
        if (group.status !== "ACTIVE") { result = { kind: "group-closing" }; return; }
        if (String(group.owner) !== String(ownerId)) { result = { kind: "forbidden" }; return; }
        const membership = await models.GroupMembership.findOne({ _id: requestId, group: groupId }).session(session);
        if (!membership) { result = { kind: "request-not-found" }; return; }
        if (membership.status === decision) { result = { kind: "replayed", membership: membership.toObject() }; return; }
        if (membership.status !== "PENDING" || !membership.isCurrent) { result = { kind: "invalid-transition" }; return; }
        if (decision === "APPROVED") {
          const capacity = await models.Group.updateOne({ _id: groupId, status: "ACTIVE", currentMemberCount: { $lt: group.maxMembers } }, { $inc: { currentMemberCount: 1 } }, { session });
          if (capacity.modifiedCount !== 1) { result = { kind: "full" }; return; }
          membership.status = "APPROVED";
          membership.isCurrent = true;
        } else {
          membership.status = "REJECTED";
          membership.isCurrent = false;
        }
        await membership.save({ session });
        const reviewer = await models.User.findById(ownerId).select("role").session(session).lean();
        await writeAuditEvent({ userId: ownerId, role: reviewer?.role ?? "user", method: "PATCH", path: `/api/v1/groups/${groupId}/membership-requests/${requestId}`, statusCode: 200, action: `group.membership_${decision.toLowerCase()}`, resourceType: "group", resourceId: groupId }, session);
        result = { kind: "updated", membership: membership.toObject() };
      });
    } finally { await session.endSession(); }
    return result;
  };

  const startGroupDeletionRequest = async ({ groupId, ownerId, now = new Date() }) => {
    const session = await startSession();
    let result;
    try {
      await session.withTransaction(async () => {
        const group = await models.Group.findOne({ _id: groupId, owner: ownerId, status: "ACTIVE" }).session(session).lean();
        if (!group) {
          const existing = await models.GroupDeletionRequest.findOne({ group: groupId }).session(session).lean();
          result = existing ? { kind: "already-requested", request: existing } : { kind: "not-found" };
          return;
        }
        const existingRequest = await models.GroupDeletionRequest.findOne({ group: groupId }).session(session).lean();
        if (existingRequest) { result = { kind: "already-requested", request: existingRequest }; return; }
        const account = await models.GroupAccount.findOne({ group: groupId, status: "ACTIVE" }).session(session).lean();
        if (!account) { result = { kind: "account-missing" }; return; }
        const pendingPayments = await models.GroupContribution.countDocuments({ group: groupId, status: "PENDING" }).session(session);
        if (pendingPayments > 0) { result = { kind: "payments-pending" }; return; }

        if (account.balanceCents === 0) {
          await writeAuditEvent({ userId: ownerId, role: "user", method: "DELETE", path: `/api/v1/groups/${groupId}`, statusCode: 200, action: "group.deleted_without_contributions", resourceType: "group", resourceId: groupId }, session);
          await models.GroupAccount.deleteOne({ group: groupId }, { session });
          await models.GroupContribution.deleteMany({ group: groupId }, { session });
          await models.GroupMembership.deleteMany({ group: groupId }, { session });
          await models.GroupInvitation.deleteMany({ group: groupId }, { session });
          await models.Notification.deleteMany({ group: groupId }, { session });
          await models.Group.deleteOne({ _id: groupId, owner: ownerId, status: "ACTIVE" }, { session });
          result = { kind: "deleted", groupId: String(groupId) };
          return;
        }

        const contributions = await models.GroupContribution.find({ group: groupId, status: "COMPLETED" })
          .select("group user amountCents currency mode status +paymentReference")
          .session(session).lean();
        const totalContributions = contributions.reduce((total, item) => total + item.amountCents, 0);
        if (totalContributions !== account.balanceCents) { result = { kind: "balance-mismatch" }; return; }

        const approvedMembers = await models.GroupMembership.find({ group: groupId, status: "APPROVED", isCurrent: true })
          .populate({ path: "user", select: "username" }).session(session).lean();
        const usernameById = new Map(approvedMembers.map(({ user }) => [String(user?._id), user?.username ?? "SNPL member"]));
        const contributionByUser = new Map();
        for (const contribution of contributions) {
          const key = String(contribution.user);
          contributionByUser.set(key, (contributionByUser.get(key) ?? 0) + contribution.amountCents);
        }
        const unknownMemberIds = [...contributionByUser.keys()].filter((id) => !usernameById.has(id));
        if (unknownMemberIds.length) {
          const users = await models.User.find({ _id: { $in: unknownMemberIds } }).select("username").session(session).lean();
          for (const user of users) usernameById.set(String(user._id), user.username ?? "SNPL member");
        }
        const beneficiaryIds = new Set([...usernameById.keys(), ...contributionByUser.keys()]);
        if (!beneficiaryIds.has(String(ownerId))) { result = { kind: "owner-membership-missing" }; return; }
        const memberVotes = [...beneficiaryIds].map((userId) => ({
          user: userId,
          username: usernameById.get(userId) ?? "SNPL member",
          contributionAmountCents: contributionByUser.get(userId) ?? 0,
          status: userId === String(ownerId) ? "ACCEPTED" : "PENDING",
          decidedAt: userId === String(ownerId) ? now : null,
          receiptEmailStatus: (contributionByUser.get(userId) ?? 0) > 0 ? "PENDING" : "SENT",
        }));
        const contributionRefunds = contributions.map((contribution) => ({
          contribution: contribution._id,
          user: contribution.user,
          amountCents: contribution.amountCents,
          mode: contribution.mode,
          paymentReference: contribution.paymentReference ?? null,
          refundReference: contribution.mode === "PAYSTACK_TEST" ? `snpl-rf-${contribution._id}-1` : null,
          status: contribution.mode === "MOCK" ? "SIMULATED" : "NOT_STARTED",
        }));
        const [request] = await models.GroupDeletionRequest.create([{
          group: groupId,
          groupName: group.name,
          owner: ownerId,
          status: beneficiaryIds.size === 1 ? "REFUNDING" : "CONSENT_PENDING",
          totalAmountCents: account.balanceCents,
          memberVotes,
          contributionRefunds,
        }], { session });
        for (const vote of memberVotes.filter((entry) => String(entry.user) !== String(ownerId))) {
          const amount = (vote.contributionAmountCents / 100).toFixed(2);
          await models.Notification.create([{
            recipient: vote.user,
            actor: ownerId,
            type: "GROUP_DELETION_CONSENT",
            title: "Group deletion request",
            message: `${usernameById.get(String(ownerId)) ?? "The group owner"} wants to delete ${group.name}. Accept to receive your R${amount} contribution back, or decline to stop deletion.`,
            group: groupId,
            groupDeletionRequest: request._id,
          }], { session });
        }
        await models.Group.updateOne({ _id: groupId, owner: ownerId, status: "ACTIVE" }, { $set: { status: "CLOSING" } }, { session });
        const pendingInvitations = await models.GroupInvitation.find({ group: groupId, status: "PENDING" }).select("_id").session(session).lean();
        if (pendingInvitations.length) {
          await models.GroupInvitation.updateMany({ _id: { $in: pendingInvitations.map((invite) => invite._id) } }, { $set: { status: "EXPIRED", decidedAt: now } }, { session });
          await models.Notification.updateMany({ invitation: { $in: pendingInvitations.map((invite) => invite._id) } }, { $set: { readAt: now } }, { session });
        }
        await writeAuditEvent({ userId: ownerId, role: "user", method: "POST", path: `/api/v1/groups/${groupId}/deletion-requests`, statusCode: 201, action: "group.deletion_requested", resourceType: "group", resourceId: groupId }, session);
        result = { kind: "created", request: request.toObject() };
      });
    } catch (error) {
      if (error?.code !== 11000) throw error;
      result = { kind: "already-requested" };
    } finally { await session.endSession(); }
    return result;
  };

  const activateGroupDeletionRefunds = async ({ request, session, now = new Date() }) => {
    request.status = "REFUNDING";
    for (const refund of request.contributionRefunds) {
      const contributionStatus = refund.status === "SIMULATED" ? "REFUNDED" : "REFUND_PENDING";
      const refundStatus = refund.status === "SIMULATED" ? "SIMULATED" : "PENDING";
      if (refund.status === "SIMULATED") {
        await models.GroupContribution.updateOne({ _id: refund.contribution, status: "COMPLETED" }, { $set: { status: contributionStatus, refundStatus } }, { session });
        await models.GroupAccount.updateOne({ group: request.group, status: "ACTIVE", balanceCents: { $gte: refund.amountCents } }, { $inc: { balanceCents: -refund.amountCents } }, { session });
      } else {
        await models.GroupContribution.updateOne({ _id: refund.contribution, status: "COMPLETED" }, { $set: { status: contributionStatus, refundStatus, refundReference: refund.refundReference } }, { session });
      }
    }
    request.updatedAt = now;
    await request.save({ session });
  };

  const decideGroupDeletionRequest = async ({ requestId, userId, decision, now = new Date() }) => {
    const session = await startSession();
    let result;
    try {
      await session.withTransaction(async () => {
        const request = await models.GroupDeletionRequest.findById(requestId).session(session);
        if (!request) { result = { kind: "not-found" }; return; }
        const vote = request.memberVotes.find((item) => String(item.user) === String(userId));
        if (!vote || String(request.owner) === String(userId)) { result = { kind: "forbidden" }; return; }
        const voteDecision = decision === "ACCEPTED" ? "ACCEPTED" : "DECLINED";
        if (vote.status === voteDecision) { result = { kind: "replayed", request: request.toObject() }; return; }
        if (!(["CONSENT_PENDING", "CONSENT_DECLINED"].includes(request.status)) || vote.status !== "PENDING") { result = { kind: "invalid-transition" }; return; }
        vote.status = voteDecision;
        vote.decidedAt = now;
        await models.Notification.updateOne({ recipient: userId, groupDeletionRequest: request._id, type: "GROUP_DELETION_CONSENT" }, { $set: { readAt: now } }, { session });
        if (voteDecision === "DECLINED") {
          request.status = "CONSENT_DECLINED";
          const user = await models.User.findById(userId).select("username").session(session).lean();
          await models.Notification.create([{
            recipient: request.owner,
            actor: userId,
            type: "GROUP_DELETION_UPDATE",
            title: "Group deletion paused",
            message: `${user?.username ?? "A member"} declined deletion of ${request.groupName}. The owner can resend the request to that member.`,
            group: request.group,
            groupDeletionRequest: request._id,
          }], { session });
        } else {
          const votesAccepted = request.memberVotes.every((item) => item.status === "ACCEPTED");
          if (votesAccepted) await activateGroupDeletionRefunds({ request, session, now });
          else if (!request.memberVotes.some((item) => item.status === "DECLINED")) request.status = "CONSENT_PENDING";
        }
        await request.save({ session });
        await writeAuditEvent({ userId, role: "user", method: "PATCH", path: `/api/v1/group-deletion-requests/${request._id}`, statusCode: 200, action: `group.deletion_${voteDecision.toLowerCase()}`, resourceType: "group", resourceId: request.group }, session);
        result = { kind: "updated", request: request.toObject() };
      });
    } finally { await session.endSession(); }
    return result;
  };

  const resendGroupDeletionRequest = async ({ groupId, requestId, ownerId, memberId, now = new Date() }) => {
    const session = await startSession();
    let result;
    try {
      await session.withTransaction(async () => {
        const request = await models.GroupDeletionRequest.findOne({ _id: requestId, group: groupId, owner: ownerId }).session(session);
        if (!request) { result = { kind: "not-found" }; return; }
        if (request.status !== "CONSENT_DECLINED") { result = { kind: "invalid-transition" }; return; }
        const vote = request.memberVotes.find((item) => String(item.user) === String(memberId));
        if (!vote || vote.status !== "DECLINED") { result = { kind: "member-not-declined" }; return; }
        vote.status = "PENDING";
        vote.decidedAt = null;
        request.status = request.memberVotes.some((item) => item.status === "DECLINED") ? "CONSENT_DECLINED" : "CONSENT_PENDING";
        const user = await models.User.findById(memberId).select("username").session(session).lean();
        const amount = (vote.contributionAmountCents / 100).toFixed(2);
        await models.Notification.updateOne(
          { recipient: memberId, groupDeletionRequest: request._id, type: "GROUP_DELETION_CONSENT" },
          { $set: { actor: ownerId, title: "Group deletion request sent again", message: `${user?.username ?? "You"}, the owner has sent the request to delete ${request.groupName} again. Accept to receive your R${amount} contribution back, or decline to stop deletion.`, readAt: null } },
          { session },
        );
        await request.save({ session });
        await writeAuditEvent({ userId: ownerId, role: "user", method: "POST", path: `/api/v1/groups/${groupId}/deletion-requests/${requestId}/resend`, statusCode: 200, action: "group.deletion_resent", resourceType: "group", resourceId: groupId }, session);
        result = { kind: "resent", request: request.toObject() };
      });
    } finally { await session.endSession(); }
    return result;
  };

  const getGroupDeletionRequest = async ({ groupId, ownerId }) => {
    const request = await models.GroupDeletionRequest.findOne({ group: groupId, owner: ownerId }).lean();
    return request ? { kind: "ok", request } : { kind: "not-found" };
  };

  const listGroupDeletionRequestsForProcessing = async () => models.GroupDeletionRequest.find({ status: { $in: ["REFUNDING", "REFUND_FAILED"] } }).lean();

  const listGroupDeletionRefundWork = async () => models.GroupDeletionRequest.find({ status: "REFUNDING" }).select("+contributionRefunds.paymentReference").lean();

  const retryGroupDeletionRefunds = async ({ requestId, groupId, ownerId, now = new Date() }) => {
    const session = await startSession();
    let result;
    try {
      await session.withTransaction(async () => {
        const request = await models.GroupDeletionRequest.findOne({ _id: requestId, group: groupId, owner: ownerId, status: "REFUND_FAILED" }).session(session);
        if (!request) { result = { kind: "not-found" }; return; }
        const failedRefunds = request.contributionRefunds.filter((item) => item.status === "FAILED");
        if (!failedRefunds.length) { result = { kind: "invalid-transition" }; return; }
        for (const refund of failedRefunds) {
          const contribution = await models.GroupContribution.findById(refund.contribution).select("+paymentReference +refundReference").session(session).lean();
          if (!contribution?.paymentReference) { result = { kind: "unavailable" }; return; }
          const match = String(refund.refundReference ?? "").match(/-(\d+)$/);
          const attempt = Number(match?.[1] ?? 1) + 1;
          refund.refundReference = `snpl-rf-${refund.contribution}-${attempt}`;
          refund.status = "NOT_STARTED";
          await models.GroupContribution.updateOne({ _id: refund.contribution, status: "REFUND_FAILED" }, { $set: { status: "REFUND_PENDING", refundStatus: "PENDING", refundReference: refund.refundReference } }, { session });
        }
        request.status = "REFUNDING";
        await request.save({ session });
        await writeAuditEvent({ userId: ownerId, role: "user", method: "POST", path: `/api/v1/groups/${groupId}/deletion-requests/${requestId}/retry-refunds`, statusCode: 200, action: "group.deletion_refunds_retried", resourceType: "group", resourceId: groupId }, session);
        result = { kind: "retried", request: request.toObject(), refundWork: failedRefunds.map((item) => item.toObject()) };
      });
    } finally { await session.endSession(); }
    return result;
  };

  const updateGroupDeletionRefundStatus = async ({ requestId, contributionId, status }) => {
    const session = await startSession();
    let result;
    try {
      await session.withTransaction(async () => {
        const request = await models.GroupDeletionRequest.findById(requestId).session(session);
        if (!request || !["REFUNDING", "REFUND_FAILED"].includes(request.status)) { result = { kind: "not-found" }; return; }
        const refund = request.contributionRefunds.find((item) => String(item.contribution) === String(contributionId));
        if (!refund) { result = { kind: "not-found" }; return; }
        if (refund.status === "PROCESSED" || refund.status === "SIMULATED") { result = { kind: "replayed", request: request.toObject() }; return; }
        if (!["PENDING", "PROCESSED", "FAILED"].includes(status)) { result = { kind: "invalid-status" }; return; }
        refund.status = status;
        const contributionStatus = status === "PROCESSED" ? "REFUNDED" : status === "FAILED" ? "REFUND_FAILED" : "REFUND_PENDING";
        const contributionRefundStatus = status;
        await models.GroupContribution.updateOne({ _id: contributionId, status: { $in: ["REFUND_PENDING", "REFUND_FAILED"] } }, { $set: { status: contributionStatus, refundStatus: contributionRefundStatus } }, { session });
        if (status === "PROCESSED") {
          await models.GroupAccount.updateOne({ group: request.group, balanceCents: { $gte: refund.amountCents } }, { $inc: { balanceCents: -refund.amountCents } }, { session });
        } else if (status === "FAILED") {
          request.status = "REFUND_FAILED";
        }
        await request.save({ session });
        await writeAuditEvent({ userId: request.owner, role: "user", method: "POST", path: `/api/v1/groups/${request.group}/deletion-refunds`, statusCode: status === "FAILED" ? 502 : 200, action: `group.deletion_refund_${status.toLowerCase()}`, resourceType: "group", resourceId: request.group }, session);
        result = { kind: "updated", request: request.toObject() };
      });
    } finally { await session.endSession(); }
    return result;
  };

  const listGroupDeletionReceipts = async ({ requestId }) => {
    const request = await models.GroupDeletionRequest.findById(requestId).lean();
    if (!request || request.status !== "REFUNDING" || request.contributionRefunds.some((item) => !["PROCESSED", "SIMULATED"].includes(item.status))) return [];
    const users = await models.User.find({ _id: { $in: request.memberVotes.filter((vote) => vote.contributionAmountCents > 0 && vote.receiptEmailStatus !== "SENT").map((vote) => vote.user) } }).select("username email").lean();
    const usersById = new Map(users.map((user) => [String(user._id), user]));
    return request.memberVotes.filter((vote) => vote.contributionAmountCents > 0 && vote.receiptEmailStatus !== "SENT").map((vote) => ({
      userId: String(vote.user),
      username: usersById.get(String(vote.user))?.username ?? vote.username,
      email: usersById.get(String(vote.user))?.email,
      groupName: request.groupName,
      amountCents: vote.contributionAmountCents,
      simulated: request.contributionRefunds.filter((item) => String(item.user) === String(vote.user)).every((item) => item.mode === "MOCK"),
      refundReference: request.contributionRefunds.find((item) => String(item.user) === String(vote.user))?.refundReference ?? `SNPL-${request._id}-${vote.user}`,
    }));
  };

  const markGroupDeletionReceiptSent = async ({ requestId, userId }) =>
    models.GroupDeletionRequest.updateOne({ _id: requestId, status: "REFUNDING", "memberVotes.user": userId }, { $set: { "memberVotes.$.receiptEmailStatus": "SENT" } });

  const completeGroupDeletion = async ({ requestId, now = new Date() }) => {
    const session = await startSession();
    let result;
    try {
      await session.withTransaction(async () => {
        const request = await models.GroupDeletionRequest.findById(requestId).session(session);
        if (!request) { result = { kind: "not-found" }; return; }
        if (request.status === "COMPLETED") { result = { kind: "replayed", request: request.toObject() }; return; }
        if (request.status !== "REFUNDING" || request.contributionRefunds.some((item) => !["PROCESSED", "SIMULATED"].includes(item.status)) || request.memberVotes.some((vote) => vote.receiptEmailStatus !== "SENT")) { result = { kind: "not-ready" }; return; }
        const account = await models.GroupAccount.findOne({ group: request.group }).session(session).lean();
        if (!account || account.balanceCents !== 0) { result = { kind: "balance-mismatch" }; return; }
        request.status = "COMPLETED";
        request.completedAt = now;
        await request.save({ session });
        for (const vote of request.memberVotes) {
          const amount = (vote.contributionAmountCents / 100).toFixed(2);
          await models.Notification.create([{
            recipient: vote.user,
            actor: request.owner,
            type: "GROUP_REIMBURSEMENT_COMPLETE",
            title: "Group deleted and reimbursement complete",
            message: vote.contributionAmountCents > 0
              ? `${request.groupName} was deleted. Your R${amount} contribution was reimbursed${request.contributionRefunds.some((refund) => String(refund.user) === String(vote.user) && refund.mode === "PAYSTACK_TEST") ? " through Paystack TEST" : " (simulated)"}. A receipt was sent to your email.`
              : `${request.groupName} was deleted after all members accepted. You had no contributions to reimburse.`,
            group: request.group,
            groupDeletionRequest: request._id,
          }], { session });
        }
        await models.GroupAccount.deleteOne({ group: request.group }, { session });
        await models.GroupMembership.deleteMany({ group: request.group }, { session });
        await models.GroupInvitation.deleteMany({ group: request.group }, { session });
        await models.Group.deleteOne({ _id: request.group, status: "CLOSING" }, { session });
        await writeAuditEvent({ userId: request.owner, role: "user", method: "DELETE", path: `/api/v1/groups/${request.group}`, statusCode: 200, action: "group.deleted_after_reimbursement", resourceType: "group", resourceId: request.group }, session);
        result = { kind: "completed", request: request.toObject() };
      });
    } finally { await session.endSession(); }
    return result;
  };

  const findIdempotentResult = async ({ ownerId, idempotencyKey, requestHash }) => {
    const group = await models.Group.findOne({ owner: ownerId, creationIdempotencyKey: idempotencyKey })
      .select("+creationRequestHash")
      .lean();
    if (!group) return null;
    if (group.creationRequestHash !== requestHash) return { kind: "conflict" };

    const account = await models.GroupAccount.findOne({ group: group._id }).lean();
    if (!account) {
      throw new Error("Group account provisioning invariant was violated.");
    }

    return { kind: "replayed", group, account };
  };

  const createGroupWithProvisioning = async ({
    ownerId,
    role,
    group,
    accountName,
    idempotencyKey,
    requestHash,
  }) => {
    const session = await startSession();
    let result;
    let duplicateIdempotencyKey = false;

    try {
      await session.withTransaction(async () => {
        const owner = await models.User.findOne({
          _id: ownerId,
          verified: true,
          suspended: false,
        })
          .select("_id role")
          .session(session)
          .lean();

        if (!owner) {
          result = { kind: "ineligible" };
          return;
        }

        const existing = await models.Group.findOne({
          owner: ownerId,
          creationIdempotencyKey: idempotencyKey,
        })
          .select("+creationRequestHash")
          .session(session)
          .lean();

        if (existing) {
          if (existing.creationRequestHash !== requestHash) {
            result = { kind: "conflict" };
            return;
          }

          const existingAccount = await models.GroupAccount.findOne({ group: existing._id })
            .session(session)
            .lean();
          if (!existingAccount) {
            throw new Error("Group account provisioning invariant was violated.");
          }
          result = { kind: "replayed", group: existing, account: existingAccount };
          return;
        }

        const groupDocument = new models.Group({
          ...group,
          owner: ownerId,
          currentMemberCount: 1,
          visibility: "PUBLIC",
          status: "PROVISIONING",
          creationIdempotencyKey: idempotencyKey,
          creationRequestHash: requestHash,
        });
        await groupDocument.save({ session });

        const accountDocument = new models.GroupAccount({
          group: groupDocument._id,
          accountName,
          currency: group.currency,
          balanceCents: 0,
          status: "PROVISIONING",
        });
        await accountDocument.save({ session });

        const ownerMembership = new models.GroupMembership({
          group: groupDocument._id,
          user: ownerId,
          status: "APPROVED",
          isCurrent: true,
        });
        await ownerMembership.save({ session });

        accountDocument.status = "ACTIVE";
        await accountDocument.save({ session });
        groupDocument.status = "ACTIVE";
        await groupDocument.save({ session });

        await writeAuditEvent({
          userId: ownerId,
          role: owner.role || role,
          method: "POST",
          path: "/api/v1/groups",
          statusCode: 201,
          action: "group.created",
          resourceType: "group",
          resourceId: groupDocument._id,
        }, session);

        result = {
          kind: "created",
          group: groupDocument.toObject(),
          account: accountDocument.toObject(),
        };
      });
    } catch (error) {
      if (!isIdempotencyDuplicateKey(error)) throw error;
      duplicateIdempotencyKey = true;
    } finally {
      await session.endSession();
    }

    if (duplicateIdempotencyKey) {
      const existingResult = await findIdempotentResult({ ownerId, idempotencyKey, requestHash });
      if (existingResult) return existingResult;
      throw new Error("Unable to resolve the idempotent group creation result.");
    }

    return result;
  };

  return { createGroupWithProvisioning, discoverGroups, listMyGroups, getPublicGroup, createPendingContribution, saveContributionCheckout, getContributionForVerification, completePaystackTestContribution, failPaystackTestContribution, searchInviteCandidates, createInvitation, updateInvitationEmailStatus, respondToInvitation, requestMembership, listMembershipRequests, decideMembership, startGroupDeletionRequest, decideGroupDeletionRequest, resendGroupDeletionRequest, getGroupDeletionRequest, listGroupDeletionRefundWork, listGroupDeletionRequestsForProcessing, retryGroupDeletionRefunds, updateGroupDeletionRefundStatus, listGroupDeletionReceipts, markGroupDeletionReceiptSent, completeGroupDeletion };
};

const groupRepository = createGroupRepository();
export const createGroupWithProvisioning = (...args) => groupRepository.createGroupWithProvisioning(...args);
export const discoverGroups = (...args) => groupRepository.discoverGroups(...args);
export const listMyGroups = (...args) => groupRepository.listMyGroups(...args);
export const getPublicGroup = (...args) => groupRepository.getPublicGroup(...args);
export const createPendingContribution = (...args) => groupRepository.createPendingContribution(...args);
export const saveContributionCheckout = (...args) => groupRepository.saveContributionCheckout(...args);
export const getContributionForVerification = (...args) => groupRepository.getContributionForVerification(...args);
export const completePaystackTestContribution = (...args) => groupRepository.completePaystackTestContribution(...args);
export const failPaystackTestContribution = (...args) => groupRepository.failPaystackTestContribution(...args);
export const searchInviteCandidates = (...args) => groupRepository.searchInviteCandidates(...args);
export const createInvitation = (...args) => groupRepository.createInvitation(...args);
export const updateInvitationEmailStatus = (...args) => groupRepository.updateInvitationEmailStatus(...args);
export const respondToInvitation = (...args) => groupRepository.respondToInvitation(...args);
export const requestMembership = (...args) => groupRepository.requestMembership(...args);
export const listMembershipRequests = (...args) => groupRepository.listMembershipRequests(...args);
export const decideMembership = (...args) => groupRepository.decideMembership(...args);
export const startGroupDeletionRequest = (...args) => groupRepository.startGroupDeletionRequest(...args);
export const decideGroupDeletionRequest = (...args) => groupRepository.decideGroupDeletionRequest(...args);
export const resendGroupDeletionRequest = (...args) => groupRepository.resendGroupDeletionRequest(...args);
export const getGroupDeletionRequest = (...args) => groupRepository.getGroupDeletionRequest(...args);
export const listGroupDeletionRefundWork = (...args) => groupRepository.listGroupDeletionRefundWork(...args);
export const listGroupDeletionRequestsForProcessing = (...args) => groupRepository.listGroupDeletionRequestsForProcessing(...args);
export const retryGroupDeletionRefunds = (...args) => groupRepository.retryGroupDeletionRefunds(...args);
export const updateGroupDeletionRefundStatus = (...args) => groupRepository.updateGroupDeletionRefundStatus(...args);
export const listGroupDeletionReceipts = (...args) => groupRepository.listGroupDeletionReceipts(...args);
export const markGroupDeletionReceiptSent = (...args) => groupRepository.markGroupDeletionReceiptSent(...args);
export const completeGroupDeletion = (...args) => groupRepository.completeGroupDeletion(...args);
export { createGroupRepository };
export default { createGroupWithProvisioning, discoverGroups, getPublicGroup, requestMembership, listMembershipRequests, decideMembership };
