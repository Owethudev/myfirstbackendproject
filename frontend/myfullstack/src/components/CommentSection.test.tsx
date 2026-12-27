import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { apiClient } from "../services/apiClient";
import { CommentSection } from "./CommentSection";

vi.mock("../services/apiClient", () => ({
  apiClient: { get: vi.fn(), post: vi.fn(), patch: vi.fn(), del: vi.fn() },
}));

const user = { id: "user-1", username: "Maya", email: "maya@example.test", role: "user" as const };
const comment = {
  _id: "comment-1",
  post: "post-1",
  content: "A useful project.",
  createdAt: "2026-12-02T09:00:00.000Z",
  updatedAt: "2026-12-02T09:00:00.000Z",
  author: { id: user.id, username: user.username },
};
const asApiResponse = (value: unknown) =>
  value as Awaited<ReturnType<typeof apiClient.get>>;

describe("CommentSection", () => {
  beforeEach(() => vi.resetAllMocks());

  it("loads comments only when opened, shows owner actions, and supports edit and delete", async () => {
    vi.mocked(apiClient.get).mockResolvedValue(asApiResponse({ items: [comment], currentPage: 1, hasNextPage: false, totalItems: 1 }));
    vi.mocked(apiClient.patch).mockResolvedValue(asApiResponse({ comment: { ...comment, content: "Edited safely" } }));
    vi.mocked(apiClient.del).mockResolvedValue(asApiResponse({ success: true, postId: "post-1", commentCount: 0 }));
    const onCountChange = vi.fn();
    render(<CommentSection postId="post-1" commentCount={1} user={user} onCountChange={onCountChange} />);

    expect(apiClient.get).not.toHaveBeenCalled();
    const commentsButton = screen.getByRole("button", { name: "Comments (1)" });
    expect(commentsButton.querySelector("svg")).toBeInTheDocument();
    fireEvent.click(commentsButton);
    expect(await screen.findByText("A useful project.")).toBeInTheDocument();
    expect(screen.getByText("MA")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Edit" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Delete" })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Edit" }));
    fireEvent.change(screen.getByRole("textbox", { name: "Edit comment" }), { target: { value: "Edited safely" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(apiClient.patch).toHaveBeenCalledWith("/api/v1/comments/comment-1", { content: "Edited safely" }));
    expect(await screen.findByText("Edited safely")).toBeInTheDocument();
    expect(apiClient.patch).toHaveBeenCalledWith("/api/v1/comments/comment-1", { content: "Edited safely" });

    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    await waitFor(() => expect(screen.queryByText("Edited safely")).not.toBeInTheDocument());
    expect(apiClient.del).toHaveBeenCalledWith("/api/v1/comments/comment-1");
    expect(onCountChange).toHaveBeenLastCalledWith("post-1", 0);
  });

  it("validates and submits trimmed text once with a loading state", async () => {
    let resolvePost: ((value: unknown) => void) | undefined;
    vi.mocked(apiClient.get).mockResolvedValue(asApiResponse({ items: [], currentPage: 1, hasNextPage: false, totalItems: 0 }));
    vi.mocked(apiClient.post).mockImplementation(() => new Promise((resolve) => { resolvePost = (value) => resolve(asApiResponse(value)); }));
    render(<CommentSection postId="post-1" commentCount={0} user={user} onCountChange={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: "Comments (0)" }));
    expect(await screen.findByText("No comments yet. Start the conversation.")).toBeInTheDocument();
    const input = screen.getByRole("textbox", { name: "Write a comment" });
    fireEvent.change(input, { target: { value: "   " } });
    expect(screen.getByRole("button", { name: "Comment" })).toBeDisabled();
    fireEvent.change(input, { target: { value: "  Hello  " } });
    fireEvent.click(screen.getByRole("button", { name: "Comment" }));
    fireEvent.click(screen.getByRole("button", { name: "Posting…" }));
    expect(screen.getByRole("button", { name: "Posting…" })).toBeDisabled();
    expect(apiClient.post).toHaveBeenCalledTimes(1);
    expect(apiClient.post).toHaveBeenCalledWith("/api/v1/posts/post-1/comments", { content: "Hello" });
    resolvePost?.({ comment: { ...comment, content: "Hello" }, commentCount: 1 });
    expect(await screen.findByText("Hello")).toBeInTheDocument();
    expect(input).toHaveValue("");
    expect(input).toHaveFocus();
  });

  it("shows guest guidance, empty states, and API failures", async () => {
    vi.mocked(apiClient.get)
      .mockResolvedValueOnce(asApiResponse({ items: [], currentPage: 1, hasNextPage: false, totalItems: 0 }))
      .mockRejectedValueOnce(new Error("Network unavailable"));
    const { unmount } = render(<CommentSection postId="post-1" commentCount={0} user={null} onCountChange={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: "Comments (0)" }));
    expect(await screen.findByText("Sign in to join the conversation.")).toBeInTheDocument();
    expect(await screen.findByText("No comments yet. Start the conversation.")).toBeInTheDocument();

    unmount();
    render(<CommentSection postId="post-2" commentCount={0} user={null} onCountChange={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: "Comments (0)" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Network unavailable");
    expect(screen.getByRole("button", { name: "Retry" })).toBeInTheDocument();
  });

  it("keeps keyboard focus on the comment toggle when retrying a failed initial load", async () => {
    vi.mocked(apiClient.get)
      .mockRejectedValueOnce(new Error("Network unavailable"))
      .mockResolvedValueOnce(asApiResponse({ items: [comment], currentPage: 1, hasNextPage: false, totalItems: 1 }));
    render(<CommentSection postId="post-1" commentCount={1} user={null} onCountChange={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: "Comments (1)" }));
    const retry = await screen.findByRole("button", { name: "Retry" });
    retry.focus();
    fireEvent.click(retry);
    expect(screen.getByRole("button", { name: "Hide comments (1)" })).toHaveFocus();
    expect(await screen.findByText(comment.content)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Hide comments (1)" })).toHaveFocus();
  });

  it("keeps focus within the comments when the last older page removes its button", async () => {
    const olderComment = { ...comment, _id: "comment-2", content: "An earlier comment." };
    vi.mocked(apiClient.get)
      .mockResolvedValueOnce(asApiResponse({ items: [comment], currentPage: 1, hasNextPage: true, totalItems: 2 }))
      .mockResolvedValueOnce(asApiResponse({ items: [olderComment], currentPage: 2, hasNextPage: false, totalItems: 2 }));
    render(<CommentSection postId="post-1" commentCount={2} user={null} onCountChange={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: "Comments (2)" }));
    const loadOlder = await screen.findByRole("button", { name: "Load older comments" });
    loadOlder.focus();
    fireEvent.click(loadOlder);
    expect(screen.getByRole("list")).toHaveFocus();
    expect(await screen.findByText(olderComment.content)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Load older comments" })).not.toBeInTheDocument();
    expect(screen.getByText(comment.content)).toBeInTheDocument();
    expect(screen.getByRole("list")).toHaveFocus();
    expect(apiClient.get).toHaveBeenLastCalledWith("/api/v1/posts/post-1/comments?page=2&limit=20");
  });

  it("focuses the editor and returns focus to the same comment when cancelled", async () => {
    const other = { ...comment, _id: "comment-2", content: "Another comment." };
    vi.mocked(apiClient.get).mockResolvedValue(asApiResponse({ items: [comment, other], currentPage: 1, hasNextPage: false, totalItems: 2 }));
    render(<CommentSection postId="post-1" commentCount={2} user={user} onCountChange={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: "Comments (2)" }));
    await screen.findByText(other.content);
    const edit = screen.getAllByRole("button", { name: "Edit" })[1];
    edit.focus();
    fireEvent.click(edit);
    const editor = screen.getByRole("textbox", { name: "Edit comment" });
    expect(editor).toHaveFocus();
    expect(editor).toHaveValue(other.content);
    const cancel = screen.getByRole("button", { name: "Cancel" });
    cancel.focus();
    fireEvent.click(cancel);
    expect(screen.getAllByRole("button", { name: "Edit" })[1]).toHaveFocus();
    expect(screen.getByText(other.content)).toBeInTheDocument();
    expect(apiClient.patch).not.toHaveBeenCalled();
  });

  it("restores the edit action after saving without stealing focus if the user moves away", async () => {
    vi.mocked(apiClient.get).mockResolvedValue(asApiResponse({ items: [comment], currentPage: 1, hasNextPage: false, totalItems: 1 }));
    let finish: ((value: unknown) => void) | undefined;
    vi.mocked(apiClient.patch).mockImplementation(() => new Promise((resolve) => { finish = (value) => resolve(asApiResponse(value)); }));
    render(<CommentSection postId="post-1" commentCount={1} user={user} onCountChange={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: "Comments (1)" }));
    await screen.findByText(comment.content);
    for (const moveAway of [false, true]) {
      const edit = screen.getByRole("button", { name: "Edit" });
      edit.focus();
      fireEvent.click(edit);
      const editor = screen.getByRole("textbox", { name: "Edit comment" });
      fireEvent.change(editor, { target: { value: moveAway ? "Second edit" : "First edit" } });
      const save = screen.getByRole("button", { name: "Save" });
      save.focus();
      fireEvent.click(save);
      expect(editor).toHaveFocus();
      const toggle = screen.getByRole("button", { name: "Hide comments (1)" });
      if (moveAway) toggle.focus();
      finish?.({ comment: { ...comment, content: moveAway ? "Second edit" : "First edit" } });
      await screen.findByText(moveAway ? "Second edit" : "First edit");
      expect(moveAway ? toggle : screen.getByRole("button", { name: "Edit" })).toHaveFocus();
    }
    expect(apiClient.patch).toHaveBeenCalledTimes(2);
  });

  it("retains the focused draft on save failure and prevents switching editors mid-save", async () => {
    const other = { ...comment, _id: "comment-2", content: "Another comment." };
    vi.mocked(apiClient.get).mockResolvedValue(asApiResponse({ items: [comment, other], currentPage: 1, hasNextPage: false, totalItems: 2 }));
    let fail: ((error: Error) => void) | undefined;
    vi.mocked(apiClient.patch).mockImplementation(() => new Promise((_resolve, reject) => { fail = reject; }));
    render(<CommentSection postId="post-1" commentCount={2} user={user} onCountChange={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: "Comments (2)" }));
    await screen.findByText(other.content);
    fireEvent.click(screen.getAllByRole("button", { name: "Edit" })[0]);
    const editor = screen.getByRole("textbox", { name: "Edit comment" });
    fireEvent.change(editor, { target: { value: "Unsaved draft" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(editor).toHaveAttribute("readonly");
    expect(screen.getByRole("button", { name: "Edit" })).toBeDisabled();
    fail?.(new Error("Unable to save"));
    expect(await screen.findByRole("alert")).toHaveTextContent("Unable to save");
    expect(editor).toHaveFocus();
    expect(editor).toHaveValue("Unsaved draft");
    expect(editor).not.toHaveAttribute("readonly");
    expect(screen.getByRole("button", { name: "Edit" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "Save" })).toBeEnabled();
  });

  it("keeps composer focus and draft available during posting and on failure", async () => {
    vi.mocked(apiClient.get).mockResolvedValue(asApiResponse({ items: [], currentPage: 1, hasNextPage: false, totalItems: 0 }));
    let fail: ((error: Error) => void) | undefined;
    vi.mocked(apiClient.post).mockImplementation(() => new Promise((_resolve, reject) => { fail = reject; }));
    render(<CommentSection postId="post-1" commentCount={0} user={user} onCountChange={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: "Comments (0)" }));
    await screen.findByText("No comments yet. Start the conversation.");
    const input = screen.getByRole("textbox", { name: "Write a comment" });
    fireEvent.change(input, { target: { value: "Keep this draft" } });
    const submit = screen.getByRole("button", { name: "Comment" });
    submit.focus();
    fireEvent.click(submit);
    expect(input).toHaveFocus();
    expect(input).toHaveAttribute("readonly");
    expect(input).not.toBeDisabled();
    fail?.(new Error("Posting failed"));
    expect(await screen.findByRole("alert")).toHaveTextContent("Posting failed");
    expect(input).toHaveValue("Keep this draft");
    expect(input).toHaveFocus();
    expect(input).not.toHaveAttribute("readonly");
    expect(submit).toBeEnabled();
  });

  it("keeps deletion focus within the comments and returns to the action if deletion fails", async () => {
    const other = { ...comment, _id: "comment-2", content: "Another comment." };
    vi.mocked(apiClient.get).mockResolvedValue(asApiResponse({ items: [comment, other], currentPage: 1, hasNextPage: false, totalItems: 2 }));
    let finish: ((value: unknown) => void) | undefined;
    let fail: ((error: Error) => void) | undefined;
    vi.mocked(apiClient.del).mockImplementation(() => new Promise((resolve, reject) => {
      finish = (value) => resolve(asApiResponse(value));
      fail = reject;
    }));
    render(<CommentSection postId="post-1" commentCount={2} user={user} onCountChange={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: "Comments (2)" }));
    await screen.findByText(other.content);
    const original = screen.getAllByRole("button", { name: "Delete" })[0];
    original.focus();
    fireEvent.click(original);
    expect(screen.getByRole("list")).toHaveFocus();
    fail?.(new Error("Deletion failed"));
    expect(await screen.findByRole("alert")).toHaveTextContent("Deletion failed");
    expect(original).toHaveFocus();
    expect(screen.getByText(comment.content)).toBeInTheDocument();
    fireEvent.click(original);
    expect(screen.getByRole("list")).toHaveFocus();
    finish?.({ success: true, postId: "post-1", commentCount: 1 });
    await waitFor(() => expect(screen.queryByText(comment.content)).not.toBeInTheDocument());
    expect(screen.getByRole("list")).toHaveFocus();
    const remaining = screen.getByRole("button", { name: "Delete" });
    remaining.focus();
    fireEvent.click(remaining);
    const toggle = screen.getByRole("button", { name: "Hide comments (2)" });
    toggle.focus();
    finish?.({ success: true, postId: "post-1", commentCount: 0 });
    await screen.findByText("No comments yet. Start the conversation.");
    expect(toggle).toHaveFocus();
  });

  it("returns focus to the toggle after deleting the last comment", async () => {
    vi.mocked(apiClient.get).mockResolvedValue(asApiResponse({ items: [comment], currentPage: 1, hasNextPage: false, totalItems: 1 }));
    vi.mocked(apiClient.del).mockResolvedValue(asApiResponse({ success: true, postId: "post-1", commentCount: 0 }));
    render(<CommentSection postId="post-1" commentCount={1} user={user} onCountChange={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: "Comments (1)" }));
    await screen.findByText(comment.content);
    const remove = screen.getByRole("button", { name: "Delete" });
    remove.focus();
    fireEvent.click(remove);
    await screen.findByText("No comments yet. Start the conversation.");
    expect(screen.getByRole("button", { name: "Hide comments (1)" })).toHaveFocus();
  });

  it("rejects malformed comment lists and recovers on retry", async () => {
    vi.mocked(apiClient.get)
      .mockResolvedValueOnce(asApiResponse({ items: [{ ...comment, author: null }], currentPage: 1, hasNextPage: false, totalItems: 1 }))
      .mockResolvedValueOnce(asApiResponse({ items: [comment], currentPage: 1, hasNextPage: false, totalItems: 1 }));
    const onCountChange = vi.fn();
    render(<CommentSection postId="post-1" commentCount={1} user={null} onCountChange={onCountChange} />);
    fireEvent.click(screen.getByRole("button", { name: "Comments (1)" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Comments could not load");
    expect(onCountChange).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByText(comment.content)).toBeInTheDocument();
    expect(onCountChange).toHaveBeenCalledWith("post-1", 1);
  });

  it("retains the draft and prevents repeated posting until an incomplete receipt is checked", async () => {
    vi.mocked(apiClient.get)
      .mockResolvedValueOnce(asApiResponse({ items: [], currentPage: 1, hasNextPage: false, totalItems: 0 }))
      .mockRejectedValueOnce(new Error("Refresh failed"))
      .mockResolvedValueOnce(asApiResponse({ items: [{ ...comment, content: "First draft" }], currentPage: 1, hasNextPage: false, totalItems: 1 }));
    vi.mocked(apiClient.post).mockResolvedValue(asApiResponse({ success: true }));
    const onCountChange = vi.fn();
    render(<CommentSection postId="post-1" commentCount={0} user={user} onCountChange={onCountChange} />);
    fireEvent.click(screen.getByRole("button", { name: "Comments (0)" }));
    await screen.findByText("No comments yet. Start the conversation.");
    const input = screen.getByRole("textbox", { name: "Write a comment" });
    fireEvent.change(input, { target: { value: "First draft" } });
    fireEvent.click(screen.getByRole("button", { name: "Comment" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("could not be confirmed");
    expect(input).toHaveValue("First draft");
    expect(screen.getByRole("button", { name: "Comment" })).toBeDisabled();
    expect(onCountChange).toHaveBeenLastCalledWith("post-1", 0);
    fireEvent.click(screen.getByRole("button", { name: "Refresh comments" }));
    expect(await screen.findByText("Refresh failed")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Comment" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Refresh comments" }));
    expect(await screen.findByText("First draft", { selector: ".comment-text" })).toBeInTheDocument();
    expect(input).toHaveValue("First draft");
    expect(onCountChange).toHaveBeenLastCalledWith("post-1", 1);
    expect(screen.getByRole("button", { name: "Comment" })).toBeEnabled();
    expect(apiClient.post).toHaveBeenCalledTimes(1);
  });

  it("does not replace a comment with an incomplete or mismatched edit receipt", async () => {
    vi.mocked(apiClient.get).mockResolvedValue(asApiResponse({ items: [comment], currentPage: 1, hasNextPage: false, totalItems: 1 }));
    vi.mocked(apiClient.patch)
      .mockResolvedValueOnce(asApiResponse({ comment: { ...comment, _id: "different-comment", content: "Edited draft" } }))
      .mockResolvedValueOnce(asApiResponse({ comment: { ...comment, content: "Edited draft" } }));
    render(<CommentSection postId="post-1" commentCount={1} user={user} onCountChange={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: "Comments (1)" }));
    await screen.findByText(comment.content);
    fireEvent.click(screen.getByRole("button", { name: "Edit" }));
    const editor = screen.getByRole("textbox", { name: "Edit comment" });
    fireEvent.change(editor, { target: { value: "Edited draft" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("could not be confirmed");
    expect(editor).toHaveFocus();
    expect(editor).toHaveValue("Edited draft");
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText("Edited draft", { selector: ".comment-text" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Edit" })).toHaveFocus();
  });

  it.each([
    ["failure", { success: false, postId: "post-1", commentCount: 0 }],
    ["missing success", { postId: "post-1", commentCount: 0 }],
    ["wrong post", { success: true, postId: "other-post", commentCount: 0 }],
    ["missing count", { success: true, postId: "post-1" }],
    ["object count", { success: true, postId: "post-1", commentCount: {} }],
    ["negative count", { success: true, postId: "post-1", commentCount: -1 }],
    ["fractional count", { success: true, postId: "post-1", commentCount: 0.5 }],
  ])("reconciles an unconfirmed deletion (%s) before allowing another mutation", async (_, receipt) => {
    vi.mocked(apiClient.get)
      .mockResolvedValueOnce(asApiResponse({ items: [comment], currentPage: 1, hasNextPage: false, totalItems: 1 }))
      .mockRejectedValueOnce(new Error("Refresh failed"))
      .mockResolvedValueOnce(asApiResponse({ items: [comment], currentPage: 1, hasNextPage: false, totalItems: 1 }));
    vi.mocked(apiClient.del)
      .mockResolvedValueOnce(asApiResponse(receipt))
      .mockResolvedValueOnce(asApiResponse({ success: true, postId: "post-1", commentCount: 0 }));
    const onCountChange = vi.fn();
    render(<CommentSection postId="post-1" commentCount={1} user={user} onCountChange={onCountChange} />);
    const toggle = screen.getByRole("button", { name: "Comments (1)" });
    fireEvent.click(toggle);
    await screen.findByText(comment.content);
    const input = screen.getByRole("textbox", { name: "Write a comment" });
    fireEvent.change(input, { target: { value: "Unrelated draft" } });
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("deletion could not be confirmed");
    expect(screen.getByText(comment.content)).toBeInTheDocument();
    expect(toggle).toHaveFocus();
    expect(onCountChange).toHaveBeenLastCalledWith("post-1", 1);
    expect(screen.getByRole("button", { name: "Delete" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Edit" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Comment" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    expect(apiClient.del).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "Refresh comments" }));
    expect(await screen.findByText("Refresh failed")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Delete" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Refresh comments" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Delete" })).toBeEnabled());
    expect(input).toHaveValue("Unrelated draft");
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    await screen.findByText("No comments yet. Start the conversation.");
    expect(onCountChange).toHaveBeenLastCalledWith("post-1", 0);
    expect(input).toHaveValue("Unrelated draft");
  });

  it("reconciles a deletion that succeeded without a complete receipt without issuing another delete", async () => {
    vi.mocked(apiClient.get)
      .mockResolvedValueOnce(asApiResponse({ items: [comment], currentPage: 1, hasNextPage: false, totalItems: 1 }))
      .mockResolvedValueOnce(asApiResponse({ items: [], currentPage: 1, hasNextPage: false, totalItems: 0 }));
    vi.mocked(apiClient.del).mockResolvedValue(asApiResponse({ success: true, postId: "post-1" }));
    const onCountChange = vi.fn();
    render(<CommentSection postId="post-1" commentCount={1} user={user} onCountChange={onCountChange} />);
    fireEvent.click(screen.getByRole("button", { name: "Comments (1)" }));
    await screen.findByText(comment.content);
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    fireEvent.click(await screen.findByRole("button", { name: "Refresh comments" }));
    await screen.findByText("No comments yet. Start the conversation.");
    expect(screen.queryByText(comment.content)).not.toBeInTheDocument();
    expect(onCountChange).toHaveBeenLastCalledWith("post-1", 0);
    expect(apiClient.del).toHaveBeenCalledTimes(1);
  });

  it("does not race deletion with a pending older-comments request", async () => {
    const other = { ...comment, _id: "comment-2", content: "Older comment" };
    let finishLoad: ((value: unknown) => void) | undefined;
    let finishDelete: ((value: unknown) => void) | undefined;
    vi.mocked(apiClient.get)
      .mockResolvedValueOnce(asApiResponse({ items: [comment], currentPage: 1, hasNextPage: true, totalItems: 3 }))
      .mockImplementationOnce(() => new Promise((resolve) => { finishLoad = (value) => resolve(asApiResponse(value)); }));
    vi.mocked(apiClient.del).mockImplementation(() => new Promise((resolve) => { finishDelete = (value) => resolve(asApiResponse(value)); }));
    render(<CommentSection postId="post-1" commentCount={3} user={user} onCountChange={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: "Comments (3)" }));
    await screen.findByText(comment.content);
    fireEvent.click(screen.getByRole("button", { name: "Load older comments" }));
    expect(screen.getByRole("button", { name: "Delete" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    expect(apiClient.del).not.toHaveBeenCalled();
    finishLoad?.({ items: [other], currentPage: 2, hasNextPage: true, totalItems: 3 });
    await screen.findByText(other.content);
    fireEvent.click(screen.getAllByRole("button", { name: "Delete" })[0]);
    expect(screen.getByRole("button", { name: "Load older comments" })).toBeDisabled();
    finishDelete?.({ success: true, postId: "post-1", commentCount: 2 });
    await waitFor(() => expect(screen.queryByText(comment.content)).not.toBeInTheDocument());
    expect(screen.getByText(other.content)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Load older comments" })).toBeEnabled();
  });

  it("keeps a new comment draft while an older page loads, then posts once with the correct count", async () => {
    const older = { ...comment, _id: "comment-2", content: "Older comment" };
    const created = { ...comment, _id: "comment-3", content: "New draft" };
    let finishLoad: ((value: unknown) => void) | undefined;
    vi.mocked(apiClient.get)
      .mockResolvedValueOnce(asApiResponse({ items: [comment], currentPage: 1, hasNextPage: true, totalItems: 2 }))
      .mockImplementationOnce(() => new Promise((resolve) => { finishLoad = (value) => resolve(asApiResponse(value)); }));
    vi.mocked(apiClient.post).mockResolvedValue(asApiResponse({ success: true, comment: created, commentCount: 3 }));
    const onCountChange = vi.fn();
    render(<CommentSection postId="post-1" commentCount={2} user={user} onCountChange={onCountChange} />);
    fireEvent.click(screen.getByRole("button", { name: "Comments (2)" }));
    await screen.findByText(comment.content);
    fireEvent.click(screen.getByRole("button", { name: "Load older comments" }));
    const input = screen.getByRole("textbox", { name: "Write a comment" });
    fireEvent.change(input, { target: { value: created.content } });
    input.focus();
    const submit = screen.getByRole("button", { name: "Comment" });
    expect(submit).toBeDisabled();
    fireEvent.submit(input.closest("form")!);
    expect(apiClient.post).not.toHaveBeenCalled();
    finishLoad?.({ items: [older], currentPage: 2, hasNextPage: false, totalItems: 2 });
    await screen.findByText(older.content);
    expect(input).toHaveValue(created.content);
    expect(input).toHaveFocus();
    expect(submit).toBeEnabled();
    fireEvent.click(submit);
    await screen.findByText(created.content);
    expect(apiClient.post).toHaveBeenCalledTimes(1);
    expect(onCountChange).toHaveBeenLastCalledWith("post-1", 3);
    expect(screen.getByText(older.content)).toBeInTheDocument();
    expect(screen.getByText(comment.content)).toBeInTheDocument();
  });

  it("keeps an edit draft available but waits for older comments before saving", async () => {
    const older = { ...comment, _id: "comment-2", content: "Older comment" };
    let finishLoad: ((value: unknown) => void) | undefined;
    vi.mocked(apiClient.get)
      .mockResolvedValueOnce(asApiResponse({ items: [comment], currentPage: 1, hasNextPage: true, totalItems: 2 }))
      .mockImplementationOnce(() => new Promise((resolve) => { finishLoad = (value) => resolve(asApiResponse(value)); }));
    vi.mocked(apiClient.patch).mockResolvedValue(asApiResponse({ success: true, comment: { ...comment, content: "Edited draft" } }));
    render(<CommentSection postId="post-1" commentCount={2} user={user} onCountChange={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: "Comments (2)" }));
    await screen.findByText(comment.content);
    fireEvent.click(screen.getByRole("button", { name: "Edit" }));
    const editor = screen.getByRole("textbox", { name: "Edit comment" });
    fireEvent.click(screen.getByRole("button", { name: "Load older comments" }));
    fireEvent.change(editor, { target: { value: "Edited draft" } });
    editor.focus();
    const save = screen.getByRole("button", { name: "Save" });
    expect(save).toBeDisabled();
    fireEvent.click(save);
    expect(apiClient.patch).not.toHaveBeenCalled();
    finishLoad?.({ items: [older], currentPage: 2, hasNextPage: false, totalItems: 2 });
    await screen.findByText(older.content);
    expect(editor).toHaveValue("Edited draft");
    expect(editor).toHaveFocus();
    expect(save).toBeEnabled();
    fireEvent.click(save);
    await screen.findByText("Edited draft");
    expect(apiClient.patch).toHaveBeenCalledTimes(1);
    expect(screen.getByText(older.content)).toBeInTheDocument();
  });

  it("does not start an initial read retry or reopen read during a pending post", async () => {
    let finishPost: ((value: unknown) => void) | undefined;
    vi.mocked(apiClient.get).mockRejectedValueOnce(new Error("Unavailable"));
    vi.mocked(apiClient.post).mockImplementationOnce(() => new Promise((resolve) => { finishPost = (value) => resolve(asApiResponse(value)); }));
    render(<CommentSection postId="post-1" commentCount={1} user={user} onCountChange={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: "Comments (1)" }));
    await screen.findByRole("alert");
    fireEvent.change(screen.getByRole("textbox", { name: "Write a comment" }), { target: { value: "New draft" } });
    fireEvent.click(screen.getByRole("button", { name: "Comment" }));
    const toggle = screen.getByRole("button", { name: "Hide comments (1)" });
    fireEvent.click(toggle);
    fireEvent.click(toggle);
    expect(apiClient.get).toHaveBeenCalledTimes(1);
    finishPost?.({ success: true, comment: { ...comment, content: "New draft" }, commentCount: 2 });
    await screen.findByText("New draft");
    expect(apiClient.post).toHaveBeenCalledTimes(1);
  });

  it("keeps recovery available after posting when the initial conversation failed to load", async () => {
    const older = { ...comment, _id: "comment-older", content: "Previously posted comment." };
    const created = { ...comment, content: "Newly posted comment." };
    vi.mocked(apiClient.get)
      .mockRejectedValueOnce(new Error("Initial read failed"))
      .mockRejectedValueOnce(new Error("Retry failed"))
      .mockResolvedValueOnce(asApiResponse({ items: [created, older], currentPage: 1, hasNextPage: false, totalItems: 2 }));
    vi.mocked(apiClient.post).mockResolvedValueOnce(asApiResponse({ success: true, comment: created, commentCount: 2 }));
    const onCountChange = vi.fn();
    render(<CommentSection postId="post-1" commentCount={1} user={user} onCountChange={onCountChange} />);
    fireEvent.click(screen.getByRole("button", { name: "Comments (1)" }));
    await screen.findByText("Initial read failed");
    const composer = screen.getByRole("textbox", { name: "Write a comment" });
    fireEvent.change(composer, { target: { value: created.content } });
    fireEvent.click(screen.getByRole("button", { name: "Comment" }));
    await screen.findByText(created.content);
    expect(composer).toHaveValue("");
    expect(composer).toHaveFocus();
    expect(onCountChange).toHaveBeenLastCalledWith("post-1", 2);
    expect(screen.getByRole("button", { name: "Retry" })).toBeEnabled();
    fireEvent.change(composer, { target: { value: "Unrelated draft" } });
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    await screen.findByText("Retry failed");
    expect(screen.getByText(created.content)).toBeInTheDocument();
    expect(composer).toHaveValue("Unrelated draft");
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    await screen.findByText(older.content);
    expect(screen.getAllByText(created.content)).toHaveLength(1);
    expect(composer).toHaveValue("Unrelated draft");
    expect(screen.queryByRole("button", { name: "Retry" })).not.toBeInTheDocument();
    expect(apiClient.post).toHaveBeenCalledTimes(1);
    expect(onCountChange).toHaveBeenLastCalledWith("post-1", 2);
  });

  it("recovers a partial conversation when reopening after a successful new comment", async () => {
    const older = { ...comment, _id: "comment-older", content: "Older conversation." };
    const created = { ...comment, content: "New comment after failed read." };
    vi.mocked(apiClient.get)
      .mockRejectedValueOnce(new Error("Initial read failed"))
      .mockResolvedValueOnce(asApiResponse({ items: [created, older], currentPage: 1, hasNextPage: false, totalItems: 2 }));
    vi.mocked(apiClient.post).mockResolvedValueOnce(asApiResponse({ success: true, comment: created, commentCount: 2 }));
    render(<CommentSection postId="post-1" commentCount={1} user={user} onCountChange={() => {}} />);
    const toggle = screen.getByRole("button", { name: "Comments (1)" });
    fireEvent.click(toggle);
    await screen.findByText("Initial read failed");
    fireEvent.change(screen.getByRole("textbox", { name: "Write a comment" }), { target: { value: created.content } });
    fireEvent.click(screen.getByRole("button", { name: "Comment" }));
    await screen.findByText(created.content);
    fireEvent.click(toggle);
    fireEvent.click(toggle);
    await screen.findByText(older.content);
    expect(screen.getAllByText(created.content)).toHaveLength(1);
    expect(apiClient.get).toHaveBeenCalledTimes(2);
    expect(apiClient.post).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("does not steal composer focus when an uncertain deletion completes", async () => {
    let finishDelete: ((value: unknown) => void) | undefined;
    vi.mocked(apiClient.get).mockResolvedValue(asApiResponse({ items: [comment], currentPage: 1, hasNextPage: false, totalItems: 1 }));
    vi.mocked(apiClient.del).mockImplementation(() => new Promise((resolve) => { finishDelete = (value) => resolve(asApiResponse(value)); }));
    render(<CommentSection postId="post-1" commentCount={1} user={user} onCountChange={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: "Comments (1)" }));
    await screen.findByText(comment.content);
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    const composer = screen.getByRole("textbox", { name: "Write a comment" });
    composer.focus();
    finishDelete?.({ success: true, postId: "post-1", commentCount: -1 });
    expect(await screen.findByRole("alert")).toHaveTextContent("deletion could not be confirmed");
    expect(composer).toHaveFocus();
  });

  it("does not show edit or delete controls for another user's comment", async () => {
    vi.mocked(apiClient.get).mockResolvedValue(asApiResponse({ items: [comment], currentPage: 1, hasNextPage: false, totalItems: 1 }));
    render(<CommentSection postId="post-1" commentCount={1} user={{ ...user, id: "other-user" }} onCountChange={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: "Comments (1)" }));
    expect(await screen.findByText(comment.content)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Edit" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Delete" })).not.toBeInTheDocument();
  });

  it("renders comment markup as text instead of interpreting it as HTML", async () => {
    const payload = '<img src=x onerror="alert(1)">';
    vi.mocked(apiClient.get).mockResolvedValue(asApiResponse({
      items: [{ ...comment, content: payload }],
      currentPage: 1,
      hasNextPage: false,
      totalItems: 1,
    }));
    render(<CommentSection postId="post-1" commentCount={1} user={null} onCountChange={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: "Comments (1)" }));
    expect(await screen.findByText(payload)).toBeInTheDocument();
    expect(screen.queryByRole("img")).not.toBeInTheDocument();
  });
});
