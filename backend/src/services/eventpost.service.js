import { createError, createResult } from "../utils/controllerResponse.js";
import {
  createEventPost as createEventPostRepository,
  deleteEventPostById,
  deleteExpiredEventPosts as deleteExpiredEventPostsRepository,
  findEventPostById,
  findEventPosts,
} from "../repositories/eventpost.repository.js";
import { contentWriteFilter, getContentAuthor, getContentOwnerId, withContentCapability } from "./contentOwnership.js";
import { cacheService, getPublicFeedCacheTtlSeconds } from "./cache.service.js";
import { resolveEventAt } from "../utils/eventTime.js";

import { buildFeedSearch } from "./feedSearch.js";

const toPublicEvent = ({ _id, name, location, theme, time, eventAt, author, createdAt, updatedAt }) => ({
  _id, name, location, theme, time, eventAt, author, createdAt, updatedAt,
});

const parsePagination = (query = {}) => {
  const page = query.page ?? "1";
  const limit = query.limit ?? "12";
  const parsedPage = Math.max(parseInt(page, 10) || 1, 1);
  const parsedLimit = Math.min(Math.max(parseInt(limit, 10) || 12, 1), 100);
  const skip = (parsedPage - 1) * parsedLimit;

  return { parsedPage, parsedLimit, skip };
};

const createEventPost = async (principal, { name, location, theme, time, eventAt }) => {
  if (!name || !location || !theme || !time) {
    return createError(400, "Please provide name, location, theme and time");
  }

  const parsedEventAt = resolveEventAt(eventAt, time);
  if (!parsedEventAt) {
    return createError(400, "Please provide a valid event date and time");
  }

  const author = getContentAuthor(principal);
  const ownerId = getContentOwnerId(principal);
  if (!author || !ownerId) {
    return createError(401, "Session expired.");
  }

  const event = await createEventPostRepository({
    name,
    location,
    theme,
    time,
    eventAt: parsedEventAt,
    author,
    ownerId,
  });
  await cacheService.invalidate("public-events");

  return createResult(201, {
    message: "Event created successfully",
    event: withContentCapability(toPublicEvent(event), principal, event),
  });
};

const getEventPosts = async (query = {}, principal = null) => {
  const { parsedPage, parsedLimit, skip } = parsePagination(query);
  const search = buildFeedSearch(query.search, ["name", "location", "theme", "time", "author"]);
  if (search === null) return createError(400, "Search must be text of at most 80 characters.");
  const isSearching = Boolean(search.$or);
  const load = () => findEventPosts({ query: search, skip, limit: parsedLimit, bounded: isSearching });
  // Free text is intentionally not cached: avoid unbounded cache keys and stale matches.
  const result = isSearching ? await load() : await cacheService.getOrLoad(
    "public-events",
    `page:${parsedPage}:limit:${parsedLimit}`,
    getPublicFeedCacheTtlSeconds(),
    load,
  );
  const totalPages = Math.max(Math.ceil(result.totalItems / parsedLimit), 1);

  return createResult(200, {
    currentPage: parsedPage,
    totalPages,
    totalItems: result.totalItems,
    hasNextPage: parsedPage < totalPages,
    items: result.items.map((event) => withContentCapability(toPublicEvent(event), principal, event)),
  });
};

const deleteEventPost = async (id, principal) => {
  const event = await findEventPostById(id);
  if (!event) {
    return createError(404, "Event not found");
  }

  const filter = contentWriteFilter(principal, event);
  if (!filter) {
    return createError(403, "You are not authorized to delete this event");
  }

  if (!await deleteEventPostById(id, filter)) return createError(409, "Event changed; refresh before trying again.");
  await cacheService.invalidate("public-events");

  return createResult(200, { message: "Event deleted successfully" });
};

const cleanupExpiredEventPosts = async (now = new Date()) => {
  const result = await deleteExpiredEventPostsRepository(now);
  if (result.deletedCount > 0) {
    await cacheService.invalidate("public-events");
  }
  return result.deletedCount;
};

export { createEventPost, getEventPosts, deleteEventPost, cleanupExpiredEventPosts };
export default { createEventPost, getEventPosts, deleteEventPost, cleanupExpiredEventPosts };
