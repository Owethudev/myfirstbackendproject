import assert from "node:assert/strict";
import test from "node:test";
import { createTechJobsSync, fetchTechJobs, JOB_SYNC_MS, normalizeJob, showTechJobs } from "./techJobs.service.js";

const now = Date.parse("2026-12-09T12:00:00Z");
const row = {
  id: 201, jobTitle: "Junior Frontend Developer", companyName: "Example",
  jobGeo: "EMEA,  USA", jobLevelSlugs: ["entry-level", "junior"], jobTypeSlugs: ["full-time"],
  url: "https://jobicy.com/jobs/example-role?tracking=abc", jobIndustry: ["Software Engineering"],
  pubDate: "2026-12-07T10:00:00Z", expiryDate: null,
  jobDescription: "<b>Not kept</b>", companyLogo: "https://example.test/logo",
};
const payload = (jobs, more = false) => Response.json({ success: true, jobs, nextCursor: more ? "next" : null, hasMore: more });

test("allows explicitly advertised regions and entry-level tech roles with attributed safe links", () => {
  const job = normalizeJob(row, now);
  assert.equal(job.location, "EMEA");
  assert.equal(job.level, "Junior");
  assert.equal(job.url, "https://jobicy.com/jobs/example-role");
  assert.equal(job.source, "Jobicy");
  assert.equal(job.jobDescription, undefined);
  assert.equal(job.companyLogo, undefined);
  const intern = normalizeJob({ ...row, jobTypeSlugs: ["internship"], jobLevelSlugs: [], jobGeo: "Anywhere" }, now);
  assert.equal(intern.level, "Internship");
  assert.equal(intern.location, "Anywhere");
  for (const invalid of [
    { jobGeo: "Europe, UK, USA" }, { jobGeo: "South Africa excluded" }, { jobGeo: "" },
    { jobTitle: "Senior Developer" }, { jobLevelSlugs: ["senior", "junior"] }, { jobLevelSlugs: [] },
    { expiryDate: "2026-12-09T08:00:00Z" }, { expiryDate: "invalid" },
    { pubDate: "2026-12-11T00:00:00Z" }, { url: "javascript:alert(1)" }, { url: "https://example.test/jobs/x" },
  ]) assert.equal(normalizeJob({ ...row, ...invalid }, now), null);
});

test("reads full pages, deduplicates and verifies older jobs before retaining them", async () => {
  const previous = [202, 203, 204].map((id) => normalizeJob({ ...row, id }, now));
  const calls = [];
  const fetcher = async (input, options) => {
    const url = new URL(input);
    assert.equal(options.redirect, "error");
    assert.equal(url.host, "jobicy.com");
    calls.push(url);
    if (url.pathname.endsWith("/status")) {
      assert.equal(url.searchParams.get("ids"), "202,203,204");
      return payload([{ id: 202, status: "active" }, { id: 203, status: "closed" }, { id: 204, status: "unknown" }]);
    }
    if (url.searchParams.get("type") === "internship" || url.searchParams.has("cursor")) return payload([row]);
    return payload([row], true);
  };
  const jobs = await fetchTechJobs(previous, { request: fetcher, now });
  assert.deepEqual(jobs.map((job) => job.id), [202, 201]);
  assert.equal(calls.length, 4);
});

test("fails a partial refresh instead of allowing it to erase existing listings", async () => {
  let calls = 0;
  const request = async () => {
    if (++calls === 1) return payload([row], true);
    return new Response("", { status: 503 });
  };
  await assert.rejects(fetchTechJobs([], { request, now }), /source unavailable/);
  await assert.rejects(fetchTechJobs([], { request: async () => payload([], true), now }), /Incomplete/);
});

test("sync avoids overlaps and preserves the prior snapshot on failure", async () => {
  let currentTime = now;
  let snapshot = null;
  let pulls = 0;
  let release;
  const started = new Promise((resolve) => { release = resolve; });
  const sync = createTechJobsSync({
    now: () => currentTime,
    read: async () => snapshot,
    save: async (data, expected) => { assert.equal(expected, snapshot?.syncedAt ?? null); snapshot = data; },
    pull: async () => {
      if (++pulls === 1) {
        await started;
        return [normalizeJob(row, now)];
      }
      throw new Error("offline");
    },
    logger: { warn: () => {} },
  });
  const first = sync.run();
  await sync.run();
  release();
  await first;
  await sync.run();
  assert.equal(pulls, 1);
  currentTime += JOB_SYNC_MS;
  await sync.run();
  assert.equal(pulls, 2);
  assert.equal(snapshot.jobs.length, 1);
  assert.equal(snapshot.syncedAt.toISOString(), new Date(now).toISOString());
});

test("public results distinguish no snapshot, stale, and expired listings", () => {
  const job = normalizeJob({ ...row, expiryDate: "2026-12-09T14:00:00Z" }, now);
  const snapshot = { jobs: [job], syncedAt: new Date(now) };
  assert.equal(showTechJobs(null, now).status, "unavailable");
  assert.equal(showTechJobs(snapshot, now).jobs.length, 1);
  assert.deepEqual(showTechJobs(snapshot, now + 7 * 3_600_000), {
    jobs: [], status: "stale", checkedAt: new Date(now).toISOString(),
  });
  assert.equal(showTechJobs(snapshot, now + 40 * 3_600_000).status, "unavailable");
});
