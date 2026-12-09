import { DEFAULT_FRONTEND_ORIGIN } from "./config/constants.js";
import express from "express";
import authMiddleware from "./middleware/auth.middleware.js";
import auditMiddleware from "./middleware/audit.middleware.js";
import { generalApiLimiter } from "./middleware/rateLimiter.middleware.js";

// This file sets up the Express server, including middleware for JSON parsing and CORS headers, and connects the user, post, and event routes to their respective controllers.
const app = express();

app.disable("x-powered-by");
app.use((_req, res, next) => {
    res.set("X-Content-Type-Options", "nosniff");
    next();
});
// Render's public proxy adds X-Forwarded-For before requests reach Express.
app.set("trust proxy", 1);

// API responses can vary with the session. Keep intermediary/browser HTTP
// caches out of the API; application-level public feed caches are separate.
app.use("/api", (_req, res, next) => {
    res.set("Cache-Control", "private, no-store");
    next();
});

const getAllowedOrigins = () => new Set(
    (process.env.CORS_ORIGINS || process.env.FRONTEND_URL || DEFAULT_FRONTEND_ORIGIN)
        .split(",")
        .map((origin) => origin.trim())
        .filter(Boolean),
);

const STATE_CHANGING_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

// This middleware restricts cross-origin requests to configured frontend origins and handles preflight requests.
app.use((req, res, next) => {
    const requestOrigin = req.headers.origin;
    const trustedOrigin = Boolean(requestOrigin && getAllowedOrigins().has(requestOrigin));
    res.vary("Origin");
    if (
        requestOrigin &&
        STATE_CHANGING_METHODS.has(req.method) &&
        !trustedOrigin
    ) {
        return res.status(403).json({
            success: false,
            message: "Request origin is not allowed.",
        });
    }
    if (trustedOrigin) {
        res.header("Access-Control-Allow-Origin", requestOrigin);
        res.header("Access-Control-Allow-Headers", "Origin, X-Requested-With, Content-Type, Accept, Authorization, Idempotency-Key");
        res.header("Access-Control-Allow-Methods", "GET, POST, PUT, PATCH, DELETE, OPTIONS");
        res.header("Access-Control-Allow-Credentials", "true");
    }

    if (req.method === "OPTIONS") {
        return res.sendStatus(200);
    }

    next();
});

// These files contain the server paths.
import authRouter from "./routes/auth.route.js";
import userRouter from "./routes/user.route.js";
import postRouter from "./routes/post.route.js";
import eventPostRouter from "./routes/eventpost.route.js";
import commentRouter from "./routes/comment.route.js";
import auditRouter from "./routes/audit.route.js";
import groupRouter from "./routes/group.route.js";
import notificationRouter from "./routes/notification.route.js";
import siteVisitRouter from "./routes/siteVisit.route.js";
import bookmarkRouter from "./routes/bookmark.route.js";
import techJobsRouter from "./routes/techJobs.route.js";

// The IP budget does not depend on session identity. Enforce it before
// parsing request bodies or doing session/database work.
app.use(generalApiLimiter);
app.use(express.json({ limit: "1mb" }));
app.use(express.urlencoded({ extended: false, limit: "1mb" }));
app.use(authMiddleware);
app.use(auditMiddleware);

app.get("/health", (req, res) => {
    res.status(200).json({
        success: true,
        message: "Server is healthy",
        timestamp: new Date().toISOString(),
    });
});

// These lines connect paths to their handlers.
app.use("/api/auth", authRouter);
app.use("/api/v1/users", userRouter);
app.use("/api/v1/posts", postRouter);
app.use("/api/v1", commentRouter);
app.use("/api/v1/events", eventPostRouter);
app.use("/api/v1/audit", auditRouter);
app.use("/api/v1/groups", groupRouter);
app.use("/api/v1/notifications", notificationRouter);
app.use("/api/v1/analytics", siteVisitRouter);
app.use("/api/v1/bookmarks", bookmarkRouter);
app.use("/api/v1/tech-jobs", techJobsRouter);

app.use((req, res) => {
    res.status(404).json({
        success: false,
        message: "Route not found.",
    });
});

const isJsonParseError = (error) => {
    if (!error || typeof error !== "object") {
        return false;
    }

    if (error instanceof SyntaxError && error.status === 400 && "body" in error) {
        return true;
    }

    return error.type === "entity.parse.failed" ||
        (typeof error.status === "number" && error.status === 400 && "body" in error);
};

app.use((error, req, res, next) => {
    if (isJsonParseError(error)) {
        return res.status(400).json({
            success: false,
            message: "Invalid JSON payload.",
        });
    }

    if (error?.type === "entity.too.large" || error?.type === "parameters.too.many") {
        return res.status(413).json({ success: false, message: "Request payload is too large." });
    }

    if (error?.type === "encoding.unsupported" || error?.type === "charset.unsupported") {
        return res.status(415).json({ success: false, message: "Request encoding is not supported." });
    }

    if (error && typeof error === "object" && "statusCode" in error && "payload" in error) {
        return res.status(error.statusCode).json(error.payload);
    }

    // Parser/driver errors and request paths may contain credentials or user data.
    console.error("Unhandled request error", { method: req.method });

    return res.status(500).json({
        success: false,
        message: "Internal server error",
    });
});

export default app;
