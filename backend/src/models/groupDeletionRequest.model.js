import mongoose, { Schema } from "mongoose";

export const GROUP_DELETION_STATUSES = ["CONSENT_PENDING", "CONSENT_DECLINED", "REFUNDING", "REFUND_FAILED", "COMPLETED"];
export const GROUP_DELETION_VOTE_STATUSES = ["PENDING", "ACCEPTED", "DECLINED"];
export const GROUP_DELETION_REFUND_STATUSES = ["NOT_STARTED", "PENDING", "PROCESSED", "FAILED", "SIMULATED"];

const memberVoteSchema = new Schema({
  user: { type: Schema.Types.ObjectId, ref: "User", required: true },
  username: { type: String, required: true, maxlength: 40 },
  contributionAmountCents: { type: Number, required: true, min: 0 },
  status: { type: String, enum: GROUP_DELETION_VOTE_STATUSES, required: true },
  decidedAt: { type: Date, default: null },
  receiptEmailStatus: { type: String, enum: ["PENDING", "SENT"], default: "PENDING" },
}, { _id: false });

const contributionRefundSchema = new Schema({
  contribution: { type: Schema.Types.ObjectId, ref: "GroupContribution", required: true },
  user: { type: Schema.Types.ObjectId, ref: "User", required: true },
  amountCents: { type: Number, required: true, min: 1 },
  mode: { type: String, enum: ["MOCK", "PAYSTACK_TEST"], required: true },
  paymentReference: { type: String, default: null, select: false },
  refundReference: { type: String, default: null },
  status: { type: String, enum: GROUP_DELETION_REFUND_STATUSES, default: "NOT_STARTED" },
}, { _id: false });

const groupDeletionRequestSchema = new Schema({
  group: { type: Schema.Types.ObjectId, ref: "Group", required: true, immutable: true, unique: true },
  groupName: { type: String, required: true, maxlength: 80, immutable: true },
  owner: { type: Schema.Types.ObjectId, ref: "User", required: true, immutable: true },
  status: { type: String, enum: GROUP_DELETION_STATUSES, default: "CONSENT_PENDING" },
  totalAmountCents: { type: Number, required: true, min: 1 },
  memberVotes: { type: [memberVoteSchema], required: true },
  contributionRefunds: { type: [contributionRefundSchema], required: true },
  completedAt: { type: Date, default: null },
}, { timestamps: true });

groupDeletionRequestSchema.index({ status: 1, updatedAt: 1 });
groupDeletionRequestSchema.index({ "memberVotes.user": 1, status: 1 });

export const GroupDeletionRequest = mongoose.model("GroupDeletionRequest", groupDeletionRequestSchema);
