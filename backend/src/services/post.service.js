import { createError, createResult } from "../utils/controllerResponse.js";
import {
  createPost as createPostRepository,
  deletePostById,
  deleteCommentsForPost,
  findPostById,
  findPostByIdAndUpdate,
  findPosts,
  savePost,
} from "../repositories/post.repository.js";
import {
  contentWriteFilter,
  getContentAuthor,
  getContentOwnerId,
  pickPostContentUpdates,
  withContentCapability,
} from "./contentOwnership.js";
import { buildPostReviewUpdates } from "./postModeration.js";
import { cacheService, getPublicFeedCacheTtlSeconds } from "./cache.service.js";
import { normalizePortfolioUrl } from "./portfolioUrl.js";

// Keep admin-only review fields out of member responses, including cached posts.
const toPublicPost = ({ _id, name, description, portfolio, author, commentCount, createdAt, updatedAt }) => ({
  _id, name, description, portfolio, author, commentCount, createdAt, updatedAt,
});

import { buildFeedSearch } from "./feedSearch.js";

import { isPublicPost, publicPostVisibilityFilter } from "../utils/publicPostVisibility.js";

const parsePagination = (query) => {
  const page = query?.page ?? "1";
  const limit = query?.limit ?? "12";
  const parsedPage = Math.max(parseInt(page, 10) || 1, 1);
  const parsedLimit = Math.min(Math.max(parseInt(limit, 10) || 12, 1), 100);
  const skip = (parsedPage - 1) * parsedLimit;

  return { parsedPage, parsedLimit, skip };
};

const createPost = async (principal, { name, description, portfolio }) => {
  if (!name || !description || !portfolio) {
    return createError(400, "Please provide name, description and portfolio");
  }
  const safePortfolioUrl = normalizePortfolioUrl(portfolio);
  if (!safePortfolioUrl) {
    return createError(400, "Portfolio must be an absolute HTTP or HTTPS URL");
  }

  const author = getContentAuthor(principal);
  const ownerId = getContentOwnerId(principal);
  if (!author || !ownerId) {
    return createError(401, "Session expired.");
  }

  const post = await createPostRepository({
    name,
    description,
    portfolio: safePortfolioUrl,
    author,
    ownerId,
  });
  await cacheService.invalidate("public-posts");

  return createResult(201, {
    message: "Post created successfully",
    post: withContentCapability(toPublicPost(post), principal, post),
  });
};

const getPosts = async (query = {}, principal = null) => {
  const { parsedPage, parsedLimit, skip } = parsePagination(query);
  const search = buildFeedSearch(query.search, ["name", "description", "portfolio", "author"]);
  if (search === null) return createError(400, "Search must be text of at most 80 characters.");
  const isSearching = Boolean(search.$or);
  const load = () => findPosts({ query: { ...publicPostVisibilityFilter(), ...search }, skip, limit: parsedLimit, bounded: isSearching });
  // Free text is intentionally not cached: avoid unbounded cache keys and stale matches.
  const result = isSearching ? await load() : await cacheService.getOrLoad(
    "public-posts",
    `visibility-v2:page:${parsedPage}:limit:${parsedLimit}`,
    getPublicFeedCacheTtlSeconds(),
    load,
  );
  const totalPages = Math.max(Math.ceil(result.totalItems / parsedLimit), 1);

  return createResult(200, {
    currentPage: parsedPage,
    totalPages,
    totalItems: result.totalItems,
    hasNextPage: parsedPage < totalPages,
    items: result.items.map((post) => withContentCapability(toPublicPost(post), principal, post)),
  });
};

const getPublicPost = async (id) => {
  if (typeof id !== "string" || !/^[a-f0-9]{24}$/i.test(id)) {
    return createError(404, "Project not found.");
  }

  const post = await findPostById(id);
  if (!isPublicPost(post)) {
    return createError(404, "Project not found.");
  }

  return createResult(200, { post: toPublicPost(post) });
};

const getReportedPosts = async (query = {}) => {
  const { parsedPage, parsedLimit, skip } = parsePagination({ ...query, limit: query?.limit ?? "20" });
  const result = await findPosts({
    query: { reported: true },
    skip,
    limit: parsedLimit,
  });

  const totalPages = Math.max(Math.ceil(result.totalItems / parsedLimit), 1);

  return createResult(200, {
    currentPage: parsedPage,
    totalPages,
    totalItems: result.totalItems,
    hasNextPage: parsedPage < totalPages,
    items: result.items,
  });
};

const reviewPost = async (id, payload = {}) => {
  const post = await findPostById(id);
  if (!post) {
    return createError(404, "Post not found");
  }

  const review = buildPostReviewUpdates(payload);
  if (review.error) {
    return createError(400, review.error);
  }

  Object.assign(post, review.updates);
  await savePost(post);
  await cacheService.invalidate("public-posts");

  return createResult(200, {
    message: "Post review updated",
    post,
  });
};

const updatePost = async (id, principal, payload = {}) => {
  const updates = pickPostContentUpdates(payload);
  if (Object.keys(updates).length === 0) {
    return createError(400, "Please provide data to update");
  }
  if (Object.hasOwn(updates, "portfolio")) {
    const safePortfolioUrl = normalizePortfolioUrl(updates.portfolio);
    if (!safePortfolioUrl) {
      return createError(400, "Portfolio must be an absolute HTTP or HTTPS URL");
    }
    updates.portfolio = safePortfolioUrl;
  }

  const existingPost = await findPostById(id);
  if (!existingPost) {
    return createError(404, "Post not found");
  }

  const filter = contentWriteFilter(principal, existingPost);
  if (!filter) {
    return createError(403, "You are not authorized to update this post");
  }

  const post = await findPostByIdAndUpdate(id, updates, filter);
  if (!post) {
    return createError(404, "Post not found");
  }
  await cacheService.invalidate("public-posts");

  return createResult(200, {
    message: "Post updated successfully",
    post: withContentCapability(toPublicPost(post), principal, post),
  });
};

const deletePost = async (id, principal) => {
  const post = await findPostById(id);
  if (!post) {
    return createError(404, "Post not found");
  }

  const filter = contentWriteFilter(principal, post);
  if (!filter) {
    return createError(403, "You are not authorized to delete this post");
  }

  if (!await deletePostById(id, filter)) return createError(409, "Post changed; refresh before trying again.");
  await deleteCommentsForPost(id);
  await cacheService.invalidate("public-posts");

  return createResult(200, { message: "Post deleted successfully" });
};

const adminDeletePost = async (id) => {
  const post = await findPostById(id);
  if (!post) {
    return createError(404, "Post not found");
  }

  post.moderationStatus = "removed";
  post.reported = true;
  await savePost(post);
  await cacheService.invalidate("public-posts");

  return createResult(200, { message: "Post removed by admin" });
};

export {
  createPost,
  getPosts,
  getPublicPost,
  getReportedPosts,
  reviewPost,
  updatePost,
  deletePost,
  adminDeletePost,
};

export default {
  createPost,
  getPosts,
  getPublicPost,
  getReportedPosts,
  reviewPost,
  updatePost,
  deletePost,
  adminDeletePost,
};
