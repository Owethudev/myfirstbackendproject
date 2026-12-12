# Tech Jobs feed

The public `/tech-jobs` page reads `GET /api/v1/tech-jobs`. It does not need an account, collect applications, or scrape LinkedIn. Initial coverage is remote early-career software engineering, data science, and cybersecurity. Location tags are provider metadata, not a guarantee of eligibility. Keep the original Jobicy credit and source link on each card; the free feed does not provide direct ATS links.

The [Jobicy public feed](https://jobicy.com/jobs-rss-feed#fair-use) explicitly permits attributed display by community websites. Add Gauteng employer boards or local sources only when the specific feed permits this use. No local employer boards are connected yet. Both discovery queries target Jobicy’s Anywhere and EMEA tags; there is no dedicated South Africa or Gauteng search. The region filter lists tags present in the full snapshot, including South Africa if a returned job carries that tag.

## Refresh and failure behavior

- The production Node service refreshes at startup when the previous snapshot is due, and checks for a refresh every five minutes while running. The normal source interval is four hours. Temporary failures retry after at least 15 minutes and respect a longer provider Retry-After.
- Each successful refresh publishes a bounded normalized snapshot atomically to MongoDB. No descriptions, logos or applicant data are stored. Jobs falling out of the discovery window are kept only when the status endpoint confirms they remain active, up to 30 days from publication. Explicitly closed, unavailable or expired jobs are omitted.
- A partial or failed upstream response never replaces the previous snapshot. After six hours it is labelled stale; after 36 hours it stops being served. No snapshot yet is a retryable unavailable state, distinct from a successful empty feed.
- Render Free sleeps on inactivity; it cannot refresh during sleep. The persisted snapshot survives sleep, and the service attempts a due refresh when it wakes. A separate always-on scheduler would be a distinct hosting change.
- There is no public refresh endpoint. `TECH_JOBS_SYNC_DISABLED=1` is an emergency opt-out on the backend; changes to this environment variable require deployment-owner approval. No credentials or additional services are needed.
