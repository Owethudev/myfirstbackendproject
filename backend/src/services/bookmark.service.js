import mongoose from "mongoose";
import { bookmarkRepository } from "../repositories/bookmark.repository.js";
import { createError, createResult } from "../utils/controllerResponse.js";

const pageSize = 24;
const maxStatusItems = 50;
const objectId = (value) => mongoose.isObjectIdOrHexString(value) ? new mongoose.Types.ObjectId(String(value)) : null;
const accountId = (principal) => ["user", "admin"].includes(principal?.role) ? objectId(principal.id) : null;
const denied = () => createError(401, "Session expired.");

export const createBookmarkService = (repo = bookmarkRepository) => ({
  async list(principal, rawPage = "1") {
    const owner = accountId(principal);
    if (!owner) return denied();
    if (typeof rawPage !== "string" || !/^[1-9]\d{0,5}$/.test(rawPage)) {
      return createError(400, "Invalid saved-projects page.");
    }
    const page = Number(rawPage);
    const projects = await repo.list(owner, (page - 1) * pageSize, pageSize + 1);
    // Expose only display data even if the persistence layer gains additional fields.
    const items = projects.slice(0, pageSize).map(({ _id, name, description, portfolio, author }) => ({
      _id, name, description, portfolio, author,
    }));
    return createResult(200, { success: true, items, hasNextPage: projects.length > pageSize });
  },

  async statuses(principal, rawIds) {
    const owner = accountId(principal);
    if (!owner) return denied();
    if (typeof rawIds !== "string" || rawIds.length > maxStatusItems * 25) {
      return createError(400, "Invalid project IDs.");
    }
    const postIds = rawIds.split(",").map(objectId);
    if (postIds.length > maxStatusItems || postIds.some((id) => !id)) {
      return createError(400, "Invalid project IDs.");
    }
    const matches = await repo.statuses(owner, postIds);
    return createResult(200, { success: true, savedIds: matches.map(({ post }) => String(post)) });
  },

  async save(principal, rawId) {
    const owner = accountId(principal);
    if (!owner) return denied();
    const post = objectId(rawId);
    if (!post) return createError(400, "Invalid project ID.");
    if (!await repo.isAvailable(post)) return createError(404, "Project not found.");
    await repo.save(owner, post);
    return createResult(200, { success: true, saved: true });
  },

  async remove(principal, rawId) {
    const owner = accountId(principal);
    if (!owner) return denied();
    const post = objectId(rawId);
    if (!post) return createError(400, "Invalid project ID.");
    await repo.remove(owner, post);
    return createResult(200, { success: true, saved: false });
  },
});
