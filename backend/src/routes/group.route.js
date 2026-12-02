import { Router } from "express";
import authorize from "../middleware/authorize.middleware.js";
import { createGroupController } from "../controllers/group.controller.js";

export const createGroupRouter = (service) => {
  const router = Router();
  const controller = createGroupController(service);

  router.post("/", authorize("user", "admin"), controller.create);

  return router;
};

export default createGroupRouter();
