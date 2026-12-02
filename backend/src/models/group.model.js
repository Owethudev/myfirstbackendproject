import { randomUUID } from "node:crypto";
import mongoose, { Schema } from "mongoose";

export const GROUP_CURRENCIES = ["ZAR"];
export const GROUP_VISIBILITIES = ["PUBLIC"];
export const GROUP_STATUSES = ["PROVISIONING", "ACTIVE", "SUSPENDED", "ARCHIVED"];

const isSafeIntegerAtLeast = (minimum) => (value) =>
  Number.isSafeInteger(value) && value >= minimum;

const groupSchema = new Schema(
  {
    groupReference: {
      type: String,
      required: true,
      unique: true,
      immutable: true,
      default: () => randomUUID(),
    },
    name: {
      type: String,
      required: true,
      trim: true,
      minlength: 2,
      maxlength: 80,
    },
    description: {
      type: String,
      trim: true,
      maxlength: 2000,
      default: "",
    },
    category: {
      type: String,
      trim: true,
      maxlength: 64,
      default: null,
    },
    owner: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: false,
    },
    targetAmountCents: {
      type: Number,
      required: true,
      min: 1,
      validate: {
        validator: isSafeIntegerAtLeast(1),
        message: "Target amount must be a positive whole number of cents.",
      },
    },
    currency: {
      type: String,
      enum: GROUP_CURRENCIES,
      default: "ZAR",
      immutable: true,
    },
    maxMembers: {
      type: Number,
      required: true,
      min: 1,
      validate: {
        validator: isSafeIntegerAtLeast(1),
        message: "Maximum members must be a positive whole number.",
      },
    },
    currentMemberCount: {
      type: Number,
      min: 1,
      default: 1,
      validate: [
        {
          validator: isSafeIntegerAtLeast(1),
          message: "Current member count must be a positive whole number.",
        },
        {
          validator(value) {
            return value <= this.maxMembers;
          },
          message: "Current member count cannot exceed group capacity.",
        },
      ],
    },
    visibility: {
      type: String,
      enum: GROUP_VISIBILITIES,
      default: "PUBLIC",
    },
    status: {
      type: String,
      enum: GROUP_STATUSES,
      default: "PROVISIONING",
    },
  },
  { timestamps: true },
);

groupSchema.index({ visibility: 1, status: 1, createdAt: -1 });
groupSchema.index({ owner: 1, createdAt: -1 });

export const Group = mongoose.model("Group", groupSchema);
