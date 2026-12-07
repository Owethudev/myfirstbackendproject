import { isPublicPost } from "../utils/publicPostVisibility.js";
import mongoose from "mongoose";
import * as commentRepository from "../repositories/comment.repository.js";
import { cacheService } from "./cache.service.js";
import { createError, createResult } from "../utils/controllerResponse.js";

const DEFAULT_MAX_COMMENT_LENGTH = 1000;
const MAX_CONFIGURED_COMMENT_LENGTH = 5000;
const MAX_PAGE_SIZE = 50;

export const getMaxCommentLength = () => {
  const configured = Number(process.env.MAX_COMMENT_LENGTH);
  return Number.isInteger(configured) && configured >= 1 && configured <= MAX_CONFIGURED_COMMENT_LENGTH
    ? configured
    : DEFAULT_MAX_COMMENT_LENGTH;
};

const parsePagination = (query = {}) => {
  const readInteger = (value, fallback) => {
    if (value === undefined) return fallback;
    if (typeof value !== "string" || !/^\d+$/.test(value)) return null;
    const parsed = Number(value);
    return Number.isSafeInteger(parsed) ? parsed : null;
  };

  const page = readInteger(query.page, 1);
  const limit = readInteger(query.limit, 20);
  if (!page || page < 1 || !limit || limit < 1 || limit > MAX_PAGE_SIZE) return null;
  const skip = (page - 1) * limit;
  if (!Number.isSafeInteger(skip)) return null;
  return { page, limit, skip };
};

const parseContent = (payload, allowedKeys = ["content"]) => {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) return null;
  const keys = Object.keys(payload);
  if (keys.length !== allowedKeys.length || keys.some((key) => !allowedKeys.includes(key))) return null;
  if (typeof payload.content !== "string") return null;
  const content = payload.content.trim();
  if (!content || content.length > getMaxCommentLength()) return null;
  return content;
};

const isObjectId = (value) =>
  typeof value === "string" && mongoose.isObjectIdOrHexString(value);

const safeComment = (comment) => {
  if (!comment) return null;
  const author = comment.author && typeof comment.author === "object"
    ? { id: String(comment.author._id), username: comment.author.username || "Former member" }
    : { id: String(comment.author), username: "Former member" };
  return {
    _id: String(comment._id),
    post: String(comment.post),
    content: comment.content,
    createdAt: comment.createdAt,
    updatedAt: comment.updatedAt,
    author,
  };
};

export const createCommentService = ({
  repository = commentRepository,
  cache = cacheService,
} = {}) => {
  const create = async (postId, principal, payload) => {
    if (!principal || !["user", "admin"].includes(principal.role) || !isObjectId(principal.id)) {
      return createError(401, "Session expired.");
    }
    if (!isObjectId(postId)) return createError(400, "Invalid post ID.");
    const content = parseContent(payload);
    if (!content) return createError(400, `Comment must contain 1 to ${getMaxCommentLength()} characters.`);

    const post = await repository.findPostById(postId);
    if (!isPublicPost(post)) return createError(404, "Post not found.");

    const comment = await repository.createComment({
      post: postId,
      author: principal.id,
      content,
    });
    let updatedPost;
    try {
      updatedPost = await repository.adjustPostCommentCount(postId, 1);
    } catch (error) {
      await repository.deleteCommentById(comment._id);
      throw error;
    }
    if (!updatedPost) {
      await repository.deleteCommentById(comment._id);
      return createError(404, "Post not found.");
    }
    await cache.invalidate("public-posts");

    return createResult(201, {
      success: true,
      comment: safeComment({ ...(comment.toObject?.() ?? comment), author: { _id: principal.id, username: principal.username } }),
      commentCount: updatedPost?.commentCount ?? (post.commentCount || 0) + 1,
    });
  };

  const list = async (postId, query = {}) => {
    if (!isObjectId(postId)) return createError(400, "Invalid post ID.");
    const pagination = parsePagination(query);
    if (!pagination) return createError(400, "Invalid pagination. Page must be positive and limit must be between 1 and 50.");
    const post = await repository.findPostById(postId);
    if (!isPublicPost(post)) return createError(404, "Post not found.");
    const comments = await repository.findCommentsByPost({ postId, ...pagination });
    return createResult(200, {
      success: true,
      currentPage: pagination.page,
      limit: pagination.limit,
      totalItems: post.commentCount || 0,
      totalPages: Math.max(Math.ceil((post.commentCount || 0) / pagination.limit), 1),
      hasNextPage: pagination.page * pagination.limit < (post.commentCount || 0),
      items: comments.map(safeComment),
    });
  };

  const edit = async (commentId, principal, payload) => {
    if (!principal || !["user", "admin"].includes(principal.role) || !isObjectId(principal.id)) {
      return createError(401, "Session expired.");
    }
    if (!isObjectId(commentId)) return createError(400, "Invalid comment ID.");
    const content = parseContent(payload);
    if (!content) return createError(400, `Comment must contain 1 to ${getMaxCommentLength()} characters.`);
    const existing = await repository.findCommentById(commentId);
    if (!existing) return createError(404, "Comment not found.");
    if (String(existing.author) !== String(principal.id)) return createError(403, "You can only edit your own comments.");
    const comment = await repository.updateCommentByOwner({ id: commentId, authorId: principal.id, content });
    if (!comment) return createError(404, "Comment not found.");
    return createResult(200, { success: true, comment: safeComment(comment) });
  };

  const remove = async (commentId, principal) => {
    if (!principal || !["user", "admin"].includes(principal.role) || !isObjectId(principal.id)) {
      return createError(401, "Session expired.");
    }
    if (!isObjectId(commentId)) return createError(400, "Invalid comment ID.");
    const existing = await repository.findCommentById(commentId);
    if (!existing) return createError(404, "Comment not found.");
    if (String(existing.author) !== String(principal.id)) return createError(403, "You can only delete your own comments.");
    const deleted = await repository.deleteCommentByOwner({ id: commentId, authorId: principal.id });
    if (!deleted) return createError(404, "Comment not found.");
    const updatedPost = await repository.adjustPostCommentCount(existing.post, -1);
    await cache.invalidate("public-posts");
    return createResult(200, {
      success: true,
      message: "Comment deleted.",
      postId: String(existing.post),
      commentCount: updatedPost?.commentCount,
    });
  };

  return { create, list, edit, remove };
};

const commentService = createCommentService();
export const createComment = (...args) => commentService.create(...args);
export const getComments = (...args) => commentService.list(...args);
export const updateComment = (...args) => commentService.edit(...args);
export const deleteComment = (...args) => commentService.remove(...args);
