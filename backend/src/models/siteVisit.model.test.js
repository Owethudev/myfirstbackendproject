import assert from "node:assert/strict";
import test from "node:test";
import { SITE_VISIT_PAGES, SITE_VISIT_RETENTION_DAYS, SiteVisit } from "./siteVisit.model.js";

test("site visit records store only an allowed page category and expire after 90 days", () => {
  const createdAt = new Date("2026-12-04T10:00:00.000Z");
  const visit = new SiteVisit({ page: "home", createdAt });

  assert.deepEqual(SITE_VISIT_PAGES, ["home", "events", "groups", "group-details", "group-invitation", "forgot-password", "reset-password"]);
  assert.equal(visit.expiresAt.getTime() - createdAt.getTime(), SITE_VISIT_RETENTION_DAYS * 24 * 60 * 60 * 1000);
  assert.equal(visit.toObject().ipAddress, undefined);
  assert.equal(visit.toObject().userId, undefined);
  assert.ok(SiteVisit.schema.indexes().some(([keys, options]) => keys.expiresAt === 1 && options.expireAfterSeconds === 0));
});
