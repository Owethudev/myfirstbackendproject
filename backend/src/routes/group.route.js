import { Router } from "express";
import authorize from "../middleware/authorize.middleware.js";
import { paystackTestInitializeLimiter, paystackTestVerifyLimiter } from "../middleware/rateLimiter.middleware.js";
import { createGroupController } from "../controllers/group.controller.js";

export const createGroupRouter = (service) => {
  const router = Router();
  const controller = createGroupController(service);

  // Public group details and discovery are also available to guests.
  router.get("/", controller.discover);
  router.get("/mine", authorize("user", "admin"), controller.mine);
  router.post("/invitations/:invitationId/decision", controller.respondToInvitation);
  router.patch("/deletion-requests/:requestId/decision", authorize("user", "admin"), controller.decideDeletionRequest);
  router.get("/:groupId", controller.details);
  router.post("/", authorize("user", "admin"), controller.create);
  router.post("/:groupId/contributions", authorize("user", "admin"), paystackTestInitializeLimiter, controller.contribute);
  router.post("/:groupId/contributions/verify", authorize("user", "admin"), paystackTestVerifyLimiter, controller.verifyContribution);
  router.get("/:groupId/invite-candidates", authorize("user", "admin"), controller.searchInviteCandidates);
  router.post("/:groupId/invitations", authorize("user", "admin"), controller.inviteUser);
  router.post("/:groupId/membership-requests", authorize("user", "admin"), controller.requestMembership);
  router.get("/:groupId/membership-requests", authorize("user", "admin"), controller.listMembershipRequests);
  router.patch("/:groupId/membership-requests/:requestId", authorize("user", "admin"), controller.decideMembership);
  router.post("/:groupId/deletion-requests", authorize("user", "admin"), controller.startDeletionRequest);
  router.get("/:groupId/deletion-requests", authorize("user", "admin"), controller.getDeletionRequest);
  router.post("/:groupId/deletion-requests/:requestId/resend", authorize("user", "admin"), controller.resendDeletionRequest);
  router.post("/:groupId/deletion-requests/:requestId/retry-refunds", authorize("user", "admin"), controller.retryDeletionRefunds);

  return router;
};

export default createGroupRouter();
