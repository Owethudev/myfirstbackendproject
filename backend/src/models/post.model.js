import mongoose, { Schema } from "mongoose";

export const POST_MODERATION_STATUSES = ["pending", "approved", "removed"];

// This shape tells the database what one post must look like.
const postSchema = new Schema(
    {
       name: {
            type: String,
            trim: true,
        },

        description: {
              type: String,
              trim: true,
        },

        portfolio: {
            type: String,
            trim: true,
        },

        ownerId: {
            type: Schema.Types.ObjectId,
            ref: "User",
            immutable: true,
        },
        author: {
            type: String,
            trim: true,
            default: "Unknown",
        },
        commentCount: {
            type: Number,
            min: 0,
            default: 0,
        },
        reported: {
            type: Boolean,
            default: false,
        },
        reportReason: {
            type: String,
            default: null,
        },
        moderationStatus: {
            type: String,
            enum: POST_MODERATION_STATUSES,
            default: "approved",
        },
    },

    {
        timestamps: true,
    }
);

postSchema.index({ createdAt: -1 });
postSchema.index({ reported: 1, createdAt: -1 });

export const Post = mongoose.model("Post", postSchema);
