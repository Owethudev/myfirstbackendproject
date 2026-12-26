import { Copy } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { buildApiUrl, COMMUNITY_REQUEST_TIMEOUT_MS, parseJsonResponse, withCommunityRequestDeadline } from "../api.ts";
import { getSafeExternalUrl } from "../utils.ts";
import type { PostItem, UserProfile } from "../types.ts";
import { CommentSection } from "./CommentSection.tsx";
import { StateNotice, StateSkeleton } from "./PageStates.tsx";
import "./project-share.css";

type ProjectResult =
  | { kind: "missing" }
  | { kind: "error" }
  | { kind: "ready"; post: PostItem };

const PROJECT_STARTUP_TIMEOUT_MS = 60_000;

const queryProject = (id: string, timeoutMs: number, parentSignal: AbortSignal) => withCommunityRequestDeadline(async (signal): Promise<ProjectResult> => {
  if (!/^[a-f0-9]{24}$/i.test(id)) return { kind: "missing" };
  const response = await fetch(buildApiUrl(`/api/v1/posts/public/${encodeURIComponent(id)}`), { signal });
  if (response.status === 404) return { kind: "missing" };
  if (!response.ok) return { kind: "error" };
  const data = await parseJsonResponse<{ post?: PostItem; success?: boolean }>(response);
  const post = data?.post;
  // The count is rendered directly by CommentSection. Match the feed validation
  // while allowing older records that omit this optional field.
  if (data?.success === false || !post || typeof post._id !== "string" || post._id.toLowerCase() !== id.toLowerCase()
    || typeof post.name !== "string" || typeof post.description !== "string"
    || (post.commentCount != null && (!Number.isSafeInteger(post.commentCount) || post.commentCount < 0))) {
    return { kind: "error" };
  }
  return { kind: "ready", post };
}, timeoutMs, parentSignal);

export function ProjectDetailsPage({ user, onBrowseFeed }: {
  user: UserProfile | null;
  onBrowseFeed: () => void;
}) {
  const { projectId = "" } = useParams();
  const detailsRegion = useRef<HTMLElement>(null);
  const [attempt, setAttempt] = useState(0);
  const [slowRequestKey, setSlowRequestKey] = useState<string>();
  const [result, setResult] = useState<{ key: string; result: ProjectResult } | null>(null);
  const requestKey = `${projectId}:${attempt}`;
  const view = result?.key === requestKey ? result.result : null;

  useEffect(() => {
    const controller = new AbortController();
    // A shared link can be a visitor's first request to an idle backend.
    const startupTimer = attempt === 0
      ? window.setTimeout(() => setSlowRequestKey(requestKey), COMMUNITY_REQUEST_TIMEOUT_MS)
      : undefined;
    void queryProject(projectId, attempt === 0 ? PROJECT_STARTUP_TIMEOUT_MS : COMMUNITY_REQUEST_TIMEOUT_MS, controller.signal).then(
      (value) => { if (!controller.signal.aborted) setResult({ key: requestKey, result: value }); },
      () => { if (!controller.signal.aborted) setResult({ key: requestKey, result: { kind: "error" } }); },
    ).finally(() => window.clearTimeout(startupTimer));
    return () => {
      window.clearTimeout(startupTimer);
      controller.abort();
    };
  }, [projectId, requestKey, attempt]);

  const pageTitle = view?.kind === "ready" ? view.post.name
    : view?.kind === "missing" ? "Project not found"
      : view?.kind === "error" ? "Project unavailable" : null;
  useEffect(() => {
    if (!pageTitle) return;
    const previous = document.title;
    document.title = `${pageTitle} · SNPL PORT`;
    return () => { document.title = previous; };
  }, [pageTitle]);

  return (
    <main className="group-page-shell">
      <div className="group-page-topbar">
        <Link to="/" onClick={() => { if (!user) onBrowseFeed(); }}>← Back to the feed</Link>
      </div>
      <section ref={detailsRegion} className="group-discovery-content" aria-label="Project details" tabIndex={-1}>
        {view === null ? <StateSkeleton label={attempt === 0 && slowRequestKey === requestKey
          ? "Still loading this project. The server may be starting up after being idle."
          : "Loading project…"} /> : null}
        {view?.kind === "missing" ? (
          <StateNotice title="Project not found" message="This project may have been removed or the link may be incorrect." variant="missing" heading="h1" />
        ) : null}
        {view?.kind === "error" ? (
          <StateNotice title="Project unavailable" message="This project couldn’t load. Please try again." variant="error" heading="h1">
            <button type="button" className="group-filter-button" onClick={() => {
              detailsRegion.current?.focus({ preventScroll: true });
              setAttempt((value) => value + 1);
            }}>Try again</button>
          </StateNotice>
        ) : null}
        {view?.kind === "ready" ? <ProjectContent key={view.post._id} post={view.post} user={user} /> : null}
      </section>
    </main>
  );
}

function ProjectContent({ post, user }: { post: PostItem; user: UserProfile | null }) {
  const [commentCount, setCommentCount] = useState(post.commentCount ?? 0);
  const portfolioUrl = getSafeExternalUrl(typeof post.portfolio === "string" ? post.portfolio : null);
  const shareUrl = new URL(`/projects/${encodeURIComponent(post._id)}`, window.location.origin).href;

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
        <ProjectShare url={shareUrl} />
      </div>
      <CommentSection postId={post._id} commentCount={commentCount} user={user} onCountChange={(_, count) => setCommentCount(count)} />
    </article>
  );
}

const COPY_HOLD_MS = 2_850;
const COPY_SETTLE_MS = 430;
type SharePhase = "idle" | "copied" | "settling" | "manual";

function ProjectShare({ url }: { url: string }) {
  const [feedback, setFeedback] = useState<{ phase: SharePhase; version: number }>({ phase: "idle", version: 0 });
  const copying = useRef(false);
  const { phase, version } = feedback;
  const copied = phase === "copied" || phase === "settling";

  useEffect(() => {
    if (phase !== "copied" && phase !== "settling") return;
    const next = phase === "copied" ? "settling" : "idle";
    const timer = window.setTimeout(
      () => setFeedback({ phase: next, version }),
      phase === "copied" ? COPY_HOLD_MS : COPY_SETTLE_MS,
    );
    return () => window.clearTimeout(timer);
  }, [phase, version]);

  const copyLink = async () => {
    if (copying.current) return;
    copying.current = true;
    try {
      await navigator.clipboard.writeText(url);
      setFeedback((previous) => ({ phase: "copied", version: previous.version + 1 }));
    } catch {
      setFeedback((previous) => ({ ...previous, phase: "manual" }));
    } finally {
      copying.current = false;
    }
  };

  return (
    <div className="project-share" data-phase={phase}>
      <div className="project-share-row">
        {phase === "manual" ? (
          <input className="project-share-url" aria-label="Copy this project link" readOnly value={url}
            onFocus={(event) => event.currentTarget.select()} />
        ) : (
          <div className="project-share-preview">
            <span className="project-share-text">
              <span className="project-share-value" title={url}>{url}</span>
              {copied ? (
                <span key={version} className="project-share-mark" aria-hidden="true">
                  <span className="project-share-selection" />
                  <span className="project-share-pointer project-share-sweep" />
                </span>
              ) : null}
            </span>
            {copied ? <span key={version} className="project-share-pointer project-share-arc" aria-hidden="true" /> : null}
          </div>
        )}
        <button type="button" className="project-share-button" aria-label="Copy project link"
          onClick={() => void copyLink()}>
          <span className="project-share-label" aria-hidden="true">
            {phase === "copied" ? "Copied" : <><Copy size={15} strokeWidth={2} />Copy</>}
          </span>
          {copied ? <span key={version} className="project-share-fill" aria-hidden="true">{phase === "copied" ? "Copied" : null}</span> : null}
        </button>
      </div>
      <p className="project-share-status" role="status">
        {copied ? "Copied to clipboard" : phase === "manual" ? "Select the link to copy it manually." : ""}
      </p>
    </div>
  );
}
