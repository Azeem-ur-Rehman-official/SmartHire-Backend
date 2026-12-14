import { Router } from "express";
import { UserRole } from "../generated/prisma/client.js";
import {
  createApplication,
  getMyApplications,
  retryApplicationAi,
} from "../controllers/applicationsController.js";
import { authenticate, requireRole } from "../middleware/auth.js";
import { aiRateLimiter } from "../middleware/rateLimiter.js";
import { resumeUpload } from "../middleware/upload.js";

const router = Router();

router.post(
  "/",
  authenticate,
  requireRole(UserRole.APPLICANT),
  aiRateLimiter,
  resumeUpload.single("resume"),
  createApplication
);

router.get(
  "/my",
  authenticate,
  requireRole(UserRole.APPLICANT),
  getMyApplications
);

router.post("/:id/retry-ai", authenticate, aiRateLimiter, retryApplicationAi);

export default router;
