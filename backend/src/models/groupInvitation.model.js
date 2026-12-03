import mongoose, { Schema } from "mongoose";

export const GROUP_INVITATION_STATUSES = ["PENDING", "ACCEPTED", "REJECTED", "EXPIRED"];
export const GROUP_INVITATION_EMAIL_STATUSES = ["PENDING", "SENT", "FAILED"];

const groupInvitationSchema = new Schema({
  group: { type: Schema.Types.ObjectId, ref: "Group", required: true, immutable: true },
  inviter: { type: Schema.Types.ObjectId, ref: "User", required: true, immutable: true },
  invitee: { type: Schema.Types.ObjectId, ref: "User", required: true, immutable: true },
  status: { type: String, enum: GROUP_INVITATION_STATUSES, default: "PENDING" },
  tokenHash: { type: String, required: true, select: false },
  tokenExpiresAt: { type: Date, required: true },
  emailStatus: { type: String, enum: GROUP_INVITATION_EMAIL_STATUSES, default: "PENDING" },
  decidedAt: { type: Date, default: null },
}, { timestamps: true });

groupInvitationSchema.index({ group: 1, invitee: 1 }, {
  unique: true,
  partialFilterExpression: { status: "PENDING" },
  name: "one_pending_invitation_per_group_user",
});
groupInvitationSchema.index({ tokenHash: 1 }, { unique: true, name: "unique_group_invitation_token_hash" });
groupInvitationSchema.index({ invitee: 1, status: 1, createdAt: -1 });
groupInvitationSchema.index({ invitee: 1, tokenExpiresAt: 1, status: 1 });

export const GroupInvitation = mongoose.model("GroupInvitation", groupInvitationSchema);
