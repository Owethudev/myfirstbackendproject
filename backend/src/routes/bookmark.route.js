import { Router } from "express";
import authorize from "../middleware/authorize.middleware.js";
import { createBookmarkService } from "../services/bookmark.service.js";
import { handleControllerError } from "../utils/controllerResponse.js";

export const createBookmarkRouter = (service = createBookmarkService()) => {
  const router = Router();
  router.use((_req, res, next) => {
    res.set("Cache-Control", "private, no-store");
    next();
  });
  router.use(authorize("user", "admin"));

  const handle = (fn) => async (req, res) => {
    try {
      const result = await fn(req);
      return res.status(result.statusCode).json(result.payload);
    } catch (error) {
      return handleControllerError(res, error, "Unable to update or load saved projects.");
    }
  };

  router.get("/", handle((req) => service.list(req.user, req.query.page)));
  router.get("/status", handle((req) => service.statuses(req.user, req.query.ids)));
  router.post("/:postId", handle((req) => service.save(req.user, req.params.postId)));
  router.delete("/:postId", handle((req) => service.remove(req.user, req.params.postId)));
  return router;
};

export default createBookmarkRouter();
