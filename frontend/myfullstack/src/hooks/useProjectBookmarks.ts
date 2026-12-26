import { useEffect, useRef, useState } from "react";
import type { PostItem } from "../types.ts";
import { getBookmarkStatuses, setProjectSaved } from "../services/bookmarkService.ts";

export function useProjectBookmarks(owner: string | undefined, posts: PostItem[]) {
  const idsKey = JSON.stringify(posts.map(({ _id }) => _id));
  const [catalog, setCatalog] = useState<{ key: string; saved: Set<string> | null }>();
  const [changes, setChanges] = useState<Map<string, { saved: boolean; version: number }>>(() => new Map());
  const writeVersion = useRef(0);
  const [pending, setPending] = useState<string[]>([]);
  const [actionError, setActionError] = useState<{ owner: string; message: string }>();
  const [revision, setRevision] = useState(0);
  const pendingKeys = useRef(new Set<string>());
  const catalogKey = JSON.stringify([owner, idsKey, revision]);

  useEffect(() => {
    if (!owner) return;
    const ids: string[] = JSON.parse(idsKey);
    if (ids.length === 0) return;
    let active = true;
    const readVersion = writeVersion.current;
    void getBookmarkStatuses(ids).then(
      (saved) => {
        if (!active) return;
        setCatalog({ key: catalogKey, saved: new Set(saved) });
        // A fresh server read supersedes earlier receipts, but never a write
        // acknowledged while that read was in flight.
        setChanges((value) => new Map([...value].filter(([, change]) => change.version > readVersion)));
      },
      () => { if (active) setCatalog({ key: catalogKey, saved: null }); },
    );
    return () => { active = false; };
  }, [owner, idsKey, catalogKey]);

  const visibleCatalog = catalog?.key === catalogKey ? catalog.saved : undefined;
  const requestKey = (id: string) => JSON.stringify([owner, id]);
  const isSaved = (id: string) => changes.get(requestKey(id))?.saved ??
    visibleCatalog?.has(id) ?? false;

  async function toggle(id: string) {
    if (!owner || !visibleCatalog) return;
    const key = requestKey(id);
    if (pendingKeys.current.has(key)) return;
    const saved = !isSaved(id);
    pendingKeys.current.add(key);
    setPending((value) => [...value, key]);
    setActionError(undefined);
    try {
      await setProjectSaved(id, saved);
      const version = ++writeVersion.current;
      setChanges((value) => new Map(value).set(key, { saved, version }));
    } catch (error) {
      // A slow write may already have completed. Read the status again before retry.
      setChanges((value) => {
        const remaining = new Map(value);
        remaining.delete(key);
        return remaining;
      });
      setRevision((value) => value + 1);
      setActionError({ owner, message: error instanceof Error ? error.message : "Unable to update saved projects." });
    } finally {
      pendingKeys.current.delete(key);
      setPending((value) => value.filter((entry) => entry !== key));
    }
  }

  return {
    isSaved,
    isPending: (id: string) => pending.includes(requestKey(id)),
    ready: Boolean(visibleCatalog),
    statusError: visibleCatalog === null,
    actionError: owner === actionError?.owner ? actionError?.message : undefined,
    retry: () => setRevision((value) => value + 1),
    toggle,
  };
}
