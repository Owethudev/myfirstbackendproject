import { useRef, useState, type FormEvent, type ReactNode } from "react";
import { MessageCircle } from "lucide-react";
import { apiClient } from "../services/apiClient.ts";
import type { CommentItem, UserProfile } from "../types.ts";

const PAGE_SIZE = 20;
const configuredMaxLength = Number(import.meta.env.VITE_MAX_COMMENT_LENGTH);
const MAX_COMMENT_LENGTH = Number.isInteger(configuredMaxLength) && configuredMaxLength >= 1 && configuredMaxLength <= 5000
  ? configuredMaxLength
  : 1000;

type CommentsPage = {
  items: CommentItem[];
  currentPage: number;
  hasNextPage: boolean;
  totalItems: number;
};

type CommentSectionProps = {
  postId: string;
  commentCount: number;
  user: UserProfile | null;
  onCountChange: (postId: string, count: number) => void;
  actions?: ReactNode;
};

const initials = (username: string) =>
  username.slice(0, 2).toUpperCase() || "?";

const formatTime = (value: string) => {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "" : date.toLocaleString();
};

export function CommentSection({
  postId,
  commentCount,
  user,
  onCountChange,
  actions,
}: CommentSectionProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [comments, setComments] = useState<CommentItem[]>([]);
  const [page, setPage] = useState(1);
  const [hasNextPage, setHasNextPage] = useState(false);
  const [hasLoaded, setHasLoaded] = useState(false);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [draft, setDraft] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState("");
  const [error, setError] = useState("");
  const commentToggle = useRef<HTMLButtonElement>(null);
  const commentList = useRef<HTMLUListElement>(null);
  const editField = useRef<HTMLTextAreaElement>(null);
  const commentField = useRef<HTMLTextAreaElement>(null);
  const focusDeleteAction = useRef<string | null>(null);
  const focusEditor = useRef<string | null>(null);
  const focusEditAction = useRef<string | null>(null);

  const loadComments = async (nextPage = 1) => {
    setLoading(true);
    setError("");
    try {
      const data = await apiClient.get(
        `/api/v1/posts/${postId}/comments?page=${nextPage}&limit=${PAGE_SIZE}`,
      ) as CommentsPage;
      if (
        !Array.isArray(data?.items) ||
        typeof data.currentPage !== "number" ||
        typeof data.hasNextPage !== "boolean" ||
        typeof data.totalItems !== "number"
      ) {
        throw new Error("Comments could not load. Please try again.");
      }
      setComments((current) => nextPage === 1
        ? data.items
        : [...current, ...data.items.filter((item) => !current.some((existing) => existing._id === item._id))]);
      setPage(data.currentPage);
      setHasNextPage(data.hasNextPage);
      setHasLoaded(true);
      onCountChange(postId, data.totalItems);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Comments could not load.");
    } finally {
      setLoading(false);
    }
  };

  const toggle = () => {
    const open = !isOpen;
    setIsOpen(open);
    if (open && !hasLoaded && !loading) void loadComments();
  };

  const submitComment = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const content = draft.trim();
    if (!content || content.length > MAX_COMMENT_LENGTH || saving) return;
    commentField.current?.focus({ preventScroll: true });
    setSaving(true);
    setError("");
    try {
      const data = await apiClient.post(`/api/v1/posts/${postId}/comments`, { content }) as { comment: CommentItem; commentCount: number };
      setComments((current) => [data.comment, ...current]);
      setDraft("");
      setHasLoaded(true);
      onCountChange(postId, data.commentCount);
    } catch (submitError) {
      setError(submitError instanceof Error ? submitError.message : "Comment could not be posted.");
    } finally {
      setSaving(false);
    }
  };

  const saveEdit = async (commentId: string) => {
    const content = editDraft.trim();
    if (!content || content.length > MAX_COMMENT_LENGTH || saving) return;
    // Keep focus on a persistent editor control while the Save button is disabled.
    editField.current?.focus({ preventScroll: true });
    setSaving(true);
    setError("");
    try {
      const data = await apiClient.patch(`/api/v1/comments/${commentId}`, { content }) as { comment: CommentItem };
      setComments((current) => current.map((comment) => comment._id === commentId ? data.comment : comment));
      // Do not pull focus back if the user navigated somewhere else during the request.
      if (editField.current && document.activeElement === editField.current) {
        focusEditAction.current = commentId;
      }
      setEditingId(null);
      setEditDraft("");
    } catch (editError) {
      setError(editError instanceof Error ? editError.message : "Comment could not be updated.");
    } finally {
      setSaving(false);
    }
  };

  const removeComment = async (commentId: string) => {
    if (saving) return;
    // The action may disappear or be disabled; keep focus on the persistent list.
    commentList.current?.focus({ preventScroll: true });
    setSaving(true);
    setError("");
    try {
      const data = await apiClient.del(`/api/v1/comments/${commentId}`) as { commentCount: number };
      setComments((current) => current.filter((comment) => comment._id !== commentId));
      onCountChange(postId, data.commentCount ?? Math.max(0, commentCount - 1));
      if (comments.length === 1 && !hasNextPage && document.activeElement === commentList.current) {
        commentToggle.current?.focus({ preventScroll: true });
      }
    } catch (deleteError) {
      if (document.activeElement === commentList.current) focusDeleteAction.current = commentId;
      setError(deleteError instanceof Error ? deleteError.message : "Comment could not be deleted.");
    } finally {
      setSaving(false);
    }
  };

  const toggleButton = (
    <button
      type="button"
      className="comment-toggle"
      ref={commentToggle}
      onClick={toggle}
      aria-label={`${isOpen ? "Hide comments" : "Comments"} (${commentCount})`}
      aria-expanded={isOpen}
    >
      <MessageCircle size={18} aria-hidden="true" />
      <span>{commentCount}</span>
    </button>
  );

  return (
    <section className="comment-section" aria-label={actions ? "Project actions and comments" : "Post comments"}>
      {actions ? <div className="project-card-action-row">{toggleButton}{actions}</div> : toggleButton}
      {isOpen ? (
        <div className="comment-panel">
          {user ? (
            <form className="comment-form" onSubmit={submitComment}>
              <label className="sr-only" htmlFor={`comment-${postId}`}>Write a comment</label>
              <textarea
                id={`comment-${postId}`}
                value={draft}
                maxLength={MAX_COMMENT_LENGTH}
                onChange={(event) => setDraft(event.target.value)}
                placeholder="Share a thoughtful comment"
                rows={2}
                required
                ref={commentField}
                readOnly={saving}
                disabled={loading && !hasLoaded}
              />
              <div className="comment-form-footer">
                <span>{draft.trim().length}/{MAX_COMMENT_LENGTH}</span>
                <button type="submit" disabled={saving || !draft.trim() || draft.trim().length > MAX_COMMENT_LENGTH}>
                  {saving ? "Posting…" : "Comment"}
                </button>
              </div>
            </form>
          ) : <p className="comment-sign-in">Sign in to join the conversation.</p>}

          {error ? (
            <div className="comment-error" role="alert">
              <span>{error}</span>
              {!hasLoaded ? <button type="button" onClick={() => { commentToggle.current?.focus({ preventScroll: true }); void loadComments(); }}>Retry</button> : null}
            </div>
          ) : null}
          {loading && !hasLoaded ? <p className="comment-state" role="status">Loading comments…</p> : null}
          {hasLoaded && comments.length === 0 && !error ? <p className="comment-state">No comments yet. Start the conversation.</p> : null}

          <ul className="comment-list" ref={commentList} tabIndex={-1} aria-label="Comments">
            {comments.map((comment) => {
              const isOwner = user?.id === comment.author.id;
              return (
                <li className="comment-item" key={comment._id}>
                  <span className="comment-avatar" aria-hidden="true">{initials(comment.author.username)}</span>
                  <div className="comment-content">
                    <div className="comment-meta">
                      <strong>{comment.author.username}</strong>
                      <time dateTime={comment.createdAt}>{formatTime(comment.createdAt)}</time>
                    </div>
                    {editingId === comment._id ? (
                      <div className="comment-edit-form">
                        <textarea
                          aria-label="Edit comment"
                          rows={2}
                          maxLength={MAX_COMMENT_LENGTH}
                          value={editDraft}
                          readOnly={saving}
                          ref={(node) => {
                            editField.current = node;
                            if (node && focusEditor.current === comment._id) {
                              focusEditor.current = null;
                              node.focus({ preventScroll: true });
                            }
                          }}
                          onChange={(event) => setEditDraft(event.target.value)}
                        />
                        <button type="button" disabled={saving || !editDraft.trim()} onClick={() => void saveEdit(comment._id)}>{saving ? "Saving…" : "Save"}</button>
                        <button type="button" disabled={saving} onClick={() => { focusEditAction.current = comment._id; setEditingId(null); setEditDraft(""); }}>Cancel</button>
                      </div>
                    ) : <p className="comment-text">{comment.content}</p>}
                    {isOwner && editingId !== comment._id ? (
                      <div className="comment-actions">
                        <button
                          type="button"
                          disabled={saving}
                          ref={(node) => {
                            if (node && !node.disabled && focusEditAction.current === comment._id) {
                              focusEditAction.current = null;
                              node.focus({ preventScroll: true });
                            }
                          }}
                          onClick={() => {
                            focusEditor.current = comment._id;
                            setEditingId(comment._id);
                            setEditDraft(comment.content);
                          }}
                        >Edit</button>
                        <button
                          type="button"
                          disabled={saving}
                          ref={(node) => {
                            if (node && !node.disabled && focusDeleteAction.current === comment._id) {
                              focusDeleteAction.current = null;
                              node.focus({ preventScroll: true });
                            }
                          }}
                          onClick={() => void removeComment(comment._id)}
                        >Delete</button>
                      </div>
                    ) : null}
                  </div>
                </li>
              );
            })}
          </ul>
          {hasNextPage ? (
            <button type="button" className="comment-load-more" disabled={loading} onClick={() => { commentList.current?.focus({ preventScroll: true }); void loadComments(page + 1); }}>
              {loading ? "Loading…" : "Load older comments"}
            </button>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
