import { Link } from "react-router-dom";
import { useProjectBookmarks } from "../hooks/useProjectBookmarks.ts";
import { motion } from "framer-motion";
import { Bookmark, ChevronDown, Trash2 } from "lucide-react";
import { CommentSection } from "./CommentSection.tsx";
import { getSafeExternalUrl } from "../utils.ts";
import type { FeedRequestState, PostItem, UserProfile } from "../types.ts";

type FeedProps = {
  posts: PostItem[];
  user: UserProfile | null;
  viewMode: "current" | "grid";
  requestState: FeedRequestState;
  isSearching?: boolean;
  onRetry: () => void;
  onViewModeChange: (view: "current" | "grid") => void;
  onDeletePost: (postId: string) => void;
  onCommentCountChange?: (postId: string, count: number) => void;
};

export function Feed({
  posts,
  user,
  viewMode,
  requestState,
  isSearching = false,
  onRetry,
  onViewModeChange,
  onDeletePost,
  onCommentCountChange = () => {},
}: FeedProps) {
  // This part shows project posts and the buttons that belong to each post.
  const isGridView = viewMode === "grid";
  const bookmarks = useProjectBookmarks(user?.id, posts);

  return (
    <motion.section
      id="feed"
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.35, delay: 0.06 }}
      className="content-feed project-feed"
      data-tour="feed"
    >
      <div className="feed-heading">
        <div className="min-w-0 flex-1">
          <p className="eyebrow">
            Community feed
          </p>
          <h2>
            SHOW US YOUR WORK
          </h2>
          {user ? <Link className="content-card-link" to="/saved-projects">Saved projects</Link> : null}
        </div>

        <div className="view-switch" data-tour="post-layout">
          <button
            type="button"
            onClick={() => onViewModeChange("current")}
            className={viewMode === "current" ? "is-active" : ""}
            aria-pressed={viewMode === "current"}
          >
            List
          </button>
          <button
            type="button"
            onClick={() => onViewModeChange("grid")}
            className={viewMode === "grid" ? "is-active" : ""}
            aria-pressed={viewMode === "grid"}
          >
            Grid
          </button>
        </div>
      </div>

      {bookmarks.statusError ? <div className="feed-empty-state" role="status">
        <p>Saved project controls are temporarily unavailable.</p>
        <button type="button" onClick={bookmarks.retry}>Retry saved projects</button>
      </div> : null}
      {bookmarks.actionError ? <p role="alert">{bookmarks.actionError}</p> : null}

      {requestState.status === "error" ? (
        <div className="feed-empty-state" role="alert">
          <p>{requestState.message}</p>
          <button type="button" onClick={onRetry}>
            Retry loading posts
          </button>
        </div>
      ) : null}

      {requestState.status === "loading" && posts.length === 0 ? (
        <div className="feed-empty-state" role="status">
          Loading posts...
        </div>
      ) : requestState.status === "ready" && posts.length === 0 ? (
        <div className="feed-empty-state">
          {isSearching ? "No matching projects." : "No posts yet. Be the first to share a project and spark the feed."}
        </div>
      ) : posts.length > 0 ? (
        <div
          className={
            isGridView ? "grid gap-4 grid-cols-2 md:grid-cols-3" : "space-y-4"
          }
        >
          {posts.map((post) => {
            const portfolioUrl = getSafeExternalUrl(post.portfolio);
            return (
            <motion.article
              key={post._id}
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              className="content-card"
            >
              <div
                className="content-card-cover project-card-cover"
              >
                <div>
                  <p className="card-author">
                    {post.author ? post.author.toUpperCase() : "CREATOR"}
                  </p>
                  <h3 className="card-title">
                    <Link className="hover:underline focus-visible:underline" to={`/projects/${encodeURIComponent(post._id)}`}>
                      {post.name}
                    </Link>
                  </h3>
                </div>
                {isGridView && user && post.author === user.username ? (
                  <button
                    type="button"
                    className="delete-content-button"
                    onClick={() => onDeletePost(post._id)}
                    aria-label="Delete post"
                  >
                    <Trash2 size={16} />
                  </button>
                ) : null}
              </div>

              {!isGridView ? (
                <div className="content-card-body">
                  <div className="flex items-center justify-between">
                    <div>
                      <p className="content-card-name">
                        {post.name}
                      </p>
                      <p className="content-card-meta">
                        Creator • {post.author ?? "Unknown"}
                      </p>
                    </div>
                  </div>

                  <p className="content-card-description">
                    {post.description}
                  </p>

                  {portfolioUrl ? (
                    <a
                      href={portfolioUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="content-card-link"
                    >
                      View project / portfolio
                    </a>
                  ) : (
                    <p className="content-card-link" role="status">
                      Portfolio link unavailable
                    </p>
                  )}

                  <div className="content-card-footer">
                    <div className="flex gap-2"></div>
                    {user && post.author === user.username ? (
                      <button
                        type="button"
                        className="delete-content-button"
                        onClick={() => onDeletePost(post._id)}
                        aria-label="Delete post"
                      >
                        <Trash2 size={16} />
                      </button>
                    ) : null}
                  </div>
                </div>
              ) : (
                <details className="project-card-details">
                  <summary>
                    <span>More details</span>
                    <ChevronDown size={17} aria-hidden="true" />
                  </summary>
                  <div className="project-card-details-body">
                    <p className="content-card-meta">
                      Creator • {post.author ?? "Unknown"}
                    </p>
                    <p className="content-card-description">
                      {post.description}
                    </p>
                    {portfolioUrl ? (
                      <a
                        href={portfolioUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="content-card-link"
                      >
                        View project / portfolio
                      </a>
                    ) : (
                      <p className="content-card-link" role="status">
                        Portfolio link unavailable
                      </p>
                    )}
                  </div>
                </details>
              )}
              {user ? <div className="bookmark-project-action">
                <button
                  type="button"
                  className="comment-toggle"
                  disabled={!bookmarks.ready || bookmarks.isPending(post._id)}
                  aria-pressed={bookmarks.isSaved(post._id)}
                  aria-label={`Save project: ${post.name}`}
                  onClick={() => void bookmarks.toggle(post._id)}
                >
                  <Bookmark size={16} fill={bookmarks.isSaved(post._id) ? "currentColor" : "none"} aria-hidden="true" />
                  {bookmarks.isSaved(post._id) ? "Saved" : "Save"}
                </button>
              </div> : null}
              <CommentSection
                postId={post._id}
                commentCount={post.commentCount ?? 0}
                user={user}
                onCountChange={onCommentCountChange}
              />
            </motion.article>
            );
          })}
        </div>
      ) : null}
    </motion.section>
  );
}
