import { Post } from "../models/post.model.js";
import { Comment } from "../models/comment.model.js";

const createPost = async (payload) => Post.create(payload);

const findPosts = async ({ query, skip, limit, sort = { createdAt: -1 } }) => {
  const [items, totalItems] = await Promise.all([
    Post.find(query).sort(sort).skip(skip).limit(limit).lean(),
    Post.countDocuments(query),
  ]);

  return { items, totalItems };
};

const findPostById = async (id) => Post.findById(id);

const findPostByIdAndUpdate = async (id, updates) => Post.findByIdAndUpdate(id, updates, { new: true });

const deletePostById = async (id) => Post.findByIdAndDelete(id);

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
