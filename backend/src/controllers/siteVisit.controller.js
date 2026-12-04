import { handleControllerError } from "../utils/controllerResponse.js";

export const createSiteVisitController = (service) => ({
  record: async (req, res) => {
    try {
      const result = await service.record(req.body?.page);
      return res.status(result.statusCode).json(result.payload);
    } catch (error) {
      return handleControllerError(res, error, "Unable to record site visit");
    }
  },
  summary: async (_req, res) => {
    try {
      const result = await service.summary();
      return res.status(result.statusCode).json(result.payload);
    } catch (error) {
      return handleControllerError(res, error, "Unable to load site visit analytics");
    }
  },
});
