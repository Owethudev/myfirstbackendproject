import { SiteVisit } from "../models/siteVisit.model.js";

const createSiteVisit = (page) => SiteVisit.create({ page });

const getSiteVisitAnalytics = async ({ since, todayStart, limit = 20 }) => {
  const recentFilter = { createdAt: { $gte: since } };
  const [totalVisits, visitsToday, dailyVisits, recentVisits] = await Promise.all([
    SiteVisit.countDocuments(recentFilter),
    SiteVisit.countDocuments({ createdAt: { $gte: todayStart } }),
    SiteVisit.aggregate([
      { $match: recentFilter },
      {
        $group: {
          _id: { $dateToString: { format: "%Y-%m-%d", date: "$createdAt" } },
          visits: { $sum: 1 },
        },
      },
      { $sort: { _id: -1 } },
    ]),
    SiteVisit.find(recentFilter).sort({ createdAt: -1 }).limit(limit).select("page createdAt -_id").lean(),
  ]);

  return { totalVisits, visitsToday, dailyVisits, recentVisits };
};

export { createSiteVisit, getSiteVisitAnalytics };
