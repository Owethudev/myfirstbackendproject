import { VITE_API_BASE_URL } from "./config.ts";

const configuredBaseUrl = (VITE_API_BASE_URL ?? "").trim();
const API_BASE_URL = import.meta.env.DEV
  ? "/api"
  : (configuredBaseUrl || "/api").replace(/\/$/, "");

const sanitizePath = (path: string): string => {
  const trimmed = (path ?? "").trim();
  return trimmed.startsWith("/") ? trimmed : `/${trimmed}`;
};

// This helper joins the server address and the route path.
export const buildApiUrl = (path: string): string => {
  const normalizedPath = sanitizePath(path);
  const normalizedBase = API_BASE_URL || "/";

  if (
    normalizedPath === normalizedBase ||
    normalizedPath.startsWith(`${normalizedBase}/`)
  ) {
    return normalizedPath;
  }

  return `${normalizedBase}${normalizedPath}`;
};

export const getApiErrorMessage = (payload: unknown, fallback = "Request failed") => {
  if (payload && typeof payload === "object") {
    const message = (payload as { message?: unknown }).message;
    if (typeof message === "string" && message.trim()) {
      return message;
    }
  }

  return fallback;
};

export const parseJsonResponse = async <T>(response: Response): Promise<T> => {
  try {
    return (await response.json()) as T;
  } catch {
    return {} as T;
  }
};

// Bound public reads, including reading the response body, so the UI can offer a retry.
export const COMMUNITY_REQUEST_TIMEOUT_MS = 15_000;

export class CommunityRequestTimeoutError extends Error {
  constructor(cause: unknown) {
    super("The server is taking too long to respond. Please try again.", { cause });
  }
}

export const withCommunityRequestDeadline = async <T>(
  request: (signal: AbortSignal) => Promise<T>,
  timeoutMs = COMMUNITY_REQUEST_TIMEOUT_MS,
  parentSignal?: AbortSignal,
): Promise<T> => {
  const controller = new AbortController();
  const cancel = () => controller.abort(parentSignal?.reason);
  let deadlineExpired = false;
  const timer = window.setTimeout(() => {
    if (!controller.signal.aborted) {
      deadlineExpired = true;
      controller.abort();
    }
  }, timeoutMs);
  parentSignal?.addEventListener("abort", cancel, { once: true });
  try {
    parentSignal?.throwIfAborted();
    const result = await request(controller.signal);
    controller.signal.throwIfAborted();
    return result;
  } catch (error) {
    if (deadlineExpired) throw new CommunityRequestTimeoutError(error);
    if (controller.signal.aborted) {
      throw new Error("The server is taking too long to respond. Please try again.", { cause: error });
    }
    throw error;
  } finally {
    window.clearTimeout(timer);
    parentSignal?.removeEventListener("abort", cancel);
  }
};
