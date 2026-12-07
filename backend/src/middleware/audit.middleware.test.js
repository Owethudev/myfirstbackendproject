import assert from "node:assert/strict";
import test from "node:test";
import {
    buildAuditRecordData,
    sanitizeAuditPath,
    sanitizeObject,
    shouldSkipAuditRequest,
} from "./audit.middleware.js";

test("audit paths redact verification tokens while retaining route context", () => {
    const path = sanitizeAuditPath(
        "/api/v1/users/verify/verification-secret?source=email&page=1",
    );

    assert.equal(
        path,
        "/api/v1/users/verify/[REDACTED]?page=1",
    );
    assert.equal(path.includes("verification-secret"), false);
});

test("audit paths redact sensitive query values and preserve ordinary values", () => {
    const path = sanitizeAuditPath(
        "/api/v1/posts?page=2&access_token=query-secret&category=design",
    );

    assert.equal(
        path,
        "/api/v1/posts?page=2",
    );
    assert.equal(path.includes("query-secret"), false);
});

test("audit object sanitization redacts token fields case-insensitively", () => {
    const sanitized = sanitizeObject({
        verificationToken: "verification-secret",
        nested: [{ access_token: "access-secret", label: "public" }],
    });

    assert.deepEqual(sanitized, {
        verificationToken: "[REDACTED]",
        nested: [{ access_token: "[REDACTED]", label: "public" }],
    });
});

test("ordinary audit paths remain unchanged", () => {
    assert.equal(
        sanitizeAuditPath("/api/v1/users/list?page=1&limit=20&search=someone@example.test"),
        "/api/v1/users/list?page=1&limit=20",
    );
});

test("routine unauthenticated feed reads do not create audit records", () => {
    assert.equal(shouldSkipAuditRequest({
        method: "GET",
        path: "/health",
        user: null,
    }), true);
    assert.equal(shouldSkipAuditRequest({
        method: "GET",
        path: "/api/v1/posts/getPosts",
        user: null,
    }), true);
    assert.equal(shouldSkipAuditRequest({
        method: "GET",
        path: "/api/v1/events/getEvents",
        user: null,
    }), true);
    assert.equal(shouldSkipAuditRequest({
        method: "GET",
        path: "/api/v1/users/list",
        user: null,
    }), false);
    assert.equal(shouldSkipAuditRequest({
        method: "GET",
        path: "/api/v1/posts/getPosts",
        user: { id: "user-id", role: "user" },
    }), false);
});

test("anonymous site view events are not duplicated in operational audit logs", () => {
    assert.equal(shouldSkipAuditRequest({
        method: "POST",
        path: "/api/v1/analytics/visits",
        user: null,
    }), true);
});

test("audit records omit IP addresses, direct identity fields, and request values", () => {
    const record = buildAuditRecordData({
        method: "POST",
        originalUrl: "/api/v1/posts/create?search=private",
        user: {
            id: "507f1f77bcf86cd799439011",
            username: "member-name",
            email: "member@example.test",
            role: "user",
        },
        query: { search: "private" },
        body: { description: "private text" },
        headers: { "x-forwarded-for": "192.0.2.1" },
    });

    assert.deepEqual(record, {
        userId: "507f1f77bcf86cd799439011",
        role: "user",
        method: "POST",
        path: "/api/v1/posts/create",
    });
});

test("audit paths retain the route but do not store URL fragments", () => {
    assert.equal(sanitizeAuditPath("/api/v1/groups?page=2#local-location"), "/api/v1/groups?page=2");
});
