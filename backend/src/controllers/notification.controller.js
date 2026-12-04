import { handleControllerError } from "../utils/controllerResponse.js";
import { createNotificationService } from "../services/notification.service.js";

const send = (res, result) => res.status(result.statusCode).json(result.payload);

export const createNotificationController = (service = createNotificationService()) => ({
  list: async (req, res) => {
    try { return send(res, await service.list(req.user)); }
    catch (error) { return handleControllerError(res, error, "Unable to load notifications."); }
  },
  markRead: async (req, res) => {
    try { return send(res, await service.markRead(req.user, req.params.notificationId)); }
    catch (error) { return handleControllerError(res, error, "Unable to update notification."); }
  },
  markAllRead: async (req, res) => {
    try { return send(res, await service.markAllRead(req.user)); }
    catch (error) { return handleControllerError(res, error, "Unable to mark notifications as read."); }
  },
});

export default createNotificationController;
