import { AuditLog } from "../models/auditlog.model.js";

const isSensitiveField = (field) => {
    const normalizedField = field.toLowerCase().replace(/[-_]/g, "");
    return normalizedField.includes("token") || normalizedField.includes("password");
};

const sanitizeObject = (value) => {
    if (value === null || value === undefined) return value;
    if (Array.isArray(value)) {
        return value.map((item) => sanitizeObject(item));
    }
    if (typeof value === "object") {
        return Object.entries(value).reduce((result, [key, entryValue]) => {
            if (isSensitiveField(key)) {
                result[key] = "[REDACTED]";
            } else {
                result[key] = sanitizeObject(entryValue);
            }
            return result;
        }, {});
    }
    return value;
};

const sanitizeAuditPath = (requestUrl) => {
    const url = String(requestUrl || "");
    const hashIndex = url.indexOf("#");
    const fragment = hashIndex === -1 ? "" : url.slice(hashIndex);
    const urlWithoutFragment = hashIndex === -1 ? url : url.slice(0, hashIndex);
    const queryIndex = urlWithoutFragment.indexOf("?");
    const pathname =
        queryIndex === -1
            ? urlWithoutFragment
            : urlWithoutFragment.slice(0, queryIndex);
    const query =
        queryIndex === -1 ? "" : urlWithoutFragment.slice(queryIndex + 1);
    const safePathname = pathname.replace(
        /(\/api\/v1\/users\/verify\/)[^/?#]+/i,
        "$1[REDACTED]",
    );

    if (!query) {
        return `${safePathname}${fragment}`;
    }

    const searchParams = new URLSearchParams(query);
    const safeSearchParams = new URLSearchParams();
    for (const key of ["page", "limit"]) {
        const value = searchParams.get(key);
        if (value && /^\d{1,6}$/.test(value)) {
            safeSearchParams.set(key, value);
        }
    }

    const safeQuery = safeSearchParams.toString();
    return `${safePathname}${safeQuery ? `?${safeQuery}` : ""}${fragment}`;
};

const ROUTINE_GUEST_FEED_PATHS = new Set([
    "/health",
    "/api/v1/posts/getPosts",
    "/api/v1/events/getEvents",
]);

const shouldSkipAuditRequest = (req) =>
    (req.method === "POST" && req.path === "/api/v1/analytics/visits") ||
    req.method === "GET" &&
    !req.user &&
    ROUTINE_GUEST_FEED_PATHS.has(req.path);

const buildAuditRecordData = (req) => ({
    userId: req.user?.id || null,
    role: req.user?.role || "guest",
    method: req.method,
    path: sanitizeAuditPath(req.originalUrl || req.url),
});

const auditMiddleware = (req, res, next) => {
    if (req.path.startsWith("/api/v1/audit") || shouldSkipAuditRequest(req)) {
        return next();
    }

    const startTime = Date.now();
    const auditRecord = new AuditLog(buildAuditRecordData(req));

    res.on("finish", async () => {
        try {
            auditRecord.statusCode = res.statusCode;
            auditRecord.durationMs = Date.now() - startTime;
            await auditRecord.save();
        } catch (error) {
            console.error("Failed to save audit log:", error);
        }
    });

    next();
};

export {
    buildAuditRecordData,
    sanitizeAuditPath,
    sanitizeObject,
    shouldSkipAuditRequest,
};
export default auditMiddleware;
