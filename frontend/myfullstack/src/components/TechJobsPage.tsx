import { useEffect, useRef, useState } from "react";
import { ArrowUpRight, BriefcaseBusiness, MapPin } from "lucide-react";
import { buildApiUrl, COMMUNITY_REQUEST_TIMEOUT_MS, withCommunityRequestDeadline } from "../api.ts";
import { StateNotice, StateSkeleton } from "./PageStates.tsx";
import "./tech-jobs.css";

type Job = {
  id: number;
  title: string;
  company: string;
  location: string;
  level: string;
  arrangement: string;
  source: "Jobicy";
  url: string;
  category: string;
  publishedAt: string;
};
type Feed = { jobs: Job[]; status: "ready" | "stale"; checkedAt: string };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isNonemptyText(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function isTimestamp(value: unknown): value is string {
  return typeof value === "string" && Number.isFinite(Date.parse(value));
}

function isJobicyListingUrl(value: unknown): value is string {
  if (typeof value !== "string") return false;
  try {
    const url = new URL(value);
    return url.origin === "https://jobicy.com" && !url.username && !url.password
      && /^\/jobs\/[a-z0-9][a-z0-9-]*\/?$/i.test(url.pathname);
  } catch {
    return false;
  }
}

function isJob(value: unknown): value is Job {
  return isRecord(value) && typeof value.id === "number" && Number.isSafeInteger(value.id) && value.id > 0
    && isNonemptyText(value.title) && isNonemptyText(value.company) && isNonemptyText(value.category)
    && ["Anywhere", "EMEA", "South Africa"].some((location) => location === value.location)
    && ["Internship", "Entry-level", "Junior"].some((level) => level === value.level)
    && value.arrangement === "Remote" && value.source === "Jobicy"
    && isJobicyListingUrl(value.url) && isTimestamp(value.publishedAt);
}

function isFeed(value: unknown): value is Feed {
  if (!isRecord(value) || (value.status !== "ready" && value.status !== "stale")
    || !isTimestamp(value.checkedAt) || !Array.isArray(value.jobs) || !value.jobs.every(isJob)) return false;
  return new Set(value.jobs.map((job) => job.id)).size === value.jobs.length;
}

const TECH_JOBS_STARTUP_TIMEOUT_MS = 60_000;

export function TechJobsPage() {
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{ attempt: number; feed: Feed | null } | null>(null);
  const [showStartupNotice, setShowStartupNotice] = useState(false);
  const [search, setSearch] = useState("");
  const [location, setLocation] = useState("");
  const [level, setLevel] = useState("");
  const searchInput = useRef<HTMLInputElement>(null);
  const pageHeading = useRef<HTMLHeadingElement>(null);
  const feed = result?.attempt === attempt ? result.feed : undefined;
  const regions = [...new Set(feed?.jobs.map((job) => job.location))].sort();
  const query = search.trim().toLowerCase();
  const matching = feed?.jobs.filter((job) => (
    (!query || [job.title, job.company, job.category].some((value) => value.toLowerCase().includes(query)))
    && (!location || location === job.location) && (!level || level === job.level)
  )) ?? [];

  const clearFilters = () => {
    setSearch("");
    setLocation("");
    setLevel("");
    searchInput.current?.focus();
  };

  const retry = () => {
    pageHeading.current?.focus();
    setAttempt((value) => value + 1);
  };

  useEffect(() => {
    const previous = document.title;
    document.title = "Tech Jobs · SNPL PORT";
    return () => { document.title = previous; };
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    // The first request may need to wake the backend after inactivity.
    const startupTimer = attempt === 0
      ? window.setTimeout(() => setShowStartupNotice(true), COMMUNITY_REQUEST_TIMEOUT_MS)
      : undefined;
    void withCommunityRequestDeadline(async (signal) => {
      const response = await fetch(buildApiUrl("/api/v1/tech-jobs"), { signal, credentials: "omit" });
      if (!response.ok) throw new Error("Jobs unavailable");
      const value: unknown = await response.json();
      if (!isFeed(value)) throw new Error("Invalid jobs response");
      return value;
    }, attempt === 0 ? TECH_JOBS_STARTUP_TIMEOUT_MS : COMMUNITY_REQUEST_TIMEOUT_MS, controller.signal).then(
      (value) => {
        if (controller.signal.aborted) return;
        setLocation((current) => value.jobs.some((job) => job.location === current) ? current : "");
        setResult({ attempt, feed: value });
      },
      () => { if (!controller.signal.aborted) setResult({ attempt, feed: null }); },
    ).finally(() => window.clearTimeout(startupTimer));
    return () => {
      window.clearTimeout(startupTimer);
      controller.abort();
    };
  }, [attempt]);

  return (
    <main className="group-page-shell">
      <div className="group-discovery-content tech-jobs">
        <header className="group-discovery-heading">
          <p className="eyebrow"><BriefcaseBusiness size={16} aria-hidden="true" /> Opportunities</p>
          <h1 ref={pageHeading} tabIndex={-1}>Tech Jobs</h1>
          <p>Browse early-career remote jobs and internships from Jobicy’s Anywhere and EMEA searches. There’s no dedicated South Africa or Gauteng feed.</p>
        </header>
        {feed === undefined ? (
          <StateSkeleton
            label={attempt === 0 && showStartupNotice
              ? "Still loading tech jobs. The server may be starting up after being idle."
              : "Loading tech jobs…"}
            layout="list"
            count={2}
          />
        ) : null}
        {feed === null ? (
          <StateNotice title="Jobs feed unavailable" message="The listings couldn’t load right now. Try again in a moment." variant="error">
            <button className="group-filter-button" type="button" onClick={retry}>Try again</button>
          </StateNotice>
        ) : null}
        {feed ? (
          <>
            <div className="tech-jobs-filters">
              <label>Search roles
                <input ref={searchInput} type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Role, company or category" />
              </label>
              <label>Hiring region
                <select value={location} onChange={(event) => setLocation(event.target.value)}>
                  <option value="">All hiring regions</option>
                  {regions.map((region) => <option key={region}>{region}</option>)}
                </select>
              </label>
              <label>Experience
                <select value={level} onChange={(event) => setLevel(event.target.value)}>
                  <option value="">All experience levels</option>
                  <option>Internship</option>
                  <option>Entry-level</option>
                  <option>Junior</option>
                </select>
              </label>
            </div>
            {feed.status === "stale" ? <p className="tech-jobs-note" role="status">The latest refresh is delayed. Check each listing before applying.</p> : null}
            <p className="tech-jobs-meta" role="status">
              {matching.length === 1 ? "1 listing" : `${matching.length} listings`} · Feed checked{" "}
              <time dateTime={feed.checkedAt}>{new Intl.DateTimeFormat("en-ZA", { dateStyle: "medium", timeStyle: "short", timeZone: "Africa/Johannesburg" }).format(new Date(feed.checkedAt))} SAST</time>
            </p>
            {matching.length ? (
              <ul className="tech-jobs-list" aria-label="Job listings">
                {matching.map((job) => (
                  <li className="content-card tech-job" key={job.id}>
                    <div>
                      <p className="tech-job-category">{job.category}</p>
                      <h2>{job.title}</h2>
                      <p>{job.company}</p>
                      <ul className="tech-job-tags" aria-label="Role details">
                        <li><MapPin size={14} aria-hidden="true" /> {job.location}</li>
                        <li>{job.arrangement}</li>
                        <li>{job.level}</li>
                      </ul>
                    </div>
                    <div className="tech-job-actions">
                      <a href={job.url} target="_blank" rel="noopener noreferrer" aria-label={`View ${job.title} on Jobicy (opens in a new tab)`}>
                        View on Jobicy <ArrowUpRight size={16} aria-hidden="true" />
                      </a>
                      <span>Source: Jobicy</span>
                    </div>
                  </li>
                ))}
              </ul>
            ) : (
              <StateNotice
                title={feed.jobs.length ? "No matching jobs" : "No matching openings yet"}
                message={feed.jobs.length ? "Try another search or clear your filters." : "This feed updates automatically. Check back for new listings."}
                variant={feed.jobs.length ? "search" : "empty"}
              >
                {search || location || level ? (
                  <button className="group-filter-button" type="button" onClick={clearFilters}>Clear filters</button>
                ) : null}
              </StateNotice>
            )}
            <p className="tech-jobs-note">
              Check the original listing for country and time-zone requirements. SNPL PORT does not collect applications.
            </p>
          </>
        ) : null}
      </div>
    </main>
  );
}
