import { useCallback, useRef, useState } from "react";
import { buildApiUrl, COMMUNITY_REQUEST_TIMEOUT_MS, getApiErrorMessage, parseJsonResponse, withCommunityRequestDeadline } from "../api.ts";
import type { FeedRequestState } from "../types.ts";
import { getStoredToken } from "../services/sessionManager.ts";

const FEED_CACHE_TTL_MS = 2 * 60 * 1000;
export const GUEST_FEED_STARTUP_TIMEOUT_MS = 60_000;
const FEED_CACHE_PREFIX = "snpl:public-feed:v2:";

type PaginatedResponse<T> = {
  currentPage: number;
  hasNextPage: boolean;
  items: T[];
};

type CachedFeed<T> = PaginatedResponse<T> & { savedAt: number };

const getFailureMessage = (payload: unknown, fallback: string) =>
  getApiErrorMessage(payload, fallback);

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

// Public feeds may contain older cards missing optional display fields.
// Reject values that cannot safely be rendered, without removing those fallbacks.
function isFeedPage<T extends { _id: string }>(value: unknown, page: number, endpoint: string): value is PaginatedResponse<T> {
  if (!isRecord(value) || value.success === false || value.currentPage !== page ||
    typeof value.hasNextPage !== "boolean" || !Array.isArray(value.items)) return false;

  const ids = new Set<string>();
  const displayFields = endpoint.endsWith("/getEvents")
    ? ["location", "theme", "time", "eventAt", "author", "createdAt"]
    : ["description", "portfolio", "author", "createdAt"];
  for (const item of value.items) {
    if (!isRecord(item) || typeof item._id !== "string" || !item._id.trim() ||
      ids.has(item._id) || typeof item.name !== "string" ||
      displayFields.some((field) => item[field] != null && typeof item[field] !== "string") ||
      (item.canManage != null && typeof item.canManage !== "boolean") ||
      (item.commentCount != null && (typeof item.commentCount !== "number" ||
        !Number.isSafeInteger(item.commentCount) || item.commentCount < 0))) return false;
    ids.add(item._id);
  }
  return true;
}

export function usePaginatedFeed<T extends { _id: string; canManage?: boolean }>(
  endpoint: string,
  pageSize: number,
  search = "",
  viewerId?: string,
) {
  const cacheKey = `${FEED_CACHE_PREFIX}${endpoint}:limit:${pageSize}`;
  const [cachedFeed] = useState<CachedFeed<T> | null>(() => {
    try {
      const raw = window.sessionStorage.getItem(cacheKey);
      if (!raw) return null;
      const cached: unknown = JSON.parse(raw);
      if (
        !isRecord(cached) ||
        typeof cached.savedAt !== "number" ||
        !Number.isFinite(cached.savedAt) ||
        Date.now() - cached.savedAt >= FEED_CACHE_TTL_MS ||
        !isFeedPage<T>(cached, 1, endpoint)
      ) {
        window.sessionStorage.removeItem(cacheKey);
        return null;
      }
      return cached as CachedFeed<T>;
    } catch {
      return null;
    }
  });
  const [items, setItems] = useState<T[]>(() => cachedFeed?.items ?? []);
  const [currentPage, setCurrentPage] = useState(cachedFeed?.currentPage ?? 1);
  const [hasNextPage, setHasNextPage] = useState(cachedFeed?.hasNextPage ?? false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [loadMoreError, setLoadMoreError] = useState<string | null>(null);
  const [requestState, setRequestState] = useState<FeedRequestState>(
    cachedFeed ? { status: "ready" } : { status: "loading" },
  );
  const requestId = useRef(0);
  const [resultSearch, setResultSearch] = useState("");
  const resultSearchRef = useRef("");
  const [resultViewer, setResultViewer] = useState(viewerId);
  const resultViewerRef = useRef(viewerId);

  const hasDefaultFeed = useRef(Boolean(cachedFeed));

  const loadPage = useCallback(
    async (page = 1, append = false, options?: { initialGuest?: boolean; signal?: AbortSignal }) => {
      const currentRequestId = ++requestId.current;
      const isCurrent = () => currentRequestId === requestId.current && !options?.signal?.aborted;
      const waitForStartup = options?.initialGuest && !viewerId && !search &&
        page === 1 && !append && !hasDefaultFeed.current;
      const params = new URLSearchParams({ page: String(page), limit: String(pageSize) });
      if (search) params.set("search", search);
      setLoadMoreError(null);
      if (append) {
        setLoadingMore(true);
      } else {
        setLoadingMore(false);
        setRequestState({ status: "loading" });
      }

      const startupNoticeTimer = waitForStartup ? window.setTimeout(() => {
        if (isCurrent()) {
          setRequestState({
            status: "loading",
            message: "Still loading. The server may be starting up after being idle.",
          });
        }
      }, COMMUNITY_REQUEST_TIMEOUT_MS) : undefined;

      try {
        const { response, data } = await withCommunityRequestDeadline(async (signal) => {
          const token = viewerId ? getStoredToken() : null;
          const response = await fetch(buildApiUrl(`${endpoint}?${params}`), {
            signal,
            credentials: "include",
            ...(token ? { headers: { Authorization: `Bearer ${token}` } } : {}),
          });
          const data = await parseJsonResponse<unknown>(
            response,
          );
          return { response, data };
        }, waitForStartup ? GUEST_FEED_STARTUP_TIMEOUT_MS : COMMUNITY_REQUEST_TIMEOUT_MS, options?.signal);

        if (!response.ok) {
          throw new Error(
            getFailureMessage(data, "Unable to load community content. Please try again."),
          );
        }

        if (!isFeedPage<T>(data, page, endpoint)) {
          throw new Error("Unable to load community content. Please try again.");
        }

        if (!isCurrent()) return;

        const sameViewer = resultViewerRef.current === viewerId;
        resultViewerRef.current = viewerId;
        setResultViewer(viewerId);
        resultSearchRef.current = search;
        setResultSearch(search);
        setItems((current) =>
          append && sameViewer ? [...current, ...data.items] : data.items,
        );
        setCurrentPage(data.currentPage);
        setHasNextPage(data.hasNextPage);
        setRequestState({ status: "ready" });
        if (page === 1 && !search) {
          hasDefaultFeed.current = true;
          try {
            window.sessionStorage.setItem(
              cacheKey,
              JSON.stringify({
                ...data,
                // This tab's cached feed is shared across sign-ins. Store only display data.
                items: data.items.map((item) => {
                  const publicItem = { ...item };
                  delete publicItem.canManage;
                  return publicItem;
                }),
                savedAt: Date.now(),
              }),
            );
          } catch {
            // Storage can be disabled or full; the live feed still works.
          }
        }
      } catch (error) {
        if (!isCurrent()) return;

        const message = error instanceof Error
          ? error.message
          : "Unable to load community content. Please try again.";

        if (append && resultSearchRef.current === search && resultViewerRef.current === viewerId) {
          setLoadMoreError(message);
          return;
        }

        if (resultSearchRef.current !== search || resultViewerRef.current !== viewerId) {
          setItems([]);
          setHasNextPage(false);
          setCurrentPage(1);
          resultSearchRef.current = search;
          setResultSearch(search);
          resultViewerRef.current = viewerId;
          setResultViewer(viewerId);
        }
        setRequestState({ status: "error", message });
      } finally {
        window.clearTimeout(startupNoticeTimer);
        if (append && isCurrent()) {
          setLoadingMore(false);
        }
      }
    },
    [cacheKey, endpoint, pageSize, search, viewerId],
  );

  const removeItem = useCallback((id: string) => {
    setItems((current) => current.filter((item) => item._id !== id));
  }, []);

  const updateItem = useCallback((id: string, update: Partial<T>) => {
    setItems((current) => current.map((item) =>
      item._id === id ? { ...item, ...update } : item,
    ));
  }, []);

  const sameQuery = resultSearch === search && resultViewer === viewerId;
  return {
    items: sameQuery ? items : [],
    currentPage: sameQuery ? currentPage : 1,
    hasNextPage: sameQuery && hasNextPage,
    loadingMore: sameQuery && loadingMore,
    loadMoreError: sameQuery ? loadMoreError : null,
    requestState: sameQuery ? requestState : { status: "loading" as const },
    loadPage,
    removeItem,
    updateItem,
  };
}
