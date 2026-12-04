import { createResult, createError } from "../utils/controllerResponse.js";
import { SITE_VISIT_PAGES } from "../models/siteVisit.model.js";
import { createSiteVisit, getSiteVisitAnalytics } from "../repositories/siteVisit.repository.js";

const WINDOW_DAYS = 30;

export const createSiteVisitService = ({ recordVisit, readAnalytics, clock = () => new Date() }) => ({
  async record(page) {
    if (!SITE_VISIT_PAGES.includes(page)) {
      return createError(400, "A supported page category is required.");
    }
    await recordVisit(page);
    return createResult(202, { success: true });
  },

  async summary() {
    const now = clock();
    const since = new Date(now.getTime() - WINDOW_DAYS * 24 * 60 * 60 * 1000);
    const todayStart = new Date(now);
    todayStart.setUTCHours(0, 0, 0, 0);
    const data = await readAnalytics({ since, todayStart, limit: 20 });
    return createResult(200, {
      success: true,
      data: { windowDays: WINDOW_DAYS, ...data },
    });
  },
});

const siteVisitService = createSiteVisitService({
  recordVisit: createSiteVisit,
  readAnalytics: getSiteVisitAnalytics,
});

export const recordSiteVisit = siteVisitService.record;
export const getSiteVisitSummary = siteVisitService.summary;
