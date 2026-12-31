import { useEffect, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { Lock, ShieldCheck } from "lucide-react";
import { buildApiUrl } from "../api.ts";

export function ResetPasswordPage() {
  const { token } = useParams();
  // A new link owns a new form and cannot inherit an old request or password.
  return <ResetPasswordForm key={token} token={token} />;
}

function ResetPasswordForm({ token }: { token: string | undefined }) {
  const navigate = useNavigate();
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [attempts, setAttempts] = useState({ failed: 0, remaining: 5, retryAfter: 0, hasResponse: false });
  const pendingRequest = useRef<AbortController | null>(null);
  const completed = useRef(false);
  const redirectTimer = useRef<number | null>(null);

  useEffect(() => () => {
    pendingRequest.current?.abort();
    pendingRequest.current = null;
    if (redirectTimer.current !== null) window.clearTimeout(redirectTimer.current);
    redirectTimer.current = null;
  }, []);

  const passwordRequirements = [
    "At least 6 characters",
    "Use a password you have not used before",
  ];

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (pendingRequest.current || completed.current) return;

    if (!token) {
      setError("Missing reset token.");
      return;
    }

    if (password.length < 6) {
      setError("Password must be at least 6 characters long.");
      return;
    }

    if (password !== confirmPassword) {
      setError("Passwords do not match.");
      return;
    }

    const controller = new AbortController();
    pendingRequest.current = controller;
    const ownsRequest = () => pendingRequest.current === controller && !controller.signal.aborted;
    setLoading(true);
    setError("");
    setMessage("");

    try {
      const response = await fetch(buildApiUrl("/api/auth/reset-password"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, password }),
        signal: controller.signal,
      });

      const data = await response.json();
      if (!ownsRequest()) return;

      if (typeof data.attemptsLimit === "number" && typeof data.attemptsRemaining === "number") {
        setAttempts({
          failed: data.failedAttempts ?? data.attemptsLimit - data.attemptsRemaining,
          remaining: data.attemptsRemaining,
          retryAfter: data.retryAfter ?? 0,
          hasResponse: true,
        });
      }

      if (!response.ok) {
        if (typeof data.attemptsRemaining === "number") {
          const remaining = data.attemptsRemaining;
          const failed = data.failedAttempts ?? data.attemptsLimit - remaining;
          const lockout = data.retryAfter
            ? ` Try again in ${Math.max(1, Math.ceil(data.retryAfter / 60))} minutes.`
            : "";
          setError(`${data.message || "Unable to reset password."} ${failed} failed ${failed === 1 ? "attempt" : "attempts"}; ${remaining} ${remaining === 1 ? "attempt" : "attempts"} left.${lockout}`);
          return;
        }
        throw new Error(data.message || "Unable to reset password.");
      }

      completed.current = true;
      setPassword("");
      setConfirmPassword("");
      setMessage(data.message || "Password reset successfully.");
      redirectTimer.current = window.setTimeout(() => {
        redirectTimer.current = null;
        navigate("/");
      }, 1200);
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
            <ShieldCheck size={20} />
          </div>
          <div>
            <p className="recovery-eyebrow text-[10px] font-semibold uppercase tracking-[0.3em]">
              Secure account
            </p>
            <h1 className="font-['Bebas_Neue'] text-3xl text-[#2D1E2F]">
              Reset password
            </h1>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="recovery-form space-y-3">
          <p className="text-sm leading-6 text-[#2D1E2F]/75" role="status">
            {attempts.hasResponse
              ? `${attempts.failed} failed ${attempts.failed === 1 ? "attempt" : "attempts"}; ${attempts.remaining} reset ${attempts.remaining === 1 ? "attempt" : "attempts"} left in this 15-minute window.`
              : "You have up to 5 reset attempts in each 15-minute window. Attempts are counted per network connection."}
          </p>
          <label className="block text-sm font-medium text-[#2D1E2F]/80">
            <span className="mb-2 block">New password</span>
            <input
              type="password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              className="w-full rounded-2xl border border-[#2D1E2F]/10 bg-[#FFF8F0] px-4 py-3 outline-none transition focus:border-[#EF476F] focus:ring-2 focus:ring-[#EF476F]/30"
              placeholder="New password"
              autoComplete="new-password"
              readOnly={loading || Boolean(message)}
              required
            />
          </label>

          <label className="block text-sm font-medium text-[#2D1E2F]/80">
            <span className="mb-2 block">Confirm new password</span>
            <input
              type="password"
              value={confirmPassword}
              onChange={(event) => setConfirmPassword(event.target.value)}
              className="w-full rounded-2xl border border-[#2D1E2F]/10 bg-[#FFF8F0] px-4 py-3 outline-none transition focus:border-[#EF476F] focus:ring-2 focus:ring-[#EF476F]/30"
              placeholder="Confirm password"
              autoComplete="new-password"
              readOnly={loading || Boolean(message)}
              required
            />
          </label>

          <div className="password-requirements rounded-2xl border px-4 py-3 text-sm">
            <div className="mb-2 flex items-center gap-2 font-semibold">
              <Lock size={15} />
              Password requirements
            </div>
            <ul className="list-disc space-y-1 pl-5">
              {passwordRequirements.map((requirement) => (
                <li key={requirement}>{requirement}</li>
              ))}
            </ul>
          </div>

          <button
            type="submit"
            disabled={loading || Boolean(message)}
            className="flex w-full items-center justify-center gap-2 rounded-2xl bg-[#EF476F] px-4 py-3 font-semibold text-[#FFF8F0] shadow-[0_12px_35px_rgba(239,71,111,0.24)] transition hover:-translate-y-0.5 disabled:cursor-not-allowed disabled:opacity-70"
          >
            {loading ? "Resetting..." : message ? "Password reset" : "Reset password"}
            <ShieldCheck size={16} />
          </button>
        </form>

        {message ? (
          <p role="status" className="mt-4 rounded-2xl border border-[#F9B208]/30 bg-[#F9B208]/10 px-4 py-3 text-sm text-[#2D1E2F]">
            {message}
          </p>
        ) : null}

        {error ? (
          <p role="alert" className="mt-4 rounded-2xl border border-[#EF476F]/20 bg-[#EF476F]/10 px-4 py-3 text-sm text-[#EF476F]">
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
