import mongoose from "mongoose";
import { createError, createResult } from "../utils/controllerResponse.js";
import { listForRecipient, markRead, markAllRead } from "../repositories/notification.repository.js";

const validPrincipal = (principal) => Boolean(
  principal && ["user", "admin"].includes(principal.role) && mongoose.isObjectIdOrHexString(principal.id),
);

export const createNotificationService = ({ repository = { listForRecipient, markRead, markAllRead } } = {}) => ({
  list: async (principal) => {
    if (!validPrincipal(principal)) return createError(401, "Session expired.");
    const result = await repository.listForRecipient({ recipientId: principal.id, limit: 30 });
    return createResult(200, {
      success: true,
      data: result.items.map((item) => ({
        id: String(item._id),
        type: item.type,
        title: item.title,
        message: item.message,
        group: item.group ? { id: String(item.group._id), name: item.group.name } : null,
        invitationId: item.invitation?.status === "PENDING" ? String(item.invitation._id) : null,
        deletionRequestId: item.type === "GROUP_DELETION_CONSENT" &&
          ["CONSENT_PENDING", "CONSENT_DECLINED"].includes(item.groupDeletionRequest?.status) &&
          item.groupDeletionRequest.memberVotes?.some((vote) => String(vote.user) === String(principal.id) && vote.status === "PENDING")
          ? String(item.groupDeletionRequest._id)
          : null,
        read: Boolean(item.readAt),
        createdAt: item.createdAt,
      })),
      unreadCount: result.unreadCount,
    });
  },
  markRead: async (principal, notificationId) => {
    if (!validPrincipal(principal)) return createError(401, "Session expired.");
    if (!mongoose.isObjectIdOrHexString(notificationId)) return createError(400, "Invalid notification ID.");
    const notification = await repository.markRead({ notificationId, recipientId: principal.id });
    if (!notification) return createError(404, "Notification not found.");
    return createResult(200, { success: true, data: { id: String(notification._id), read: true, readAt: notification.readAt } });
  },
  markAllRead: async (principal) => {
    if (!validPrincipal(principal)) return createError(401, "Session expired.");
    const result = await repository.markAllRead({ recipientId: principal.id });
    return createResult(200, { success: true, data: { markedCount: result.modifiedCount ?? 0 } });
  },
});

const notificationService = createNotificationService();
export const listNotifications = (...args) => notificationService.list(...args);
export const markNotificationRead = (...args) => notificationService.markRead(...args);
