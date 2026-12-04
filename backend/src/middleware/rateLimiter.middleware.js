import { rateLimit } from "express-rate-limit";

export const createLimiter = ({ windowMs, max, message, includeAttemptCounts = false }) =>
  rateLimit({
    windowMs,
    max,
    standardHeaders: true,
    legacyHeaders: false,
    handler: (req, res) => {
      const resetTime = req.rateLimit?.resetTime
        ? new Date(req.rateLimit.resetTime).getTime()
        : Date.now() + windowMs;
      const retryAfter = Math.max(0, Math.ceil((resetTime - Date.now()) / 1000));

      res.status(429).json({
        success: false,
        error: "Rate limit exceeded",
        message,
        retryAfter,
        ...(includeAttemptCounts
          ? { attemptsLimit: max, attemptsRemaining: 0, failedAttempts: max }
          : {}),
      });
    },
  });

export const generalApiLimiter = createLimiter({
  windowMs: 15 * 60 * 1000,
  max: 100,
  message: "Too many requests from this IP. Please try again in 15 minutes.",
});

export const loginLimiter = createLimiter({
  windowMs: 15 * 60 * 1000,
  max: 5,
  message: "Too many login attempts. Please try again in 15 minutes.",
});

export const signupLimiter = createLimiter({
  windowMs: 60 * 60 * 1000,
  max: 10,
  message: "Too many signup attempts. Please try again in 1 hour.",
});

export const forgotPasswordLimiter = createLimiter({
  windowMs: 60 * 60 * 1000,
  max: 3,
  message: "Too many password reset requests. Please try again in 1 hour.",
});

export const resetPasswordLimiter = createLimiter({
  windowMs: 15 * 60 * 1000,
  max: 5,
  message: "Too many password reset attempts. Please try again in 15 minutes.",
  includeAttemptCounts: true,
});

export const commentWriteLimiter = createLimiter({
  windowMs: 15 * 60 * 1000,
  max: 20,
  message: "Too many comment changes. Please try again later.",
});

export const paystackTestInitializeLimiter = createLimiter({
  windowMs: 15 * 60 * 1000,
  max: 10,
  message: "Too many Paystack test checkout attempts. Please try again later.",
});

export const paystackTestVerifyLimiter = createLimiter({
  windowMs: 15 * 60 * 1000,
  max: 30,
  message: "Too many Paystack test verification attempts. Please try again later.",
});
