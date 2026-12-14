import { Router } from "express";
import { UserRole } from "../generated/prisma/client.js";
import {
  createJob,
  deleteJob,
  getJobById,
  listJobs,
  updateJob,
} from "../controllers/jobsController.js";
import {
  authenticate,
  optionalAuthenticate,
  requireRole,
} from "../middleware/auth.js";

const router = Router();

router.get("/", optionalAuthenticate, listJobs);
router.get("/:id", getJobById);
router.post("/", authenticate, requireRole(UserRole.RECRUITER), createJob);
router.patch("/:id", authenticate, requireRole(UserRole.RECRUITER), updateJob);
router.delete("/:id", authenticate, requireRole(UserRole.RECRUITER), deleteJob);

export default router;
