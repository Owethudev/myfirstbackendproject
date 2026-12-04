import mongoose, { Schema } from "mongoose";

export const NOTIFICATION_TYPES = ["GROUP_INVITATION", "GROUP_MEMBERSHIP_REQUEST", "GROUP_DELETION_CONSENT", "GROUP_DELETION_UPDATE", "GROUP_REIMBURSEMENT_COMPLETE"];

const notificationSchema = new Schema({
  recipient: { type: Schema.Types.ObjectId, ref: "User", required: true, immutable: true },
  actor: { type: Schema.Types.ObjectId, ref: "User", default: null, immutable: true },
  type: { type: String, enum: NOTIFICATION_TYPES, required: true, immutable: true },
  title: { type: String, required: true, trim: true, maxlength: 120 },
  message: { type: String, required: true, trim: true, maxlength: 300 },
  group: { type: Schema.Types.ObjectId, ref: "Group", required: true, immutable: true },
  invitation: { type: Schema.Types.ObjectId, ref: "GroupInvitation", default: null, immutable: true },
  groupDeletionRequest: { type: Schema.Types.ObjectId, ref: "GroupDeletionRequest", default: null, immutable: true },
  readAt: { type: Date, default: null },
}, { timestamps: true });

notificationSchema.index({ recipient: 1, createdAt: -1 });
notificationSchema.index({ recipient: 1, readAt: 1, createdAt: -1 });
notificationSchema.index({ recipient: 1, invitation: 1 }, { unique: true, partialFilterExpression: { invitation: { $type: "objectId" } }, name: "one_invitation_notification_per_recipient" });
notificationSchema.index({ recipient: 1, groupDeletionRequest: 1, type: 1 }, { unique: true, partialFilterExpression: { groupDeletionRequest: { $type: "objectId" }, type: "GROUP_DELETION_CONSENT" }, name: "one_deletion_consent_notification_per_member" });

export const Notification = mongoose.model("Notification", notificationSchema);
