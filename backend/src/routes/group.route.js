import { Router } from "express";
import authorize from "../middleware/authorize.middleware.js";
import { createGroupController } from "../controllers/group.controller.js";

export const createGroupRouter = (service) => {
  const router = Router();
  const controller = createGroupController(service);

  // Public group details and discovery are also available to guests.
  router.get("/", controller.discover);
  router.get("/:groupId", controller.details);
  router.post("/", authorize("user", "admin"), controller.create);
  router.post("/:groupId/contributions", authorize("user", "admin"), controller.contribute);
  router.post("/:groupId/membership-requests", authorize("user", "admin"), controller.requestMembership);
  router.get("/:groupId/membership-requests", authorize("user", "admin"), controller.listMembershipRequests);
  router.patch("/:groupId/membership-requests/:requestId", authorize("user", "admin"), controller.decideMembership);

  return router;
};

export default createGroupRouter();
