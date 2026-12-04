import { Notification } from "../models/notification.model.js";

export const listForRecipient = async ({ recipientId, limit = 30 }) => {
  const [items, unreadCount] = await Promise.all([
    Notification.find({ recipient: recipientId })
      .populate({ path: "group", select: "name" })
      .populate({ path: "invitation", select: "status" })
      .populate({ path: "groupDeletionRequest", select: "status memberVotes" })
      .sort({ createdAt: -1, _id: -1 })
      .limit(limit)
      .lean(),
    Notification.countDocuments({ recipient: recipientId, readAt: null }),
  ]);
  return { items, unreadCount };
};

export const markRead = async ({ notificationId, recipientId }) =>
  Notification.findOneAndUpdate(
    { _id: notificationId, recipient: recipientId },
    { $set: { readAt: new Date() } },
    { new: true },
  ).lean();

export const markAllRead = async ({ recipientId }) => Notification.updateMany(
  { recipient: recipientId, readAt: null },
  { $set: { readAt: new Date() } },
);

export default { listForRecipient, markRead, markAllRead };
