import { handleControllerError } from "../utils/controllerResponse.js";
import {
  createComment as createCommentService,
  deleteComment as deleteCommentService,
  getComments as getCommentsService,
  updateComment as updateCommentService,
} from "../services/comment.service.js";

const sendResult = (res, result) => res.status(result.statusCode).json(result.payload);

export const createCommentController = (service = {
  create: createCommentService,
  list: getCommentsService,
  edit: updateCommentService,
  remove: deleteCommentService,
}) => ({
  create: async (req, res) => {
    try {
      return sendResult(res, await service.create(req.params.postId, req.user, req.body));
    } catch (error) {
      return handleControllerError(res, error);
    }
  },
  list: async (req, res) => {
    try {
      return sendResult(res, await service.list(req.params.postId, req.query));
    } catch (error) {
      return handleControllerError(res, error);
    }
  },
  edit: async (req, res) => {
    try {
      return sendResult(res, await service.edit(req.params.commentId, req.user, req.body));
    } catch (error) {
      return handleControllerError(res, error);
    }
  },
  remove: async (req, res) => {
    try {
      return sendResult(res, await service.remove(req.params.commentId, req.user));
    } catch (error) {
      return handleControllerError(res, error);
    }
  },
});
