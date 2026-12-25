import { withCommunityRequestDeadline } from "../api.ts";
import type { PostItem } from "../types.ts";
import { apiClient } from "./apiClient.ts";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export async function getBookmarkStatuses(postIds: string[]): Promise<string[]> {
  const savedIds: string[] = [];
  for (let i = 0; i < postIds.length; i += 50) {
    const batch = postIds.slice(i, i + 50);
    const requested = new Set(batch);
    const params = new URLSearchParams({ ids: batch.join(",") });
    const result: unknown = await withCommunityRequestDeadline((signal) =>
      apiClient.get(`/api/v1/bookmarks/status?${params}`, { signal }),
    );
    if (!isRecord(result) || result.success !== true || !Array.isArray(result.savedIds)
      || !result.savedIds.every((id): id is string => typeof id === "string" && requested.has(id))
      || new Set(result.savedIds).size !== result.savedIds.length) {
      throw new Error("Unable to load saved projects.");
    }
    savedIds.push(...result.savedIds);
  }
  return savedIds;
}

export type SavedProjectsResult = { items: PostItem[]; hasNextPage: boolean };

function parseSavedProject(value: unknown): PostItem {
  if (!isRecord(value) || typeof value._id !== "string" || !value._id.trim()
    || typeof value.name !== "string" || typeof value.description !== "string"
    || (value.portfolio != null && typeof value.portfolio !== "string")
    || (value.author != null && typeof value.author !== "string")) {
    throw new Error("Unable to load saved projects.");
  }
  // Older cards can have a missing link or author; retain their existing fallbacks.
  return {
    _id: value._id,
    name: value.name,
    description: value.description,
    portfolio: typeof value.portfolio === "string" ? value.portfolio : "",
    ...(typeof value.author === "string" ? { author: value.author } : {}),
  };
}

export async function listSavedProjects(page: number): Promise<SavedProjectsResult> {
  const result: unknown = await withCommunityRequestDeadline((signal) =>
    apiClient.get(`/api/v1/bookmarks?page=${page}`, { signal }),
  );
  if (!isRecord(result) || result.success !== true || !Array.isArray(result.items)
    || typeof result.hasNextPage !== "boolean") {
    throw new Error("Unable to load saved projects.");
  }
  const items = result.items.map(parseSavedProject);
  if (new Set(items.map((item) => item._id)).size !== items.length) {
    throw new Error("Unable to load saved projects.");
  }
  return { items, hasNextPage: result.hasNextPage };
}

export async function setProjectSaved(postId: string, saved: boolean) {
  const endpoint = `/api/v1/bookmarks/${encodeURIComponent(postId)}`;
  const result: unknown = await withCommunityRequestDeadline((signal) => saved
    ? apiClient.post(endpoint, undefined, { signal })
    : apiClient.del(endpoint, { signal }));
  if (!isRecord(result) || result.success !== true || result.saved !== saved) {
    throw new Error("Unable to update saved projects.");
  }
}
