import { Post } from "../models/post.model.js";
import { Comment } from "../models/comment.model.js";

const createPost = async (payload) => Post.create(payload);

const findPosts = async ({ query, skip, limit, sort = { createdAt: -1 }, bounded = false }) => {
  const find = Post.find(query).sort(bounded ? { ...sort, _id: -1 } : sort).skip(skip).limit(limit).lean();
  const count = Post.countDocuments(query);
  const [items, totalItems] = await Promise.all(bounded
    ? [find.maxTimeMS(2000), count.maxTimeMS(2000)]
    : [find, count]);
  return { items, totalItems };
};

const findPostById = async (id) => Post.findById(id);

const findPostByIdAndUpdate = async (id, updates, filter) => Post.findOneAndUpdate({ _id: id, ...filter }, updates, { new: true });

const deletePostById = async (id, filter) => Post.findOneAndDelete({ _id: id, ...filter });

const deleteCommentsForPost = async (id) => Comment.deleteMany({ post: id });

const savePost = async (post) => post.save();

export {
  createPost,
  findPosts,
  findPostById,
  findPostByIdAndUpdate,
  deletePostById,
  deleteCommentsForPost,
  savePost,
};

export default {
  createPost,
  findPosts,
  findPostById,
  findPostByIdAndUpdate,
  deletePostById,
  deleteCommentsForPost,
  savePost,
};
