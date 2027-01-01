import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router-dom";
import { ForgotPasswordPage } from "./ForgotPasswordPage";

const createDeferred = <T,>() => {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((resolvePromise) => {
    resolve = resolvePromise;
  });
  return { promise, resolve };
};

const createResponse = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });

describe("ForgotPasswordPage request states", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("shows loading and generic success feedback for a submitted request", async () => {
    const request = createDeferred<Response>();
    const fetchMock = vi.fn(() => request.promise);
    vi.stubGlobal("fetch", fetchMock);
    render(
      <MemoryRouter>
        <ForgotPasswordPage />
      </MemoryRouter>,
    );

    fireEvent.change(screen.getByLabelText("Email"), {
      target: { value: "member@example.test" },
    });
    fireEvent.click(screen.getByRole("button", { name: /send reset link/i }));

    expect(screen.getByRole("button", { name: /sending/i })).toBeDisabled();
    await act(async () => {
      request.resolve(
        createResponse(200, {
          message:
            "If an account exists with that email, we'll try to send a password reset link. If it doesn't arrive, submit another request; only the newest link will work.",
        }),
      );
    });

    expect(await screen.findByRole("status")).toHaveTextContent(
      /only the newest link will work/i,
    );
    expect(screen.getByLabelText("Email")).toHaveValue("");
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining("/api/auth/forgot-password"),
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({ email: "member@example.test" }),
      }),
    );
  });

  it("retains the email and allows retry after a transport failure", async () => {
    const fetchMock = vi
      .fn()
      .mockRejectedValueOnce(new Error("Network unavailable"))
      .mockResolvedValueOnce(
        createResponse(200, { message: "Reset request accepted." }),
      );
    vi.stubGlobal("fetch", fetchMock);
    render(
      <MemoryRouter>
        <ForgotPasswordPage />
      </MemoryRouter>,
    );

    fireEvent.change(screen.getByLabelText("Email"), {
      target: { value: "member@example.test" },
    });
    fireEvent.click(screen.getByRole("button", { name: /send reset link/i }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Network unavailable");
    expect(screen.getByLabelText("Email")).toHaveValue("member@example.test");
    expect(screen.getByRole("button", { name: /send reset link/i })).toBeEnabled();

    fireEvent.click(screen.getByRole("button", { name: /send reset link/i }));

    await waitFor(() => {
      expect(screen.getByRole("status")).toHaveTextContent("Reset request accepted.");
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(screen.getByLabelText("Email")).toHaveValue("");
  });
  it("accepts only one request even when multiple form submissions occur before repaint", async () => {
    const request = createDeferred<Response>();
    const fetchMock = vi.fn()
      .mockReturnValueOnce(request.promise)
      .mockResolvedValueOnce(createResponse(200, { message: "Resend accepted." }));
    vi.stubGlobal("fetch", fetchMock);
    render(<MemoryRouter><ForgotPasswordPage /></MemoryRouter>);

    const email = screen.getByLabelText("Email");
    const form = email.closest("form")!;
    fireEvent.change(email, { target: { value: "member@example.test" } });
    act(() => {
      fireEvent.submit(form);
      fireEvent.submit(form);
    });
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(email).toHaveAttribute("readonly");
    await act(async () => {
      request.resolve(createResponse(200, { message: "Reset request accepted." }));
    });
    expect(await screen.findByRole("status")).toHaveTextContent("Reset request accepted.");
    expect(email).not.toHaveAttribute("readonly");
    // A repeat is allowed deliberately; only overlapping requests are blocked.
    fireEvent.change(email, { target: { value: "member@example.test" } });
    fireEvent.submit(form);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(await screen.findByRole("status")).toHaveTextContent("Resend accepted.");
  });

  it("abandons the local request when leaving and isolates a subsequently opened form", async () => {
    const first = createDeferred<Response>();
    const second = createDeferred<Response>();
    const fetchMock = vi.fn()
      .mockReturnValueOnce(first.promise)
      .mockReturnValueOnce(second.promise);
    vi.stubGlobal("fetch", fetchMock);
    const renderPage = () => render(<MemoryRouter><ForgotPasswordPage /></MemoryRouter>);
    const oldPage = renderPage();
    fireEvent.change(screen.getByLabelText("Email"), { target: { value: "old@example.test" } });
    fireEvent.click(screen.getByRole("button", { name: /send reset link/i }));
    const signal = fetchMock.mock.calls[0][1].signal as AbortSignal;
    expect(signal).toBeInstanceOf(AbortSignal);
    oldPage.unmount();
    expect(signal.aborted).toBe(true);

    renderPage();
    const email = screen.getByLabelText("Email");
    fireEvent.change(email, { target: { value: "new@example.test" } });
    fireEvent.click(screen.getByRole("button", { name: /send reset link/i }));
    await act(async () => {
      first.resolve(createResponse(200, { message: "Old request accepted." }));
    });
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
    expect(email).toHaveValue("new@example.test");
    expect(screen.getByRole("button", { name: /sending/i })).toBeDisabled();
    await act(async () => {
      second.resolve(createResponse(200, { message: "New request accepted." }));
    });
    expect(screen.getByRole("status")).toHaveTextContent("New request accepted.");
  });

});
