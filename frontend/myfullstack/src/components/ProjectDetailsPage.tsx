import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { buildApiUrl, parseJsonResponse, withCommunityRequestDeadline } from "../api.ts";
import { getSafeExternalUrl } from "../utils.ts";
import type { PostItem, UserProfile } from "../types.ts";
import { CommentSection } from "./CommentSection.tsx";

type ProjectResult =
  | { kind: "missing" }
  | { kind: "error" }
  | { kind: "ready"; post: PostItem };

const queryProject = (id: string) => withCommunityRequestDeadline(async (signal): Promise<ProjectResult> => {
  if (!/^[a-f0-9]{24}$/i.test(id)) return { kind: "missing" };
  const response = await fetch(buildApiUrl(`/api/v1/posts/public/${encodeURIComponent(id)}`), { signal });
  if (response.status === 404) return { kind: "missing" };
  if (!response.ok) return { kind: "error" };
  const data = await parseJsonResponse<{ post?: PostItem }>(response);
  const post = data?.post;
  if (!post || typeof post._id !== "string" || post._id.toLowerCase() !== id.toLowerCase()
    || typeof post.name !== "string" || typeof post.description !== "string") {
    return { kind: "error" };
  }
  return { kind: "ready", post };
});

export function ProjectDetailsPage({ user, onBrowseFeed }: {
  user: UserProfile | null;
  onBrowseFeed: () => void;
}) {
  const { projectId = "" } = useParams();
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{ key: string; result: ProjectResult } | null>(null);
  const requestKey = `${projectId}:${attempt}`;
  const view = result?.key === requestKey ? result.result : null;

  useEffect(() => {
    let active = true;
    void queryProject(projectId).then(
      (value) => { if (active) setResult({ key: requestKey, result: value }); },
      () => { if (active) setResult({ key: requestKey, result: { kind: "error" } }); },
    );
    return () => { active = false; };
  }, [projectId, requestKey]);

  const name = view?.kind === "ready" ? view.post.name : null;
  useEffect(() => {
    if (!name) return;
    const previous = document.title;
    document.title = `${name} · SNPL PORT`;
    return () => { document.title = previous; };
  }, [name]);

  return (
    <main className="group-page-shell">
      <div className="group-page-topbar">
        <Link to="/" onClick={() => { if (!user) onBrowseFeed(); }}>← Back to the feed</Link>
      </div>
      <section className="group-discovery-content" aria-label="Project details">
        {view === null ? <p role="status">Loading project…</p> : null}
        {view?.kind === "missing" ? (
          <><h1>Project not found</h1><p>This project may have been removed or the link may be incorrect.</p></>
        ) : null}
        {view?.kind === "error" ? (
          <>
            <h1>Project unavailable</h1>
            <p role="alert">This project couldn’t load. Please try again.</p>
            <button type="button" className="group-filter-button" onClick={() => setAttempt((value) => value + 1)}>Try again</button>
          </>
        ) : null}
        {view?.kind === "ready" ? <ProjectContent key={view.post._id} post={view.post} user={user} /> : null}
      </section>
    </main>
  );
}

function ProjectContent({ post, user }: { post: PostItem; user: UserProfile | null }) {
  const [commentCount, setCommentCount] = useState(post.commentCount ?? 0);
  const [shareState, setShareState] = useState<"idle" | "copied" | "manual">("idle");
  const portfolioUrl = getSafeExternalUrl(typeof post.portfolio === "string" ? post.portfolio : null);
  const shareUrl = new URL(`/projects/${encodeURIComponent(post._id)}`, window.location.origin).href;

  const copyShareLink = async () => {
    try {
      await navigator.clipboard.writeText(shareUrl);
      setShareState("copied");
    } catch {
      setShareState("manual");
    }
  };

  return (
    <article className="content-card">
      <header className="group-discovery-heading p-5">
        <p className="eyebrow">Community project</p>
        <h1>{post.name}</h1>
        <p>By {typeof post.author === "string" && post.author ? post.author : "Unknown"}</p>
      </header>
      <div className="content-card-body">
        <p className="content-card-description whitespace-pre-wrap break-words">{post.description}</p>
        {portfolioUrl ? (
          <a className="content-card-link" href={portfolioUrl} target="_blank" rel="noreferrer">View project / portfolio</a>
        ) : null}
        <div>
          <button type="button" className="group-filter-button" onClick={() => void copyShareLink()}>Copy project link</button>
          {shareState === "copied" ? <p role="status">Project link copied.</p> : null}
          {shareState === "manual" ? (
            <label className="block">
              Copy this project link
              <input className="block w-full" readOnly value={shareUrl} onFocus={(event) => event.currentTarget.select()} />
            </label>
          ) : null}
        </div>
      </div>
      <CommentSection postId={post._id} commentCount={commentCount} user={user} onCountChange={(_, count) => setCommentCount(count)} />
    </article>
  );
}
