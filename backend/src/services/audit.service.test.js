import assert from "node:assert/strict";
import test from "node:test";
import { AuditLog } from "../models/auditlog.model.js";
import { getAuditLogs } from "./audit.service.js";

test("audit search preserves ordinary scalar filters and a bounded result limit", async (t) => {
    const rows = [{ path: "/api/v1/groups" }];
    t.mock.method(AuditLog, "find", (query) => {
        assert.deepEqual(query, { role: "admin", method: "GET", path: "/api/v1/groups" });
        return { sort(sort) {
            assert.deepEqual(sort, { timestamp: -1 });
            return { limit(limit) { assert.equal(limit, 1000); return rows; } };
        } };
    });
    assert.deepEqual(await getAuditLogs({ role: "admin", method: "GET", path: "/api/v1/groups", limit: "1500" }),
        { statusCode: 200, payload: { success: true, data: rows } });
});

test("audit search reports a client error for ambiguous or invalid filters", async (t) => {
    const lookup = t.mock.method(AuditLog, "find", () => assert.fail("invalid filters must not be queried"));
    for (const query of [{ role: ["user", "admin"] }, { userId: "not-an-id" }, { limit: "ten" }, { path: "not-a-route" }]) {
        await assert.rejects(getAuditLogs(query), (error) => error.statusCode === 400);
    }
    assert.equal(lookup.mock.calls.length, 0);
});
