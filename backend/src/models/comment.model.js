import mongoose, { Schema } from "mongoose";

const commentSchema = new Schema(
  {
    post: {
      type: Schema.Types.ObjectId,
      ref: "Post",
      required: true,
      index: false,
    },
    author: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: false,
    },
    content: {
      type: String,
      required: true,
      trim: true,
      minlength: 1,
      maxlength: 5000,
    },
  },
  { timestamps: true },
);

commentSchema.index({ post: 1, createdAt: -1, _id: -1 });
commentSchema.index({ author: 1, createdAt: -1 });

export const Comment = mongoose.model("Comment", commentSchema);
