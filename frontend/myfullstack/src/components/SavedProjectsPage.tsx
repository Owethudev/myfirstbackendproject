import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { Bookmark } from "lucide-react";
import { listSavedProjects, setProjectSaved, type SavedProjectsResult } from "../services/bookmarkService.ts";
import { getSafeExternalUrl } from "../utils.ts";
import { StateNotice, StateSkeleton } from "./PageStates.tsx";

export function SavedProjectsPage() {
  const [page, setPage] = useState(1);
  const [revision, setRevision] = useState(0);
  const [loaded, setLoaded] = useState<{ key: string; result?: SavedProjectsResult; error?: string }>();
  const [removing, setRemoving] = useState<string>();
  const [actionError, setActionError] = useState("");
  const heading = useRef<HTMLHeadingElement>(null);
  const key = `${page}:${revision}`;
  const retry = () => setRevision((value) => value + 1);
  const navigatePage = (nextPage: number) => {
    heading.current?.focus();
    setPage(nextPage);
  };

  useEffect(() => {
    let active = true;
    void listSavedProjects(page).then(
      (result) => {
        if (!active) return;
        if (page > 1 && result.items.length === 0) setPage(page - 1);
        else setLoaded({ key, result });
      },
      (error: unknown) => {
        if (active) setLoaded({ key, error: error instanceof Error ? error.message : "Unable to load saved projects." });
      },
    );
    return () => { active = false; };
  }, [key, page]);

  async function remove(postId: string) {
    if (removing) return;
    // The focused button is disabled during removal and disappears during the refresh.
    heading.current?.focus();
    setRemoving(postId);
    setActionError("");
    try {
      await setProjectSaved(postId, false);
      retry();
    } catch (error) {
      setActionError(error instanceof Error ? error.message : "Unable to remove the saved project.");
    } finally {
      setRemoving(undefined);
    }
  }

  const current = loaded?.key === key ? loaded : undefined;

  return (
    <main className="group-page-shell">
      <div className="group-page-topbar">
        <Link className="group-back-link" to="/">Back to feed</Link>
      </div>
      <section className="group-discovery-content" aria-labelledby="saved-projects-title">
        <div className="group-discovery-heading">
          <h1 id="saved-projects-title" ref={heading} tabIndex={-1}>Saved projects</h1>
          <p>Only you can see these projects.</p>
        </div>
        {!current ? <StateSkeleton label="Loading saved projects…" layout="groups" count={3} /> : null}
        {current?.error ? (
          <StateNotice variant="error" title="Saved projects unavailable" message={current.error}>
            <button className="group-filter-button" type="button" onClick={() => { heading.current?.focus(); retry(); }}>Try again</button>
          </StateNotice>
        ) : null}
        {actionError ? <p role="alert">{actionError}</p> : null}
        {current?.result?.items.length === 0 ? (
          <StateNotice icon={Bookmark} title="No saved projects yet" message="Save a project from the feed to find it here." />
        ) : null}
        {current?.result ? <>
          <div className="group-discovery-grid">
            {current.result.items.map((post) => {
              const portfolio = getSafeExternalUrl(post.portfolio);
              return <article className="group-discovery-card" key={post._id}>
                <h2>{post.name}</h2>
                <p className="group-card-owner">Creator: {post.author ?? "Unknown"}</p>
                <p className="group-card-description">{post.description}</p>
                {portfolio ? <a className="content-card-link" href={portfolio} target="_blank" rel="noreferrer">View project / portfolio</a> : null}
                <button type="button" className="comment-toggle" disabled={Boolean(removing)}
                  onClick={() => void remove(post._id)} aria-label={`Remove ${post.name} from saved projects`}>
                  {removing === post._id ? "Removing…" : "Remove from saved"}
                </button>
              </article>;
            })}
          </div>
          {page > 1 || current.result.hasNextPage ? <nav className="group-pagination" aria-label="Saved project pages">
            <button type="button" disabled={page === 1 || Boolean(removing)} onClick={() => navigatePage(page - 1)}>Previous</button>
            <span>Page {page}</span>
            <button type="button" disabled={!current.result.hasNextPage || Boolean(removing)} onClick={() => navigatePage(page + 1)}>Next</button>
          </nav> : null}
        </> : null}
      </section>
    </main>
  );
}
