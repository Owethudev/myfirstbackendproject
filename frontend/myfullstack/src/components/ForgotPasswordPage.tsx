import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { Mail, Send } from "lucide-react";
import { buildApiUrl } from "../api.ts";

export function ForgotPasswordPage() {
  const [email, setEmail] = useState("");
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const pendingRequest = useRef<AbortController | null>(null);

  useEffect(() => () => {
    pendingRequest.current?.abort();
    pendingRequest.current = null;
  }, []);

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    // Concurrent requests may invalidate the earlier reset link. Allow deliberate
    // retries once the current request finishes, not overlapping submissions.
    if (pendingRequest.current) return;
    const controller = new AbortController();
    pendingRequest.current = controller;
    const ownsRequest = () => pendingRequest.current === controller && !controller.signal.aborted;
    setLoading(true);
    setError("");
    setMessage("");

    try {
      const response = await fetch(buildApiUrl("/api/auth/forgot-password"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email }),
        signal: controller.signal,
      });

      const data = await response.json();
      if (!ownsRequest()) return;

      if (!response.ok) {
        throw new Error(data.message || "Unable to request password reset.");
      }

      setMessage(data.message);
      setEmail("");
    } catch (caughtError) {
      if (!ownsRequest()) return;
      setError(
        caughtError instanceof Error
          ? caughtError.message
          : "Something went wrong",
      );
    } finally {
      if (ownsRequest()) {
        pendingRequest.current = null;
        setLoading(false);
      }
    }
  };

  return (
    <div className="recovery-shell">
      <div className="recovery-card">
        <div className="mb-5 flex items-center gap-3">
          <div className="recovery-heading-icon">
            <Mail size={20} />
          </div>
          <div>
            <p className="recovery-eyebrow text-[10px] font-semibold uppercase tracking-[0.3em]">
              Account access
            </p>
            <h1 className="font-['Bebas_Neue'] text-3xl text-[#2D1E2F]">
              Forgot password
            </h1>
          </div>
        </div>

        <p className="mb-4 text-sm leading-6 text-[#2D1E2F]/75">
          Enter your account email and we&apos;ll try to send a reset link if it
          matches an existing profile.
        </p>
        <p className="mb-4 text-sm leading-6 text-[#2D1E2F]/75">
          If no email arrives, submit another request. Only the newest reset
          link will work.
        </p>

        <form onSubmit={handleSubmit} className="recovery-form space-y-3">
          <label className="block text-sm font-medium text-[#2D1E2F]/80">
            <span className="mb-2 block">Email</span>
            <input
              type="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              className="w-full rounded-2xl border border-[#2D1E2F]/10 bg-[#FFF8F0] px-4 py-3 outline-none transition focus:border-[#EF476F] focus:ring-2 focus:ring-[#EF476F]/30"
              placeholder="you@class.com"
              autoComplete="email"
              readOnly={loading}
              required
            />
          </label>

          <button
            type="submit"
            disabled={loading}
            aria-busy={loading}
            className="flex w-full items-center justify-center gap-2 rounded-2xl bg-[#EF476F] px-4 py-3 font-semibold text-[#FFF8F0] shadow-[0_12px_35px_rgba(239,71,111,0.24)] transition hover:-translate-y-0.5 disabled:cursor-not-allowed disabled:opacity-70"
          >
            {loading ? "Sending..." : "Send reset link"}
            <Send size={16} />
          </button>
        </form>

        {message ? (
          <p
            role="status"
            className="mt-4 rounded-2xl border border-[#F9B208]/30 bg-[#F9B208]/10 px-4 py-3 text-sm text-[#2D1E2F]"
          >
            {message}
          </p>
        ) : null}

        {error ? (
          <p
            role="alert"
            className="mt-4 rounded-2xl border border-[#EF476F]/20 bg-[#EF476F]/10 px-4 py-3 text-sm text-[#EF476F]"
          >
            {error}
          </p>
        ) : null}

        <div className="mt-4 text-center text-sm">
          <Link
            to="/"
            className="recovery-back"
          >
            Back to login
          </Link>
        </div>
      </div>
    </div>
  );
}
