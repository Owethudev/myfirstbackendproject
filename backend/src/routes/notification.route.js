import { Router } from "express";
import authorize from "../middleware/authorize.middleware.js";
import { createNotificationController } from "../controllers/notification.controller.js";

export const createNotificationRouter = (service) => {
  const router = Router();
  const controller = createNotificationController(service);
  router.get("/", authorize("user", "admin"), controller.list);
  router.patch("/read", authorize("user", "admin"), controller.markAllRead);
  router.patch("/:notificationId/read", authorize("user", "admin"), controller.markRead);
  return router;
};

export default createNotificationRouter();
