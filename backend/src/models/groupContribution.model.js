import mongoose, { Schema } from "mongoose";

export const GROUP_CONTRIBUTION_STATUSES = ["COMPLETED"];
export const GROUP_CONTRIBUTION_MODES = ["MOCK"];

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
  status: { type: String, enum: GROUP_CONTRIBUTION_STATUSES, default: "COMPLETED", immutable: true },
  mode: { type: String, enum: GROUP_CONTRIBUTION_MODES, default: "MOCK", immutable: true },
  idempotencyKey: { type: String, required: true, minlength: 8, maxlength: 128, immutable: true },
}, { timestamps: true });

groupContributionSchema.index({ group: 1, user: 1, idempotencyKey: 1 }, { unique: true, name: "unique_group_contribution_idempotency" });
groupContributionSchema.index({ group: 1, createdAt: -1 });
groupContributionSchema.index({ user: 1, createdAt: -1 });

export const GroupContribution = mongoose.model("GroupContribution", groupContributionSchema);
