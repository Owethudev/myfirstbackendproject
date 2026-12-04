import mongoose, { Schema } from "mongoose";

export const GROUP_CONTRIBUTION_STATUSES = ["PENDING", "COMPLETED", "FAILED", "REFUND_PENDING", "REFUNDED", "REFUND_FAILED"];
export const GROUP_CONTRIBUTION_MODES = ["MOCK", "PAYSTACK_TEST"];

const groupContributionSchema = new Schema({
  group: { type: Schema.Types.ObjectId, ref: "Group", required: true, immutable: true },
  user: { type: Schema.Types.ObjectId, ref: "User", required: true, immutable: true },
  amountCents: {
    type: Number,
    required: true,
    min: 1,
    validate: {
      validator: (value) => Number.isSafeInteger(value) && value > 0,
      message: "Contribution amount must be positive whole cents.",
    },
  },
  currency: { type: String, enum: ["ZAR"], default: "ZAR", immutable: true },
  status: { type: String, enum: GROUP_CONTRIBUTION_STATUSES, default: "COMPLETED" },
  mode: { type: String, enum: GROUP_CONTRIBUTION_MODES, default: "MOCK", immutable: true },
  idempotencyKey: { type: String, required: true, minlength: 8, maxlength: 128, immutable: true },
  paymentReference: { type: String, default: null, immutable: true, select: false },
  checkoutUrl: { type: String, default: null, select: false },
  refundReference: { type: String, default: null, select: false },
  refundStatus: { type: String, enum: ["PENDING", "PROCESSED", "FAILED", "SIMULATED", null], default: null },
  verifiedAt: { type: Date, default: null },
}, { timestamps: true });

groupContributionSchema.index({ group: 1, user: 1, idempotencyKey: 1 }, { unique: true, name: "unique_group_contribution_idempotency" });
groupContributionSchema.index({ group: 1, createdAt: -1 });
groupContributionSchema.index({ user: 1, createdAt: -1 });
groupContributionSchema.index({ paymentReference: 1 }, { unique: true, partialFilterExpression: { paymentReference: { $type: "string" } }, name: "unique_group_contribution_payment_reference" });

export const GroupContribution = mongoose.model("GroupContribution", groupContributionSchema);
