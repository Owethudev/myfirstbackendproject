import mongoose from "mongoose";
import { GroupAccount } from "../models/groupAccount.model.js";
import { GroupContribution } from "../models/groupContribution.model.js";
import { GroupInvitation } from "../models/groupInvitation.model.js";
import { GroupMembership } from "../models/groupMembership.model.js";
import { Group } from "../models/group.model.js";
import { Notification } from "../models/notification.model.js";
import { User } from "../models/user.model.js";
import { createAuditEvent } from "./audit.repository.js";

const DEFAULT_MODELS = { Group, GroupAccount, GroupContribution, GroupInvitation, GroupMembership, Notification, User };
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

  const getPublicGroup = async ({ groupId, userId }) => {
    const group = await models.Group.findOne({
      _id: groupId,
      visibility: "PUBLIC",
      status: { $in: ["ACTIVE", "SUSPENDED", "ARCHIVED"] },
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

        const group = await models.Group.findOne({ _id: groupId, visibility: "PUBLIC", status: "ACTIVE" }).select("targetAmountCents currency").session(session).lean();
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
          message: `${inviter.username} invited you to join ${group.name}. Accepting sends a request to the group owner for approval.`,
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

        const group = await models.Group.findOne({ _id: invitation.group, status: "ACTIVE" }).select("owner name").session(session).lean();
        if (!group) { result = { kind: "not-found" }; return; }
        let membershipStatus = null;
        if (decision === "ACCEPTED") {
          const currentMembership = await models.GroupMembership.findOne({ group: invitation.group, user: invitation.invitee, isCurrent: true }).session(session).lean();
          if (currentMembership) {
            membershipStatus = currentMembership.status;
          } else {
            const [membership] = await models.GroupMembership.create([{
              group: invitation.group,
              user: invitation.invitee,
              status: "PENDING",
              isCurrent: true,
            }], { session });
            membershipStatus = membership.status;
            await models.Notification.create([{
              recipient: group.owner,
              actor: invitation.invitee,
              type: "GROUP_MEMBERSHIP_REQUEST",
              title: "Membership request",
              message: `A member accepted an invitation to join ${group.name}. Review the pending request.`,
              group: invitation.group,
              invitation: null,
            }], { session });
            await writeAuditEvent({
              userId: userId || invitation.invitee,
              role: userId ? "user" : "guest",
              method: "POST",
              path: `/api/v1/groups/${invitation.group}/membership-requests`,
              statusCode: 201,
              action: "group.membership_requested_via_invitation",
              resourceType: "group",
              resourceId: invitation.group,
            }, session);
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

  return { createGroupWithProvisioning, discoverGroups, getPublicGroup, createPendingContribution, saveContributionCheckout, getContributionForVerification, completePaystackTestContribution, failPaystackTestContribution, searchInviteCandidates, createInvitation, updateInvitationEmailStatus, respondToInvitation, requestMembership, listMembershipRequests, decideMembership };
};

const groupRepository = createGroupRepository();
export const createGroupWithProvisioning = (...args) => groupRepository.createGroupWithProvisioning(...args);
export const discoverGroups = (...args) => groupRepository.discoverGroups(...args);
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
export { createGroupRepository };
export default { createGroupWithProvisioning, discoverGroups, getPublicGroup, requestMembership, listMembershipRequests, decideMembership };
