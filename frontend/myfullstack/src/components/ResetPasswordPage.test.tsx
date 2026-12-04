import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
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
