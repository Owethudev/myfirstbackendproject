import assert from "node:assert/strict";
import test from "node:test";
import { getLegacyEventTimeCutoff, resolveEventAt } from "./eventTime.js";

test("event timestamps preserve an explicit browser timezone and accept legacy datetime-local values", () => {
  assert.equal(resolveEventAt("2026-12-04T10:00:00.000Z", "2026-12-04T12:00")?.toISOString(), "2026-12-04T10:00:00.000Z");
  assert.equal(resolveEventAt(undefined, "2026-12-04T12:00")?.toISOString(), new Date("2026-12-04T12:00").toISOString());
  assert.equal(resolveEventAt("not-a-date", "not-a-date"), null);
  assert.equal(resolveEventAt(undefined, ""), null);
});

test("legacy local event cutoffs use South African local time", () => {
  assert.equal(getLegacyEventTimeCutoff(new Date("2026-12-04T12:00:00.000Z")), "2026-12-04T14:00");
});
