import { handleControllerError } from "../utils/controllerResponse.js";
import { createGroup as createGroupService } from "../services/group.service.js";

const sendResult = (res, result) => res.status(result.statusCode).json(result.payload);

export const createGroupController = (service = { create: createGroupService }) => ({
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
});
