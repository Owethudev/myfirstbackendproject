import { withCommunityRequestDeadline } from "../api.ts";
import type { PostItem } from "../types.ts";
import { apiClient } from "./apiClient.ts";

export async function getBookmarkStatuses(postIds: string[]): Promise<string[]> {
  const savedIds: string[] = [];
  for (let i = 0; i < postIds.length; i += 50) {
    const params = new URLSearchParams({ ids: postIds.slice(i, i + 50).join(",") });
    const result = await withCommunityRequestDeadline((signal) =>
      apiClient.get(`/api/v1/bookmarks/status?${params}`, { signal }),
    ) as { savedIds?: string[] } | null;
    if (!Array.isArray(result?.savedIds)) throw new Error("Unable to load saved projects.");
    savedIds.push(...result.savedIds);
  }
  return savedIds;
}

export type SavedProjectsResult = { items: PostItem[]; hasNextPage: boolean };

export async function listSavedProjects(page: number): Promise<SavedProjectsResult> {
  const result = await withCommunityRequestDeadline((signal) =>
    apiClient.get(`/api/v1/bookmarks?page=${page}`, { signal }),
  ) as Partial<SavedProjectsResult> | null;
  if (!Array.isArray(result?.items) || typeof result.hasNextPage !== "boolean") {
    throw new Error("Unable to load saved projects.");
  }
  return { items: result.items, hasNextPage: result.hasNextPage };
}

export async function setProjectSaved(postId: string, saved: boolean) {
  const endpoint = `/api/v1/bookmarks/${encodeURIComponent(postId)}`;
  const result = await withCommunityRequestDeadline((signal) => saved
    ? apiClient.post(endpoint, undefined, { signal })
    : apiClient.del(endpoint, { signal })) as { saved?: boolean } | null;
  if (result?.saved !== saved) throw new Error("Unable to update saved projects.");
}
