import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { COMMUNITY_REQUEST_TIMEOUT_MS } from "../api.ts";
import { GUEST_FEED_STARTUP_TIMEOUT_MS, usePaginatedFeed } from "./usePaginatedFeed";

type TestPost = { _id: string; name: string; canManage?: boolean };

const createResponse = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });

const createDeferred = <T,>() => {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((resolvePromise) => {
    resolve = resolvePromise;
  });
  return { promise, resolve };
};

describe("usePaginatedFeed", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });


  describe("malformed feed responses", () => {
    const endpoint = "/api/v1/posts/getPosts";
    const key = `snpl:public-feed:v2:${endpoint}:limit:6`;
    const valid = { _id: "valid", name: "Valid project", description: "Portfolio", portfolio: "https://example.test" };
    const page = { currentPage: 1, hasNextPage: true, items: [valid] };

    beforeEach(() => window.sessionStorage.clear());
    afterEach(() => window.sessionStorage.clear());

    it.each([
      ["null item", { ...page, items: [null] }],
      ["invalid author", { ...page, items: [{ ...valid, author: {} }] }],
      ["invalid portfolio", { ...page, items: [{ ...valid, portfolio: 123 }] }],
      ["invalid description", { ...page, items: [{ ...valid, description: {} }] }],
      ["duplicate identity", { ...page, items: [valid, valid] }],
      ["missing identity", { ...page, items: [{ ...valid, _id: "" }] }],
      ["wrong page", { ...page, currentPage: 2 }],
      ["fractional comment count", { ...page, items: [{ ...valid, commentCount: 0.5 }] }],
      ["negative acknowledgement", { ...page, success: false }],
    ])("rejects %s without poisoning the cache, then recovers", async (_label, payload) => {
      vi.stubGlobal("fetch", vi.fn()
        .mockResolvedValueOnce(createResponse(200, payload))
        .mockResolvedValueOnce(createResponse(200, page)));
      const { result } = renderHook(() => usePaginatedFeed<TestPost>(endpoint, 6));
      await act(async () => { await result.current.loadPage(); });
      expect(result.current.requestState.status).toBe("error");
      expect(result.current.items).toEqual([]);
      expect(window.sessionStorage.getItem(key)).toBeNull();
      await act(async () => { await result.current.loadPage(); });
      expect(result.current.requestState.status).toBe("ready");
      expect(result.current.items).toEqual([valid]);
    });

    it("discards a malformed cached snapshot before rendering any cards", () => {
      window.sessionStorage.setItem(key, JSON.stringify({ ...page, savedAt: Date.now(), items: [null] }));
      const { result } = renderHook(() => usePaginatedFeed<TestPost>(endpoint, 6));
      expect(result.current.items).toEqual([]);
      expect(result.current.requestState.status).toBe("loading");
      expect(window.sessionStorage.getItem(key)).toBeNull();
    });

    it("preserves the first page when the next page contains malformed cards", async () => {
      vi.stubGlobal("fetch", vi.fn()
        .mockResolvedValueOnce(createResponse(200, page))
        .mockResolvedValueOnce(createResponse(200, { currentPage: 2, hasNextPage: false, items: [null] }))
        .mockResolvedValueOnce(createResponse(200, { currentPage: 2, hasNextPage: false, items: [{ ...valid, _id: "second" }] })));
      const { result } = renderHook(() => usePaginatedFeed<TestPost>(endpoint, 6));
      await act(async () => { await result.current.loadPage(); });
      await act(async () => { await result.current.loadPage(2, true); });
      expect(result.current.items).toEqual([valid]);
      expect(result.current.currentPage).toBe(1);
      expect(result.current.loadMoreError).toBeTruthy();
      await act(async () => { await result.current.loadPage(2, true); });
      expect(result.current.items.map((item) => item._id)).toEqual(["valid", "second"]);
      expect(result.current.loadMoreError).toBeNull();
    });

    it("rejects a malformed event card and supports the normal event fallback", async () => {
      const event = { _id: "event", name: "Event", location: "Online", theme: "Tech", time: "Soon", author: null };
      vi.stubGlobal("fetch", vi.fn()
        .mockResolvedValueOnce(createResponse(200, { ...page, items: [{ ...event, location: {} }] }))
        .mockResolvedValueOnce(createResponse(200, { ...page, items: [event] })));
      const { result } = renderHook(() => usePaginatedFeed<TestPost>("/api/v1/events/getEvents", 6));
      await act(async () => { await result.current.loadPage(); });
      expect(result.current.requestState.status).toBe("error");
      await act(async () => { await result.current.loadPage(); });
      expect(result.current.items).toEqual([event]);
    });
  });

  it("does not render an expired local feed snapshot as current data", () => {
    const endpoint = "/api/v1/posts/getPosts";
    const key = `snpl:public-feed:v2:${endpoint}:limit:6`;
    window.sessionStorage.setItem(key, JSON.stringify({
      savedAt: Date.now() - 121_000,
      currentPage: 1,
      hasNextPage: false,
      items: [{ _id: "expired", name: "Old project" }],
    }));

    const { result } = renderHook(() => usePaginatedFeed<TestPost>(endpoint, 6));
    expect(result.current.items).toEqual([]);
    expect(result.current.requestState.status).toBe("loading");
    expect(window.sessionStorage.getItem(key)).toBeNull();
  });

  it("keeps owner controls out of the public cache and discards the previous viewer's controls", async () => {
    window.sessionStorage.clear();
    const payload = { currentPage: 1, hasNextPage: false, items: [{ _id: "project", name: "Project", canManage: true }] };
    vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(createResponse(200, payload)));
    const { result, rerender } = renderHook(({ viewerId }) =>
      usePaginatedFeed<TestPost>("/api/v1/posts/getPosts", 6, "", viewerId),
      { initialProps: { viewerId: "first-viewer" } },
    );

    await act(async () => { await result.current.loadPage(); });
    expect(result.current.items[0].canManage).toBe(true);
    const cache = window.sessionStorage.getItem("snpl:public-feed:v2:/api/v1/posts/getPosts:limit:6");
    expect(cache).toContain("Project");
    expect(cache).not.toContain("canManage");
    rerender({ viewerId: "second-viewer" });
    expect(result.current.items).toEqual([]);
    window.sessionStorage.clear();
  });

  it("distinguishes a successful empty result from a failed request", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        createResponse(200, {
          currentPage: 1,
          hasNextPage: false,
          items: [],
        }),
      )
      .mockResolvedValueOnce(createResponse(503, { message: "Feed unavailable" }));
    vi.stubGlobal("fetch", fetchMock);
    const { result } = renderHook(() =>
      usePaginatedFeed<TestPost>("/api/v1/posts/getPosts", 6),
    );

    await act(async () => {
      await result.current.loadPage();
    });
    expect(result.current.requestState).toEqual({ status: "ready" });
    expect(result.current.items).toEqual([]);

    await act(async () => {
      await result.current.loadPage();
    });
    expect(result.current.requestState).toEqual({
      status: "error",
      message: "Feed unavailable",
    });
    expect(result.current.items).toEqual([]);
  });

  it("leaves the loading state when a request stalls and allows retry", async () => {
    vi.useFakeTimers();
    try {
      const fetchMock = vi.fn()
        .mockImplementationOnce((_url: string, { signal }: RequestInit) =>
          new Promise<Response>((_resolve, reject) => {
            signal?.addEventListener("abort", () => reject(signal.reason), { once: true });
          }),
        )
        .mockResolvedValueOnce(createResponse(200, {
          currentPage: 1, hasNextPage: false, items: [{ _id: "retry", name: "Recovered" }],
        }));
      vi.stubGlobal("fetch", fetchMock);
      const { result } = renderHook(() =>
        usePaginatedFeed<TestPost>("/api/v1/events/getEvents", 6),
      );

      let pending!: Promise<void>;
      act(() => { pending = result.current.loadPage(); });
      expect(result.current.requestState.status).toBe("loading");
      await act(async () => {
        await vi.advanceTimersByTimeAsync(COMMUNITY_REQUEST_TIMEOUT_MS);
        await pending;
      });
      expect(result.current.requestState).toEqual({
        status: "error", message: "The server is taking too long to respond. Please try again.",
      });
      expect(fetchMock.mock.calls[0][1].signal.aborted).toBe(true);

      await act(async () => { await result.current.loadPage(); });
      expect(result.current.requestState.status).toBe("ready");
      expect(result.current.items[0]?._id).toBe("retry");
    } finally {
      vi.useRealTimers();
    }
  });

  describe("first unfiltered guest feed load", () => {
    const endpoint = "/api/v1/posts/getPosts";
    const payload = { currentPage: 1, hasNextPage: false, items: [{ _id: "warm", name: "Loaded" }] };
    const waitForAbort = (_url: string, { signal }: RequestInit) =>
      new Promise<Response>((_resolve, reject) => {
        signal?.addEventListener("abort", () => reject(signal.reason), { once: true });
      });

    beforeEach(() => {
      window.sessionStorage.clear();
      vi.useFakeTimers();
    });

    afterEach(() => {
      vi.useRealTimers();
      window.sessionStorage.clear();
    });

    it("shows slow-start feedback and accepts a response after the normal deadline without retrying", async () => {
      const response = createDeferred<Response>();
      const fetchMock = vi.fn().mockReturnValue(response.promise);
      vi.stubGlobal("fetch", fetchMock);
      const { result } = renderHook(() => usePaginatedFeed<TestPost>(endpoint, 6));
      let pending!: Promise<void>;
      act(() => { pending = result.current.loadPage(1, false, { initialGuest: true }); });
      await act(() => vi.advanceTimersByTimeAsync(COMMUNITY_REQUEST_TIMEOUT_MS));
      expect(result.current.requestState).toMatchObject({ status: "loading", message: expect.stringContaining("starting up") });
      expect(fetchMock.mock.calls[0][1].signal.aborted).toBe(false);
      await act(async () => { response.resolve(createResponse(200, payload)); await pending; });
      expect(result.current.requestState).toEqual({ status: "ready" });
      expect(result.current.items).toEqual(payload.items);
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it("still offers manual retry when the extended deadline expires", async () => {
      const fetchMock = vi.fn().mockImplementationOnce(waitForAbort).mockResolvedValueOnce(createResponse(200, payload));
      vi.stubGlobal("fetch", fetchMock);
      const { result } = renderHook(() => usePaginatedFeed<TestPost>(endpoint, 6));
      let pending!: Promise<void>;
      act(() => { pending = result.current.loadPage(1, false, { initialGuest: true }); });
      await act(async () => { await vi.advanceTimersByTimeAsync(GUEST_FEED_STARTUP_TIMEOUT_MS); await pending; });
      expect(result.current.requestState).toMatchObject({ status: "error" });
      expect(fetchMock).toHaveBeenCalledTimes(1);
      await act(async () => { await result.current.loadPage(); });
      expect(result.current.items).toEqual(payload.items);
    });

    it("aborts an inactive feed's load without a stale timeout or error", async () => {
      const fetchMock = vi.fn().mockImplementationOnce(waitForAbort);
      vi.stubGlobal("fetch", fetchMock);
      const { result } = renderHook(() => usePaginatedFeed<TestPost>(endpoint, 6));
      const controller = new AbortController();
      let pending!: Promise<void>;
      act(() => { pending = result.current.loadPage(1, false, { initialGuest: true, signal: controller.signal }); });
      await act(async () => { controller.abort(); await pending; });
      expect(fetchMock.mock.calls[0][1].signal.aborted).toBe(true);
      await act(() => vi.advanceTimersByTimeAsync(GUEST_FEED_STARTUP_TIMEOUT_MS));
      expect(result.current.requestState).toEqual({ status: "loading" });
    });

    it.each([
      { search: "react", viewerId: undefined, cached: false },
      { search: "", viewerId: "member", cached: false },
      { search: "", viewerId: undefined, cached: true },
    ])("keeps the normal deadline outside an uncached public landing feed (%j)", async ({ search, viewerId, cached }) => {
      if (cached) {
        window.sessionStorage.setItem(`snpl:public-feed:v2:${endpoint}:limit:6`, JSON.stringify({ ...payload, savedAt: Date.now() }));
      }
      vi.stubGlobal("fetch", vi.fn().mockImplementationOnce(waitForAbort));
      const { result } = renderHook(() => usePaginatedFeed<TestPost>(endpoint, 6, search, viewerId));
      let pending!: Promise<void>;
      act(() => { pending = result.current.loadPage(1, false, { initialGuest: true }); });
      await act(async () => { await vi.advanceTimersByTimeAsync(COMMUNITY_REQUEST_TIMEOUT_MS); await pending; });
      expect(result.current.requestState).toMatchObject({ status: "error" });
    });
  });

  it("keeps the newest page response when an older request resolves last", async () => {
    const olderResponse = createDeferred<Response>();
    const newerResponse = createDeferred<Response>();
    const fetchMock = vi
      .fn()
      .mockReturnValueOnce(olderResponse.promise)
      .mockReturnValueOnce(newerResponse.promise);
    vi.stubGlobal("fetch", fetchMock);
    const { result } = renderHook(() =>
      usePaginatedFeed<TestPost>("/api/v1/posts/getPosts", 6),
    );

    let olderRequest!: Promise<void>;
    let newerRequest!: Promise<void>;
    act(() => {
      olderRequest = result.current.loadPage();
      newerRequest = result.current.loadPage();
    });

    await act(async () => {
      newerResponse.resolve(
        createResponse(200, {
          currentPage: 1,
          hasNextPage: false,
          items: [{ _id: "newer", name: "Latest post" }],
        }),
      );
      await newerRequest;
    });
    await act(async () => {
      olderResponse.resolve(createResponse(503, { message: "Stale failure" }));
      await olderRequest;
    });

    expect(result.current.items).toEqual([{ _id: "newer", name: "Latest post" }]);
    expect(result.current.requestState).toEqual({ status: "ready" });
  });

  it("supports retrying a failed request without discarding existing feed data", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        createResponse(200, {
          currentPage: 1,
          hasNextPage: false,
          items: [{ _id: "existing", name: "Existing post" }],
        }),
      )
      .mockResolvedValueOnce(createResponse(503, { message: "Temporary failure" }))
      .mockResolvedValueOnce(
        createResponse(200, {
          currentPage: 1,
          hasNextPage: false,
          items: [{ _id: "recovered", name: "Recovered post" }],
        }),
      );
    vi.stubGlobal("fetch", fetchMock);
    const { result } = renderHook(() =>
      usePaginatedFeed<TestPost>("/api/v1/posts/getPosts", 6),
    );

    await act(async () => {
      await result.current.loadPage();
    });
    await act(async () => {
      await result.current.loadPage();
    });
    expect(result.current.items).toEqual([{ _id: "existing", name: "Existing post" }]);
    expect(result.current.requestState.status).toBe("error");

    await act(async () => {
      await result.current.loadPage();
    });

    await waitFor(() => {
      expect(result.current.requestState).toEqual({ status: "ready" });
    });
    expect(result.current.items).toEqual([{ _id: "recovered", name: "Recovered post" }]);
  });

  it("preserves loaded items and page metadata when loading more fails", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        createResponse(200, {
          currentPage: 1,
          hasNextPage: true,
          items: [{ _id: "existing", name: "Existing post" }],
        }),
      )
      .mockResolvedValueOnce(createResponse(503, { message: "Next page unavailable" }));
    vi.stubGlobal("fetch", fetchMock);
    const { result } = renderHook(() =>
      usePaginatedFeed<TestPost>("/api/v1/posts/getPosts", 6),
    );

    await act(async () => {
      await result.current.loadPage();
    });
    await act(async () => {
      await result.current.loadPage(2, true);
    });

    expect(result.current.items).toEqual([{ _id: "existing", name: "Existing post" }]);
    expect(result.current.currentPage).toBe(1);
    expect(result.current.hasNextPage).toBe(true);
    expect(result.current.loadingMore).toBe(false);
    expect(result.current.requestState).toEqual({ status: "ready" });
    expect(result.current.loadMoreError).toBe("Next page unavailable");
  });
});
