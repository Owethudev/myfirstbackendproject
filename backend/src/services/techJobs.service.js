// Public Jobicy API permits attributed display of listings in community sites.
// https://jobicy.com/jobs-rss-feed#fair-use
const SOURCE = "https://jobicy.com/api/jobs";
export const JOB_SYNC_MS = 4 * 60 * 60 * 1000;
const MAX_STALE_MS = 36 * 60 * 60 * 1000;
const MAX_POST_AGE_MS = 30 * 24 * 60 * 60 * 1000;
const MAX_BODY_BYTES = 4 * 1024 * 1024;
const JOBS_LIMIT = 100;
const filters = [
  { count: "50", industry: "engineering,data-science,cybersecurity", geo: "anywhere,emea", level: "entry-level,junior" },
  { count: "50", industry: "engineering,data-science,cybersecurity", geo: "anywhere,emea", type: "internship" },
];

const safeText = (value, max) => typeof value === "string" ? value.replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, max) : "";
const list = (value) => Array.isArray(value) ? value : [];
const timestamp = (value) => typeof value === "string" && value ? Date.parse(value) : NaN;

function listingUrl(value) {
  try {
    const url = new URL(value);
    if (url.origin !== "https://jobicy.com" || url.username || url.password
      || !/^\/jobs\/[a-z0-9][a-z0-9-]*\/?$/i.test(url.pathname)) return null;
    return url.origin + url.pathname;
  } catch {
    return null;
  }
}

export function normalizeJob(row, now) {
  if (!Number.isSafeInteger(row?.id) || row.id < 1) return null;
  const title = safeText(row.jobTitle, 160);
  const company = safeText(row.companyName, 120);
  const locations = safeText(row.jobGeo, 600).toLowerCase().split(/\s*,\s*/);
  const location = locations.includes("south africa") ? "South Africa"
    : locations.includes("anywhere") ? "Anywhere" : locations.includes("emea") ? "EMEA" : null;
  const url = listingUrl(row.url);
  const levels = list(row.jobLevelSlugs);
  const types = list(row.jobTypeSlugs);
  const internship = types.includes("internship");
  const level = internship ? "Internship" : levels.includes("junior") ? "Junior" : levels.includes("entry-level") ? "Entry-level" : null;
  const published = timestamp(row.pubDate);
  const expiry = timestamp(row.expiryDate);
  if (!title || !company || !location || !url || !level || !Number.isFinite(published)
    || published > now || now - published > MAX_POST_AGE_MS
    || /\b(senior|principal|staff engineer|director|manager)\b/i.test(title)
    || levels.some((item) => ["senior", "director", "midweight"].includes(item))
    || (row.expiryDate && (!Number.isFinite(expiry) || expiry <= now))) return null;
  return {
    id: row.id, title, company, location, level, arrangement: "Remote", source: "Jobicy", url,
    category: safeText(list(row.jobIndustry)[0], 60) || "Technology",
    publishedAt: new Date(published).toISOString(),
    expiresAt: Number.isFinite(expiry) ? new Date(expiry).toISOString() : null,
  };
}

async function fetchJson(url, request) {
  const response = await request(url, {
    headers: { Accept: "application/json" }, redirect: "error", signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok || !response.body || !response.headers.get("content-type")?.includes("application/json")) {
    await response.body?.cancel();
    const error = new Error("Tech jobs source unavailable");
    if (response.status === 429 || response.status === 503) {
      const value = response.headers.get("retry-after");
      error.retryAt = /^\d+$/.test(value ?? "") ? Date.now() + Number(value) * 1000 : Date.parse(value);
    }
    throw error;
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let size = 0;
  let text = "";
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_BODY_BYTES) throw new Error("Tech jobs response too large");
      text += decoder.decode(value, { stream: true });
    }
  } finally {
    await reader.cancel();
  }
  const result = JSON.parse(text + decoder.decode());
  if (result?.success !== true || !Array.isArray(result.jobs)) throw new Error("Invalid tech jobs response");
  return result;
}

function isFreshJob(job, now) {
  return now - Date.parse(job.publishedAt) <= MAX_POST_AGE_MS
    && (!job.expiresAt || Date.parse(job.expiresAt) > now);
}

export async function fetchTechJobs(previous, { request = fetch, now = Date.now() } = {}) {
  const current = new Map();
  const seenIds = new Set();
  for (const filter of filters) {
    const url = new URL(SOURCE);
    url.search = new URLSearchParams(filter).toString();
    const cursors = new Set();
    for (let page = 0; ; page++) {
      const data = await fetchJson(url, request);
      for (const row of data.jobs) {
        seenIds.add(row?.id);
        const job = normalizeJob(row, now);
        if (job) current.set(job.id, job);
      }
      if (data.hasMore === false && data.nextCursor === null) break;
      const cursor = data.nextCursor;
      if (data.hasMore !== true || typeof cursor !== "string" || !cursor || cursor.length > 1024
        || cursors.has(cursor) || page >= 3) throw new Error("Incomplete tech jobs feed");
      cursors.add(cursor);
      url.searchParams.set("cursor", cursor);
    }
  }
  // A listing can age out of the discovery window without closing.
  const missing = previous.filter((job) => !seenIds.has(job.id) && isFreshJob(job, now)).slice(0, JOBS_LIMIT);
  if (missing.length) {
    const url = new URL(SOURCE + "/status");
    url.searchParams.set("ids", missing.map((job) => job.id).join(","));
    const statuses = new Map((await fetchJson(url, request)).jobs.map(({ id, status }) => [id, status]));
    if (missing.some((job) => !["active", "closed", "unknown"].includes(statuses.get(job.id)))) {
      throw new Error("Incomplete tech jobs status response");
    }
    for (const job of missing) if (statuses.get(job.id) === "active") current.set(job.id, job);
  }
  return [...current.values()]
    .sort((a, b) => b.publishedAt.localeCompare(a.publishedAt) || b.id - a.id)
    .slice(0, JOBS_LIMIT);
}

export function showTechJobs(snapshot, now = Date.now()) {
  const checkedAt = snapshot?.syncedAt ? new Date(snapshot.syncedAt).toISOString() : null;
  const age = checkedAt ? now - Date.parse(checkedAt) : Infinity;
  return {
    jobs: age < MAX_STALE_MS ? snapshot.jobs.filter((job) => isFreshJob(job, now)) : [],
    status: age < JOB_SYNC_MS * 1.5 ? "ready" : age < MAX_STALE_MS ? "stale" : "unavailable",
    checkedAt,
  };
}

export function createTechJobsSync({ read, save, pull = fetchTechJobs, now = Date.now, logger = console }) {
  let running = false;
  let timer = null;
  let nextAttemptAt = -Infinity;
  const run = async () => {
    const startedAt = now();
    if (running || startedAt < nextAttemptAt) return;
    running = true;
    nextAttemptAt = startedAt + JOB_SYNC_MS;
    try {
      const previous = await read();
      const previousDueAt = previous?.syncedAt ? new Date(previous.syncedAt).getTime() + JOB_SYNC_MS : 0;
      if (startedAt < previousDueAt) {
        nextAttemptAt = previousDueAt;
        return;
      }
      const jobs = await pull(previous?.jobs ?? [], { now: startedAt });
      await save({ jobs, syncedAt: new Date(startedAt) }, previous?.syncedAt ?? null);
    } catch (error) {
      nextAttemptAt = Math.max(startedAt + 15 * 60 * 1000, Number.isFinite(error?.retryAt) ? error.retryAt : 0);
      logger.warn("Tech jobs sync did not replace its last successful snapshot.", { errorType: error?.name });
    } finally {
      running = false;
    }
  };
  return {
    run,
    start() {
      if (timer) return;
      void run();
      // Check the elapsed time so startup/redeploys do not poll a fresh source again.
      timer = setInterval(() => { void run(); }, 5 * 60 * 1000);
      timer.unref?.();
    },
    stop() {
      if (timer) clearInterval(timer);
      timer = null;
    },
  };
}
