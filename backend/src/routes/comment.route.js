import { Router } from "express";
import authorize from "../middleware/authorize.middleware.js";
import { commentWriteLimiter } from "../middleware/rateLimiter.middleware.js";
import { createCommentController } from "../controllers/comment.controller.js";

export const createCommentRouter = (service) => {
  const router = Router();
  const controller = createCommentController(service);
  router.route("/posts/:postId/comments")
    .get(controller.list)
    .post(authorize("user", "admin"), commentWriteLimiter, controller.create);
  router.route("/comments/:commentId")
    .patch(authorize("user", "admin"), commentWriteLimiter, controller.edit)
    .delete(authorize("user", "admin"), commentWriteLimiter, controller.remove);
  return router;
};

export default createCommentRouter();
