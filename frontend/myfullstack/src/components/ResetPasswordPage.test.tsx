import { act, fireEvent, render, screen } from "@testing-library/react";
import { Link, MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ResetPasswordPage } from "./ResetPasswordPage";

const response = (status: number, body: unknown) => new Response(JSON.stringify(body), {
  status,
  headers: { "Content-Type": "application/json" },
});

describe("ResetPasswordPage attempt feedback", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("shows failed attempts and the remaining allowance after a rejected reset", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(response(400, {
      message: "Invalid or expired reset token.",
      attemptsLimit: 5,
      attemptsRemaining: 3,
      failedAttempts: 2,
    })));

    render(
      <MemoryRouter initialEntries={["/reset-password/bad-token"]}>
        <Routes>
          <Route path="/reset-password/:token" element={<ResetPasswordPage />} />
        </Routes>
      </MemoryRouter>,
    );

    fireEvent.change(screen.getByLabelText("New password"), { target: { value: "new-password" } });
    fireEvent.change(screen.getByLabelText("Confirm new password"), { target: { value: "new-password" } });
    fireEvent.click(screen.getByRole("button", { name: /reset password/i }));

    expect(await screen.findByRole("alert")).toHaveTextContent("2 failed attempts; 3 attempts left");
    expect(screen.getByRole("status")).toHaveTextContent("2 failed attempts; 3 reset attempts left");
  });

  it("explains the temporary lockout after the attempt limit is reached", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(response(429, {
      message: "Too many password reset attempts.",
      attemptsLimit: 5,
      attemptsRemaining: 0,
      failedAttempts: 5,
      retryAfter: 600,
    })));

    render(
      <MemoryRouter initialEntries={["/reset-password/bad-token"]}>
        <Routes>
          <Route path="/reset-password/:token" element={<ResetPasswordPage />} />
        </Routes>
      </MemoryRouter>,
    );

    fireEvent.change(screen.getByLabelText("New password"), { target: { value: "new-password" } });
    fireEvent.change(screen.getByLabelText("Confirm new password"), { target: { value: "new-password" } });
    fireEvent.click(screen.getByRole("button", { name: /reset password/i }));

    expect(await screen.findByRole("alert")).toHaveTextContent("5 failed attempts; 0 attempts left. Try again in 10 minutes.");
  });
});

describe("ResetPasswordPage request ownership", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  const setup = () => {
    render(
      <MemoryRouter initialEntries={["/reset-password/fixture-token"]}>
        <Link to="/other">Other page</Link>
        <Link to="/reset-password/another-token">Different reset link</Link>
        <Routes>
          <Route path="/reset-password/:token" element={<ResetPasswordPage />} />
          <Route path="/other" element={<h1>Other page loaded</h1>} />
          <Route path="/" element={<h1>Login page</h1>} />
        </Routes>
      </MemoryRouter>,
    );
    const fill = () => {
      fireEvent.change(screen.getByLabelText("New password"), { target: { value: "new-password" } });
      fireEvent.change(screen.getByLabelText("Confirm new password"), { target: { value: "new-password" } });
    };
    fill();
    return { fill, submit: () => fireEvent.submit(screen.getByLabelText("New password").closest("form")!) };
  };

  it("allows only one pending request and permits a retry after failure", async () => {
    let resolve!: (value: Response) => void;
    const fetch = vi.fn().mockImplementationOnce(() => new Promise<Response>((done) => { resolve = done; }))
      .mockResolvedValueOnce(response(400, { message: "Second attempt" }));
    vi.stubGlobal("fetch", fetch);
    const { submit } = setup();
    submit();
    submit();
    expect(fetch).toHaveBeenCalledTimes(1);
    await act(async () => resolve(response(400, { message: "First attempt failed" })));
    expect(screen.getByRole("alert")).toHaveTextContent("First attempt failed");
    submit();
    expect(await screen.findByRole("alert")).toHaveTextContent("Second attempt");
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("prevents another reset after success and redirects normally", async () => {
    vi.useFakeTimers();
    const fetch = vi.fn().mockResolvedValue(response(200, { message: "Password reset successfully." }));
    vi.stubGlobal("fetch", fetch);
    const { submit } = setup();
    await act(async () => { submit(); });
    expect(screen.getByText("Password reset successfully.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /reset password|resetting|password reset/i })).toBeDisabled();
    submit();
    expect(fetch).toHaveBeenCalledTimes(1);
    await act(async () => vi.advanceTimersByTimeAsync(1200));
    expect(screen.getByRole("heading", { name: "Login page" })).toBeInTheDocument();
  });

  it("does not redirect after a user leaves a successful reset", async () => {
    vi.useFakeTimers();
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(response(200, { message: "Password reset successfully." })));
    const { submit } = setup();
    await act(async () => { submit(); });
    expect(screen.getByText("Password reset successfully.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("link", { name: "Other page" }));
    await act(async () => vi.advanceTimersByTimeAsync(1200));
    expect(screen.getByRole("heading", { name: "Other page loaded" })).toBeInTheDocument();
  });

  it("ignores an old reset response after navigating away", async () => {
    vi.useFakeTimers();
    let resolve!: (value: Response) => void;
    const fetch = vi.fn<(input: RequestInfo | URL, init?: RequestInit) => Promise<Response>>(() => new Promise<Response>((done) => { resolve = done; }));
    vi.stubGlobal("fetch", fetch);
    const { submit } = setup();
    submit();
    const signal = fetch.mock.calls[0][1]?.signal;
    expect(signal?.aborted).toBe(false);
    fireEvent.click(screen.getByRole("link", { name: "Other page" }));
    expect(signal?.aborted).toBe(true);
    await act(async () => resolve(response(200, { message: "Old response" })));
    await act(async () => vi.advanceTimersByTimeAsync(1200));
    expect(screen.getByRole("heading", { name: "Other page loaded" })).toBeInTheDocument();
  });

  it("discards old passwords and requests when a different reset link opens", async () => {
    vi.useFakeTimers();
    let resolve!: (value: Response) => void;
    const fetch = vi.fn<(input: RequestInfo | URL, init?: RequestInit) => Promise<Response>>(() => new Promise<Response>((done) => { resolve = done; }));
    vi.stubGlobal("fetch", fetch);
    const { submit } = setup();
    submit();
    const signal = fetch.mock.calls[0][1]?.signal;
    fireEvent.click(screen.getByRole("link", { name: "Different reset link" }));
    expect(signal?.aborted).toBe(true);
    expect(screen.getByLabelText("New password")).toHaveValue("");
    expect(screen.getByLabelText("Confirm new password")).toHaveValue("");
    await act(async () => resolve(response(200, { message: "Old response" })));
    await act(async () => vi.advanceTimersByTimeAsync(1200));
    expect(screen.getByRole("heading", { name: "Reset password" })).toBeInTheDocument();
    expect(screen.queryByText("Old response")).not.toBeInTheDocument();
  });
});
