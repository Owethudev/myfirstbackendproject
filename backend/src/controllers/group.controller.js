import { handleControllerError } from "../utils/controllerResponse.js";
import { groupService as defaultGroupService } from "../services/group.service.js";

const sendResult = (res, result) => res.status(result.statusCode).json(result.payload);

const logGroupReadFailure = (operation, error) => {
  console.error(`Group ${operation} failed.`, {
    errorName: error instanceof Error ? error.name : "UnknownError",
    errorCode: error && typeof error === "object" && "code" in error ? error.code : undefined,
    errorMessage: error instanceof Error ? error.message : "Unknown error",
  });
};

export const createGroupController = (service = defaultGroupService) => ({
  create: async (req, res) => {
    try {
      const result = await service.create(
        req.user,
        req.body,
        req.get("Idempotency-Key"),
      );
      return sendResult(res, result);
    } catch (error) {
      return handleControllerError(res, error, "Unable to create group.");
    }
  },
  contribute: async (req, res) => {
    try {
      const result = await service.contribute(req.user, req.params.groupId, req.body, req.get("Idempotency-Key"));
      return sendResult(res, result);
    } catch (error) {
      return handleControllerError(res, error, "Unable to start Paystack test payment.");
    }
  },
  verifyContribution: async (req, res) => {
    try {
      return sendResult(res, await service.verifyContribution(req.user, req.params.groupId, req.body));
    } catch (error) {
      return handleControllerError(res, error, "Unable to verify Paystack test payment.");
    }
  },
  discover: async (req, res) => {
    try { return sendResult(res, await service.discover(req.query)); }
    catch (error) {
      logGroupReadFailure("discovery", error);
      return handleControllerError(res, error, "Unable to discover groups.");
    }
  },
  mine: async (req, res) => {
    try { return sendResult(res, await service.mine(req.user, req.query)); }
    catch (error) {
      logGroupReadFailure("my groups lookup", error);
      return handleControllerError(res, error, "Unable to load your groups.");
    }
  },
  details: async (req, res) => {
    try { return sendResult(res, await service.getDetails(req.user, req.params.groupId)); }
    catch (error) {
      logGroupReadFailure("detail lookup", error);
      return handleControllerError(res, error, "Unable to load group.");
    }
  },
  searchInviteCandidates: async (req, res) => {
    try { return sendResult(res, await service.searchInviteCandidates(req.user, req.params.groupId, req.query)); }
    catch (error) { return handleControllerError(res, error, "Unable to search SNPL members."); }
  },
  inviteUser: async (req, res) => {
    try { return sendResult(res, await service.inviteUser(req.user, req.params.groupId, req.body)); }
    catch (error) { return handleControllerError(res, error, "Unable to send group invitation."); }
  },
  respondToInvitation: async (req, res) => {
    try { return sendResult(res, await service.respondToInvitation(req.user, req.params.invitationId, req.body)); }
    catch (error) { return handleControllerError(res, error, "Unable to respond to group invitation."); }
  },
  requestMembership: async (req, res) => {
    try { return sendResult(res, await service.requestToJoin(req.user, req.params.groupId)); }
    catch (error) { return handleControllerError(res, error, "Unable to submit membership request."); }
  },
  listMembershipRequests: async (req, res) => {
    try { return sendResult(res, await service.getMembershipRequests(req.user, req.params.groupId)); }
    catch (error) { return handleControllerError(res, error, "Unable to load membership requests."); }
  },
  decideMembership: async (req, res) => {
    try { return sendResult(res, await service.decideRequest(req.user, req.params.groupId, req.params.requestId, req.body)); }
    catch (error) { return handleControllerError(res, error, "Unable to update membership request."); }
  },
  startDeletionRequest: async (req, res) => {
    try { return sendResult(res, await service.startDeletionRequest(req.user, req.params.groupId)); }
    catch (error) { return handleControllerError(res, error, "Unable to request group deletion."); }
  },
  decideDeletionRequest: async (req, res) => {
    try { return sendResult(res, await service.decideDeletionRequest(req.user, req.params.requestId, req.body)); }
    catch (error) { return handleControllerError(res, error, "Unable to respond to group deletion request."); }
  },
  getDeletionRequest: async (req, res) => {
    try { return sendResult(res, await service.getDeletionRequest(req.user, req.params.groupId)); }
    catch (error) { return handleControllerError(res, error, "Unable to load group deletion request."); }
  },
  resendDeletionRequest: async (req, res) => {
    try { return sendResult(res, await service.resendDeletionRequest(req.user, req.params.groupId, req.params.requestId, req.body)); }
    catch (error) { return handleControllerError(res, error, "Unable to resend group deletion request."); }
  },
  retryDeletionRefunds: async (req, res) => {
    try { return sendResult(res, await service.retryDeletionRefunds(req.user, req.params.groupId, req.params.requestId)); }
    catch (error) { return handleControllerError(res, error, "Unable to retry group refunds."); }
  },
});
