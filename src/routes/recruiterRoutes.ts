import { Router } from "express";
import { UserRole } from "../generated/prisma/client.js";
import {
  createInterviewQuestions,
  exportJobApplicants,
  getApplicantResumeSignedUrl,
  getJobApplicants,
  getRecruiterStats,
  updateApplicationStatus,
} from "../controllers/recruiterController.js";
import { authenticate, requireRole } from "../middleware/auth.js";
import { aiRateLimiter } from "../middleware/rateLimiter.js";

const router = Router();

router.use(authenticate, requireRole(UserRole.RECRUITER));

router.get("/jobs/:id/applicants", getJobApplicants);
router.get("/jobs/:id/export", exportJobApplicants);
router.get("/applications/:id/resume-url", getApplicantResumeSignedUrl);
router.patch("/applications/:id/status", updateApplicationStatus);
router.post(
  "/applications/:id/interview-questions",
  aiRateLimiter,
  createInterviewQuestions
);
router.get("/recruiter/stats", getRecruiterStats);

export default router;
