import mongoose from "mongoose";
import { GroupAccount } from "../models/groupAccount.model.js";
import { GroupMembership } from "../models/groupMembership.model.js";
import { Group } from "../models/group.model.js";
import { User } from "../models/user.model.js";
import { createAuditEvent } from "./audit.repository.js";

const DEFAULT_MODELS = { Group, GroupAccount, GroupMembership, User };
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

  return { createGroupWithProvisioning };
};

const groupRepository = createGroupRepository();
export const createGroupWithProvisioning = (...args) => groupRepository.createGroupWithProvisioning(...args);
export { createGroupRepository };
export default { createGroupWithProvisioning };
