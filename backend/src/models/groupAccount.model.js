import { randomUUID } from "node:crypto";
import mongoose, { Schema } from "mongoose";

export const GROUP_ACCOUNT_STATUSES = ["PROVISIONING", "ACTIVE", "SUSPENDED", "CLOSED"];

const groupAccountSchema = new Schema(
  {
    accountReference: {
      type: String,
      required: true,
      unique: true,
      immutable: true,
      default: () => randomUUID(),
    },
    group: {
      type: Schema.Types.ObjectId,
      ref: "Group",
      required: true,
      unique: true,
      immutable: true,
    },
    accountName: {
      type: String,
      required: true,
      trim: true,
      minlength: 2,
      maxlength: 100,
    },
    currency: {
      type: String,
      enum: ["ZAR"],
      default: "ZAR",
      immutable: true,
    },
    balanceCents: {
      type: Number,
      min: 0,
      default: 0,
      validate: {
        validator: (value) => Number.isSafeInteger(value) && value >= 0,
        message: "Account balance must be a nonnegative whole number of cents.",
      },
    },
    status: {
      type: String,
      enum: GROUP_ACCOUNT_STATUSES,
      default: "PROVISIONING",
    },
  },
  { timestamps: true },
);

export const GroupAccount = mongoose.model("GroupAccount", groupAccountSchema);
