import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { MotionConfig } from "framer-motion";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AppRoutes } from "./App.tsx";

vi.mock("./components/OrbitalScene.tsx", () => ({ OrbitalScene: () => null }));

const deferredResponse = () => {
  let resolve!: (response: Response) => void;
  const promise = new Promise<Response>((done) => { resolve = done; });
  return { promise, resolve };
};

describe("authentication form submission", () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it.each(["login", "signup"] as const)("locks overlapping %s submissions and permits a corrected retry", async (mode) => {
    const request = deferredResponse();
    const success = mode === "login"
      ? { user: { id: "auth-fixture", username: "Tester", email: "corrected@example.test" } }
      : { message: "Account created. Please verify your email." };
    const authRequest = vi.fn()
      .mockReturnValueOnce(request.promise)
      .mockResolvedValueOnce(Response.json(success));
    vi.stubGlobal("fetch", vi.fn((input: RequestInfo | URL, options?: RequestInit) => {
      if (/\/users\/(login|register)$/.test(String(input))) return authRequest(input, options);
      return Promise.resolve(Response.json({ currentPage: 1, hasNextPage: false, items: [] }));
    }));

    const { container } = render(<MotionConfig skipAnimations><MemoryRouter><AppRoutes /></MemoryRouter></MotionConfig>);
    const modeSwitch = within(container.querySelector(".auth-mode-switch")! as HTMLElement);
    if (mode === "signup") {
      fireEvent.click(modeSwitch.getByRole("button", { name: "Sign up" }));
      fireEvent.change(await screen.findByLabelText("Username"), { target: { value: "Tester" } });
    }
    const email = screen.getByLabelText("Email address");
    const password = screen.getByPlaceholderText("Enter your password");
    fireEvent.change(email, { target: { value: "tester@example.test" } });
    fireEvent.change(password, { target: { value: "fixture-password" } });
    const form = email.closest("form")!;

    act(() => {
      fireEvent.submit(form);
      fireEvent.submit(form);
    });
    expect(authRequest).toHaveBeenCalledOnce();
    expect(email).toHaveAttribute("readonly");
    expect(password).toHaveAttribute("readonly");
    if (mode === "signup") expect(screen.getByLabelText("Username")).toHaveAttribute("readonly");
    expect(modeSwitch.getByRole("button", { name: "Login" })).toBeDisabled();
    expect(modeSwitch.getByRole("button", { name: "Sign up" })).toBeDisabled();
    expect(within(form).getByRole("button", { name: /working/i })).toHaveAttribute("aria-busy", "true");
    fireEvent.click(modeSwitch.getByRole("button", { name: mode === "login" ? "Sign up" : "Login" }));
    // Leaving the form is still available; only competing submissions/edits lock.
    expect(screen.getByRole("button", { name: /browse as a guest/i })).toBeEnabled();
    if (mode === "login") expect(screen.getByRole("link", { name: /forgot password/i })).toHaveAttribute("href", "/forgot-password");
    fireEvent.change(email, { target: { value: "ignored@example.test" } });
    expect(email).toHaveValue("tester@example.test");

    await act(async () => {
      request.resolve(Response.json({ message: "Please check your details." }, { status: 400 }));
    });
    expect(await screen.findByText("Please check your details.")).toBeVisible();
    expect(email).toHaveValue("tester@example.test");
    expect(password).toHaveValue("fixture-password");
    expect(email).not.toHaveAttribute("readonly");
    expect(password).not.toHaveAttribute("readonly");
    expect(modeSwitch.getByRole("button", { name: "Login" })).toBeEnabled();
    expect(modeSwitch.getByRole("button", { name: "Sign up" })).toBeEnabled();
    fireEvent.change(email, { target: { value: "corrected@example.test" } });
    fireEvent.submit(form);

    expect(authRequest).toHaveBeenCalledTimes(2);
    expect(authRequest.mock.calls[1][0]).toContain(mode === "login" ? "/users/login" : "/users/register");
    expect(JSON.parse(authRequest.mock.calls[1][1].body)).toEqual(
      mode === "login"
        ? { email: "corrected@example.test", password: "fixture-password" }
        : { username: "Tester", email: "corrected@example.test", password: "fixture-password" },
    );
    if (mode === "login") {
      expect(await screen.findByRole("heading", { name: "Make your next move in tech" })).toBeVisible();
    } else {
      expect(await screen.findByText("Account created. Please verify your email.")).toBeVisible();
      await waitFor(() => expect(screen.getByLabelText("Email address")).toHaveValue(""));
      expect(modeSwitch.getByRole("button", { name: "Login" })).toHaveAttribute("aria-pressed", "true");
    }
  });
});
