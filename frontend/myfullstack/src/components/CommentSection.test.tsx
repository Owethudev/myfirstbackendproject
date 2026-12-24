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
    vi.mocked(apiClient.del).mockResolvedValue(asApiResponse({ commentCount: 0 }));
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
