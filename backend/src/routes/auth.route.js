import { Router } from "express";
import { forgotPassword, resetPassword } from "../controllers/auth.controller.js";
import { forgotPasswordLimiter, resetPasswordLimiter } from "../middleware/rateLimiter.middleware.js";

const router = Router();

// Forgot-password request is intentionally generic to avoid account enumeration.
router.post("/forgot-password", forgotPasswordLimiter, forgotPassword);
router.post("/reset-password", resetPasswordLimiter, resetPassword);

export default router;
