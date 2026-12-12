import { fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SupportPage } from "./HelpCenter.tsx";
import { answerHelpQuestion } from "../services/helpAnswers.ts";

const renderSupport = () => render(<MemoryRouter initialEntries={["/support"]}><SupportPage /></MemoryRouter>);
afterEach(() => vi.unstubAllGlobals());

describe("browser-only SNPL PORT help chat", () => {
  it.each([
    ["How can I reset a forgotten password?", "/faq", "Forgot password"],
    ["Where can I find my bookmarks?", "/faq", "Saved projects"],
    ["How do I join a group?", "/groups", "owner reviews"],
    ["Is Paystack real money?", "/groups", "Paystack TEST"],
    ["Are the jobs from LinkedIn?", "/tech-jobs", "View on Jobicy"],
    ["How do I replay onboarding?", "/?tour=1", "Browse as a guest"],
  ])("answers %s from the public guides", (question, href, excerpt) => {
    expect(answerHelpQuestion(question)).toMatchObject({ href, answer: expect.stringContaining(excerpt) });
  });

  it.each(["Will it rain tomorrow?", "How do I reset my password and find events?"])("declines unsupported or mixed questions: %s", (question) => {
    expect(answerHelpQuestion(question).answer).toContain("don’t have a verified answer");
  });

  it("responds locally and preserves Support, FAQs, Blog and contact", () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    renderSupport();
    const input = screen.getByRole("textbox", { name: "Your question" });
    const ask = screen.getByRole("button", { name: "Ask" });
    expect(ask).toBeDisabled();
    fireEvent.change(input, { target: { value: "How do I join a group?" } });
    fireEvent.click(ask);
    const log = screen.getByRole("log", { name: "SNPL PORT answers" });
    expect(within(log).getByText(/owner reviews/i)).toBeInTheDocument();
    expect(within(log).getByRole("link", { name: "Discover Groups" })).toHaveAttribute("href", "/groups");
    expect(input).toHaveFocus();
    const support = screen.getByRole("list", { name: "Support options" });
    expect(within(support).getByRole("link", { name: /faqs/i })).toHaveAttribute("href", "/faq");
    expect(within(support).getByRole("link", { name: /blog/i })).toHaveAttribute("href", "/support/blog");
    expect(within(support).getByRole("link", { name: /contact/i })).toHaveAttribute("href", "mailto:jezvestptyltd@gmail.com");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("reads suggestions, keeps at most three replies and does not echo private input", () => {
    renderSupport();
    const log = screen.getByRole("log", { name: "SNPL PORT answers" });
    for (let i = 0; i < 4; i++) fireEvent.click(screen.getByRole("button", { name: "Where are my saved projects?" }));
    expect(within(log).getAllByRole("link")).toHaveLength(3);
    const input = screen.getByRole("textbox", { name: "Your question" });
    fireEvent.change(input, { target: { value: "Is my email member@example.test registered?" } });
    fireEvent.click(screen.getByRole("button", { name: "Ask" }));
    expect(within(log).getByText(/can’t check accounts/i)).toBeInTheDocument();
    expect(log).not.toHaveTextContent("member@example.test");
    expect(input).toHaveValue("");
  });
});
