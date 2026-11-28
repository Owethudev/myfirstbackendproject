import assert from "node:assert/strict";
import mongoose from "mongoose";
import test, { mock } from "node:test";
import { AuditLog, AUDIT_LOG_RETENTION_DAYS } from "../models/auditlog.model.js";
import { migrateAuditLogRetention } from "./migrate-audit-log-retention.js";

test("audit retention migration clears legacy metadata, backfills expiry, and creates indexes", async (t) => {
  const updates = [];
  const indexes = [];
  const originalMongoUri = process.env.MONGODB_URI;
  process.env.MONGODB_URI = "mongodb://127.0.0.1:27017/test";
  mock.method(mongoose, "connect", async () => mongoose);
  mock.method(mongoose, "disconnect", async () => undefined);
  mock.method(AuditLog.collection, "updateMany", async (...args) => {
    updates.push(args);
    return { modifiedCount: updates.length };
  });
  mock.method(AuditLog.collection, "createIndex", async (...args) => {
    indexes.push(args);
    return args[1].name;
  });
  t.after(() => {
    mock.restoreAll();
    if (originalMongoUri === undefined) {
      delete process.env.MONGODB_URI;
    } else {
      process.env.MONGODB_URI = originalMongoUri;
    }
  });

  const result = await migrateAuditLogRetention();

  assert.equal(result.retentionDays, AUDIT_LOG_RETENTION_DAYS);
  assert.deepEqual(Object.keys(updates[0][1].$unset).sort(), [
    "body",
    "email",
    "ipAddress",
    "params",
    "query",
    "username",
  ]);
  assert.deepEqual(updates[1][0], { expiresAt: { $exists: false } });
  assert.equal(updates[1][1][0].$set.expiresAt.$dateAdd.amount, AUDIT_LOG_RETENTION_DAYS);
  assert.deepEqual(indexes.map(([, options]) => options.name), [
    "audit_log_timestamp_desc",
    "audit_log_expires_at_ttl",
  ]);
});
