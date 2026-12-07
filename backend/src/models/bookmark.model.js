import mongoose, { Schema } from "mongoose";

const bookmarkSchema = new Schema({
  // A deterministic key makes two saves for the same account/project one record,
  // even if the optional secondary indexes have not been created yet.
  _id: { type: String, required: true },
  owner: { type: Schema.Types.ObjectId, ref: "User", required: true, immutable: true },
  post: { type: Schema.Types.ObjectId, ref: "Post", required: true, immutable: true },
}, { timestamps: { createdAt: true, updatedAt: false } });

bookmarkSchema.index({ owner: 1, createdAt: -1, _id: -1 });
bookmarkSchema.index({ owner: 1, post: 1 });

export const Bookmark = mongoose.model("Bookmark", bookmarkSchema);
