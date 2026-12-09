import express from "express";
import { readTechJobs } from "../repositories/techJobs.repository.js";
import { showTechJobs } from "../services/techJobs.service.js";

const router = express.Router();
router.get("/", async (_req, res) => {
  const data = showTechJobs(await readTechJobs());
  res.status(data.status === "unavailable" ? 503 : 200).json(data);
});
export default router;
