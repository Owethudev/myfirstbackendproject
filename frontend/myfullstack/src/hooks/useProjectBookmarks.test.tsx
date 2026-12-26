import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import * as service from "../services/bookmarkService.ts";
import { useProjectBookmarks } from "./useProjectBookmarks.ts";

const post = { _id: "first", name: "First", description: "Demo", portfolio: "" };
const second = { ...post, _id: "second", name: "Second" };
const deferred = <T,>() => {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => { resolve = done; });
  return { promise, resolve };
};

describe("project bookmark catalog reconciliation", () => {
  afterEach(() => vi.restoreAllMocks());

  it.each([true, false])("accepts the later confirmed status after a local saved=%s change", async (saved) => {
    const statuses = vi.spyOn(service, "getBookmarkStatuses")
      .mockResolvedValueOnce(saved ? [] : [post._id])
      .mockResolvedValueOnce(saved ? [] : [post._id]);
    const write = vi.spyOn(service, "setProjectSaved").mockResolvedValue(undefined);
    const { result, rerender } = renderHook(({ posts }) => useProjectBookmarks("owner", posts), { initialProps: { posts: [post] } });
    await waitFor(() => expect(result.current.ready).toBe(true));
    await act(async () => { await result.current.toggle(post._id); });
    expect(result.current.isSaved(post._id)).toBe(saved);
    // The user changes the search/page after changing this bookmark in another tab.
    rerender({ posts: [post, second] });
    await waitFor(() => expect(result.current.ready).toBe(true));
    expect(result.current.isSaved(post._id)).toBe(!saved);
    expect(statuses).toHaveBeenCalledTimes(2);
    expect(write).toHaveBeenCalledExactlyOnceWith(post._id, saved);
  });

  it("preserves a write acknowledged after a status request started, then reconciles on a later read", async () => {
    const read = deferred<string[]>();
    const write = deferred<void>();
    vi.spyOn(service, "getBookmarkStatuses")
      .mockResolvedValueOnce([]).mockReturnValueOnce(read.promise).mockResolvedValueOnce([]);
    vi.spyOn(service, "setProjectSaved").mockReturnValueOnce(write.promise);
    const { result, rerender } = renderHook(({ posts }) => useProjectBookmarks("owner", posts), { initialProps: { posts: [post] } });
    await waitFor(() => expect(result.current.ready).toBe(true));
    let updating!: Promise<void>;
    act(() => { updating = result.current.toggle(post._id); });
    expect(result.current.isPending(post._id)).toBe(true);
    rerender({ posts: [post, second] });
    await act(async () => { write.resolve(undefined); await updating; });
    await act(async () => { read.resolve([]); });
    expect(result.current.ready).toBe(true);
    expect(result.current.isSaved(post._id)).toBe(true);
    act(() => result.current.retry());
    await waitFor(() => expect(result.current.ready).toBe(true));
    expect(result.current.isSaved(post._id)).toBe(false);
  });

  it("does not let another owner's slow save overwrite this owner's confirmed local change", async () => {
    const oldWrite = deferred<void>();
    vi.spyOn(service, "getBookmarkStatuses").mockResolvedValue([]);
    const write = vi.spyOn(service, "setProjectSaved").mockReturnValueOnce(oldWrite.promise).mockResolvedValueOnce(undefined);
    const { result, rerender } = renderHook(({ owner }) => useProjectBookmarks(owner, [post]), { initialProps: { owner: "first-owner" } });
    await waitFor(() => expect(result.current.ready).toBe(true));
    let updating!: Promise<void>;
    act(() => { updating = result.current.toggle(post._id); });
    rerender({ owner: "second-owner" });
    await waitFor(() => expect(result.current.ready).toBe(true));
    expect(result.current.isSaved(post._id)).toBe(false);
    await act(async () => { await result.current.toggle(post._id); });
    expect(result.current.isSaved(post._id)).toBe(true);
    await act(async () => { oldWrite.resolve(undefined); await updating; });
    expect(result.current.isSaved(post._id)).toBe(true);
    expect(write).toHaveBeenCalledTimes(2);
  });
});
