import { Comment } from "../models/comment.model.js";
import { Post } from "../models/post.model.js";

const findPostById = (id) =>
  Post.findById(id).select("_id moderationStatus commentCount").lean();

const createComment = (payload) => Comment.create(payload);

const findCommentsByPost = ({ postId, skip, limit }) =>
  Comment.find({ post: postId })
    .sort({ createdAt: -1, _id: -1 })
    .skip(skip)
    .limit(limit)
    .populate({ path: "author", select: "username" })
    .lean();

const findCommentById = (id) =>
  Comment.findById(id).select("_id author post").lean();

const updateCommentByOwner = ({ id, authorId, content }) =>
  Comment.findOneAndUpdate(
    { _id: id, author: authorId },
    { $set: { content } },
    { new: true, runValidators: true },
  )
    .populate({ path: "author", select: "username" })
    .lean();

const deleteCommentByOwner = ({ id, authorId }) =>
  Comment.findOneAndDelete({ _id: id, author: authorId }).lean();

const deleteCommentById = (id) => Comment.findByIdAndDelete(id);

const deleteCommentsForPost = (postId) => Comment.deleteMany({ post: postId });

const adjustPostCommentCount = (postId, amount) =>
  Post.findByIdAndUpdate(postId, { $inc: { commentCount: amount } }, {
    new: true,
    projection: "commentCount",
  }).lean();

export {
  adjustPostCommentCount,
  createComment,
  deleteCommentByOwner,
  deleteCommentById,
  deleteCommentsForPost,
  findCommentById,
  findCommentsByPost,
  findPostById,
  updateCommentByOwner,
};
