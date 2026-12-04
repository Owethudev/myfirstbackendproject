import assert from "node:assert/strict";
import test from "node:test";
import { createSiteVisitService } from "./siteVisit.service.js";

test("visit recording accepts only normalized page categories and stores no client fields", async () => {
  const recorded = [];
  const service = createSiteVisitService({
    recordVisit: async (...args) => recorded.push(args),
    readAnalytics: async () => ({}),
  });

  assert.equal((await service.record("home")).statusCode, 202);
  assert.equal((await service.record("/reset-password/private-token")).statusCode, 400);
  assert.deepEqual(recorded, [["home"]]);
});

test("visit summary returns a 30-day window, UTC day boundary, and bounded recent list", async () => {
  let query;
  const now = new Date("2026-12-04T10:45:00.000Z");
  const service = createSiteVisitService({
    recordVisit: async () => {},
    readAnalytics: async (input) => { query = input; return { totalVisits: 12, visitsToday: 3, dailyVisits: [], recentVisits: [] }; },
    clock: () => now,
  });

  const result = await service.summary();
  assert.equal(result.payload.data.windowDays, 30);
  assert.equal(result.payload.data.totalVisits, 12);
  assert.equal(query.since.toISOString(), "2026-11-04T10:45:00.000Z");
  assert.equal(query.todayStart.toISOString(), "2026-12-04T00:00:00.000Z");
  assert.equal(query.limit, 20);
});
