import type { NextFunction, Request, Response } from "express";
import { JobStatus, Prisma, UserRole } from "../generated/prisma/client.js";
import { z } from "zod";
import { isSupabaseConfigured } from "../config/env.js";
import { prisma } from "../config/prisma.js";
import { deleteResumeFromSupabase } from "../services/storageService.js";
import { AppError } from "../utils/errors.js";

const createJobSchema = z.object({
  title: z.string().trim().min(3, "Title must be at least 3 characters").max(150),
  description: z
    .string()
    .trim()
    .min(20, "Description must be at least 20 characters")
    .max(10000),
  requiredSkills: z
    .array(z.string().trim().min(1))
    .min(1, "Provide at least one required skill")
    .max(30),
  minExperienceYears: z.coerce.number().int().min(0).max(40),
  status: z.nativeEnum(JobStatus).optional().default(JobStatus.OPEN),
});

const updateJobSchema = createJobSchema.partial();

const listJobsQuerySchema = z.object({
  search: z.string().trim().optional(),
  skills: z.string().trim().optional(),
  maxExperience: z.coerce.number().int().min(0).max(50).optional(),
  status: z.enum(["OPEN", "CLOSED", "ALL"]).optional(),
});

export async function listJobs(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const query = listJobsQuerySchema.parse(req.query);

    const where: Prisma.JobWhereInput = {};

    if (req.user?.role === UserRole.RECRUITER) {
      // Recruiters only see jobs they created on the main board
      where.recruiterId = req.user.id;
      if (query.status && query.status !== "ALL") {
        where.status = query.status;
      }
    } else if (req.user?.role === UserRole.APPLICANT) {
      // Applicants see all open jobs and never closed jobs
      where.status = JobStatus.OPEN;
    } else if (query.status && query.status !== "ALL") {
      where.status = query.status;
    }

    if (query.maxExperience !== undefined) {
      where.minExperienceYears = { lte: query.maxExperience };
    }

    if (query.search) {
      where.OR = [
        { title: { contains: query.search, mode: "insensitive" } },
        { description: { contains: query.search, mode: "insensitive" } },
      ];
    }

    const jobs = await prisma.job.findMany({
      where,
      include: {
        recruiter: {
          select: { id: true, name: true, email: true },
        },
        _count: {
          select: { applications: true },
        },
      },
      orderBy: [{ status: "asc" }, { createdAt: "desc" }],
    });

    let filteredJobs = jobs;
    if (query.skills) {
      const requestedSkills = query.skills
        .split(",")
        .map((s) => s.trim().toLowerCase())
        .filter(Boolean);

      if (requestedSkills.length > 0) {
        filteredJobs = jobs.filter((job) => {
          const jobSkillsLower = job.requiredSkills.map((s) => s.toLowerCase());
          return requestedSkills.every((reqSkill) =>
            jobSkillsLower.some(
              (jobSkill) =>
                jobSkill === reqSkill || jobSkill.includes(reqSkill)
            )
          );
        });
      }
    }

    res.status(200).json({ jobs: filteredJobs });
  } catch (err) {
    next(err);
  }
}

export async function getJobById(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const jobId = String(req.params.id);
    const job = await prisma.job.findUnique({
      where: { id: jobId },
      include: {
        recruiter: {
          select: { id: true, name: true, email: true },
        },
        _count: {
          select: { applications: true },
        },
      },
    });

    if (!job) {
      throw new AppError(404, "Job not found", "JOB_NOT_FOUND");
    }

    res.status(200).json({ job });
  } catch (err) {
    next(err);
  }
}

export async function createJob(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    if (!req.user) {
      throw new AppError(401, "Authentication required", "UNAUTHORIZED");
    }

    const input = createJobSchema.parse(req.body);
    const uniqueSkills = Array.from(
      new Set(input.requiredSkills.map((s) => s.trim()).filter(Boolean))
    );

    const job = await prisma.job.create({
      data: {
        recruiterId: req.user.id,
        title: input.title,
        description: input.description,
        requiredSkills: uniqueSkills,
        minExperienceYears: input.minExperienceYears,
        status: input.status,
      },
      include: {
        recruiter: {
          select: { id: true, name: true, email: true },
        },
        _count: {
          select: { applications: true },
        },
      },
    });

    res.status(201).json({ job });
  } catch (err) {
    next(err);
  }
}

export async function updateJob(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    if (!req.user) {
      throw new AppError(401, "Authentication required", "UNAUTHORIZED");
    }

    const jobId = String(req.params.id);
    const existing = await prisma.job.findUnique({
      where: { id: jobId },
    });

    if (!existing) {
      throw new AppError(404, "Job not found", "JOB_NOT_FOUND");
    }

    if (existing.recruiterId !== req.user.id) {
      throw new AppError(
        403,
        "You can only modify jobs you created",
        "FORBIDDEN"
      );
    }

    const input = updateJobSchema.parse(req.body);
    const updated = await prisma.job.update({
      where: { id: jobId },
      data: {
        ...(input.title !== undefined ? { title: input.title } : {}),
        ...(input.description !== undefined
          ? { description: input.description }
          : {}),
        ...(input.requiredSkills !== undefined
          ? {
              requiredSkills: Array.from(
                new Set(
                  input.requiredSkills.map((s) => s.trim()).filter(Boolean)
                )
              ),
            }
          : {}),
        ...(input.minExperienceYears !== undefined
          ? { minExperienceYears: input.minExperienceYears }
          : {}),
        ...(input.status !== undefined ? { status: input.status } : {}),
      },
      include: {
        recruiter: {
          select: { id: true, name: true, email: true },
        },
        _count: {
          select: { applications: true },
        },
      },
    });

    res.status(200).json({ job: updated });
  } catch (err) {
    next(err);
  }
}

export async function deleteJob(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    if (!req.user) {
      throw new AppError(401, "Authentication required", "UNAUTHORIZED");
    }

    const jobId = String(req.params.id);
    const existing = await prisma.job.findUnique({
      where: { id: jobId },
      include: {
        applications: {
          select: { resumeStoragePath: true },
        },
      },
    });

    if (!existing) {
      throw new AppError(404, "Job not found", "JOB_NOT_FOUND");
    }

    if (existing.recruiterId !== req.user.id) {
      throw new AppError(
        403,
        "You can only delete jobs you created",
        "FORBIDDEN"
      );
    }

    if (isSupabaseConfigured) {
      await Promise.allSettled(
        existing.applications.map((app) =>
          deleteResumeFromSupabase(app.resumeStoragePath)
        )
      );
    }

    await prisma.job.delete({
      where: { id: jobId },
    });

    res.status(200).json({ message: "Job deleted successfully" });
  } catch (err) {
    next(err);
  }
}
