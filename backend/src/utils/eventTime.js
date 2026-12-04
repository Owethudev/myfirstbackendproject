const LEGACY_EVENT_TIME_ZONE = "Africa/Johannesburg";
const LEGACY_EVENT_TIME_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/;

const resolveEventAt = (eventAt, time) => {
  const candidate = typeof eventAt === "string" && eventAt.trim() ? eventAt : time;
  if (typeof candidate !== "string" || !candidate.trim()) return null;

  const date = new Date(candidate);
  return Number.isNaN(date.getTime()) ? null : date;
};

const getLegacyEventTimeCutoff = (now = new Date()) => {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: LEGACY_EVENT_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(now);
  const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return `${values.year}-${values.month}-${values.day}T${values.hour}:${values.minute}`;
};

export { LEGACY_EVENT_TIME_PATTERN, LEGACY_EVENT_TIME_ZONE, getLegacyEventTimeCutoff, resolveEventAt };
