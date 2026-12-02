import assert from "node:assert/strict";
import test from "node:test";
import {
  AUDIT_LOG_RETENTION_DAYS,
  AuditLog,
  buildAuditLogExpiry,
} from "./auditlog.model.js";

test("audit log expiry is based on the configured 90-day retention", () => {
  const timestamp = new Date("2026-01-01T00:00:00.000Z");
  assert.equal(AUDIT_LOG_RETENTION_DAYS, 90);
  assert.equal(
    buildAuditLogExpiry(timestamp).toISOString(),
    "2026-04-01T00:00:00.000Z",
  );
});

test("audit log schema declares query and TTL indexes", () => {
  const indexes = AuditLog.schema.indexes();
  assert.ok(indexes.some(([keys]) => keys.timestamp === -1));
  assert.ok(indexes.some(([keys]) =>
    keys.resourceType === 1 && keys.resourceId === 1 && keys.timestamp === -1,
  ));
  assert.ok(
    indexes.some(
      ([keys, options]) => keys.expiresAt === 1 && options.expireAfterSeconds === 0,
    ),
  );
});

test("audit logs can identify a domain action and resource without request-body data", () => {
  assert.ok(AuditLog.schema.path("action"));
  assert.ok(AuditLog.schema.path("resourceType"));
  assert.ok(AuditLog.schema.path("resourceId"));
  for (const field of ["body", "email", "username", "password"]) {
    assert.equal(AuditLog.schema.path(field), undefined);
  }
});

test("new audit logs do not define directly identifying request metadata fields", () => {
  for (const field of ["username", "email", "ipAddress", "query", "params", "body"]) {
    assert.equal(AuditLog.schema.path(field), undefined);
  }
});

test("new audit log documents expire 90 days after their timestamp", () => {
  const audit = new AuditLog({ method: "GET", path: "/api/v1/users/stats" });
  assert.equal(
    audit.expiresAt.getTime() - audit.timestamp.getTime(),
    AUDIT_LOG_RETENTION_DAYS * 24 * 60 * 60 * 1000,
  );
});
