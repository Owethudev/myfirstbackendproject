import mongoose, { Schema } from "mongoose";

export const GROUP_MEMBERSHIP_STATUSES = ["PENDING", "APPROVED", "REJECTED"];

const groupMembershipSchema = new Schema(
  {
    group: {
      type: Schema.Types.ObjectId,
      ref: "Group",
      required: true,
      index: false,
    },
    user: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: false,
    },
    status: {
      type: String,
      enum: GROUP_MEMBERSHIP_STATUSES,
      default: "PENDING",
    },
    // Rejected requests remain as history; each resubmission receives a new record.
    isCurrent: {
      type: Boolean,
      default: true,
    },
  },
  { timestamps: true },
);

groupMembershipSchema.pre("validate", function synchronizeCurrentMembershipState() {
  this.isCurrent = this.status !== "REJECTED";
});

groupMembershipSchema.index(
  { group: 1, user: 1 },
  {
    unique: true,
    partialFilterExpression: { isCurrent: true },
    name: "one_current_group_membership_per_user",
  },
);
groupMembershipSchema.index({ group: 1, status: 1, createdAt: -1 });
groupMembershipSchema.index({ user: 1, createdAt: -1 });

export const GroupMembership = mongoose.model("GroupMembership", groupMembershipSchema);
