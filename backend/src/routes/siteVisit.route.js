import { Router } from "express";
import authorize from "../middleware/authorize.middleware.js";
import { createLimiter } from "../middleware/rateLimiter.middleware.js";
import { createSiteVisitController } from "../controllers/siteVisit.controller.js";
import { getSiteVisitSummary, recordSiteVisit } from "../services/siteVisit.service.js";

const siteVisitLimiter = createLimiter({
  windowMs: 15 * 60 * 1000,
  max: 30,
  message: "Too many page view events. Please try again later.",
});

export const createSiteVisitRouter = (service = { record: recordSiteVisit, summary: getSiteVisitSummary }) => {
  const router = Router();
  const controller = createSiteVisitController(service);
  router.post("/visits", siteVisitLimiter, controller.record);
  router.get("/visits", authorize("admin"), controller.summary);
  return router;
};

export default createSiteVisitRouter();
