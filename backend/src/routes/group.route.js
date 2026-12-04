import { Router } from "express";
import authorize from "../middleware/authorize.middleware.js";
import { paystackTestInitializeLimiter, paystackTestVerifyLimiter } from "../middleware/rateLimiter.middleware.js";
import { createGroupController } from "../controllers/group.controller.js";

export const createGroupRouter = (service) => {
  const router = Router();
  const controller = createGroupController(service);

  // Public group details and discovery are also available to guests.
  router.get("/", controller.discover);
  router.post("/invitations/:invitationId/decision", controller.respondToInvitation);
  router.get("/:groupId", controller.details);
  router.post("/", authorize("user", "admin"), controller.create);
  router.post("/:groupId/contributions", authorize("user", "admin"), paystackTestInitializeLimiter, controller.contribute);
  router.post("/:groupId/contributions/verify", authorize("user", "admin"), paystackTestVerifyLimiter, controller.verifyContribution);
  router.get("/:groupId/invite-candidates", authorize("user", "admin"), controller.searchInviteCandidates);
  router.post("/:groupId/invitations", authorize("user", "admin"), controller.inviteUser);
  router.post("/:groupId/membership-requests", authorize("user", "admin"), controller.requestMembership);
  router.get("/:groupId/membership-requests", authorize("user", "admin"), controller.listMembershipRequests);
  router.patch("/:groupId/membership-requests/:requestId", authorize("user", "admin"), controller.decideMembership);

  return router;
};

export default createGroupRouter();
