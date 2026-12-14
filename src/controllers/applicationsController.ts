import type { NextFunction, Request, Response } from "express";
import { JobStatus, ProcessingState, UserRole } from "../generated/prisma/client.js";
import { z } from "zod";
import { prisma } from "../config/prisma.js";
import { processApplicationAi } from "../services/applicationProcessor.js";
import {
  deleteResumeFromSupabase,
  uploadResumeToSupabase,
} from "../services/storageService.js";
import { AppError } from "../utils/errors.js";

const createApplicationBodySchema = z.object({
  jobId: z.string().trim().min(1, "jobId is required"),
});

export async function createApplication(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  let uploadedStoragePath: string | null = null;

  try {
    if (!req.user) {
      throw new AppError(401, "Authentication required", "UNAUTHORIZED");
    }

    if (!req.file) {
      throw new AppError(
        400,
        "Please attach a PDF or DOCX resume file",
        "MISSING_RESUME_FILE"
      );
    }

    const { jobId } = createApplicationBodySchema.parse(req.body);

    const job = await prisma.job.findUnique({
      where: { id: jobId },
      select: { id: true, status: true, title: true },
    });

    if (!job) {
      throw new AppError(404, "Job not found", "JOB_NOT_FOUND");
    }

    if (job.status !== JobStatus.OPEN) {
      throw new AppError(
        400,
        "This job posting is currently closed",
        "JOB_CLOSED"
      );
    }

    const existing = await prisma.application.findUnique({
      where: {
        jobId_applicantId: {
          jobId,
          applicantId: req.user.id,
        },
      },
      select: { id: true },
    });

    if (existing) {
      throw new AppError(
        409,
        "You have already applied to this position",
        "ALREADY_APPLIED"
      );
    }

    uploadedStoragePath = await uploadResumeToSupabase({
      jobId,
      applicantId: req.user.id,
      originalFileName: req.file.originalname,
      mimeType: req.file.mimetype,
      buffer: req.file.buffer,
    });

    const application = await prisma.application.create({
      data: {
        jobId,
        applicantId: req.user.id,
        resumeStoragePath: uploadedStoragePath,
        originalFileName: req.file.originalname,
        processingState: ProcessingState.PROCESSING,
      },
      include: {
        job: {
          select: {
            id: true,
            title: true,
            status: true,
            requiredSkills: true,
            minExperienceYears: true,
          },
        },
      },
    });

    // Clear reference so catch block doesn't delete a successfully persisted file
    uploadedStoragePath = null;

    // Trigger asynchronous text extraction & Gemini scoring
    void processApplicationAi({
      applicationId: application.id,
      buffer: req.file.buffer,
      mimeType: req.file.mimetype,
    });

    res.status(201).json({ application });
  } catch (err) {
    if (uploadedStoragePath) {
      await deleteResumeFromSupabase(uploadedStoragePath);
    }
    next(err);
  }
}

export async function getMyApplications(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    if (!req.user) {
      throw new AppError(401, "Authentication required", "UNAUTHORIZED");
    }

    const applications = await prisma.application.findMany({
      where: { applicantId: req.user.id },
      include: {
        job: {
          select: {
            id: true,
            title: true,
            description: true,
            requiredSkills: true,
            minExperienceYears: true,
            status: true,
            createdAt: true,
          },
        },
      },
      orderBy: { createdAt: "desc" },
    });

    res.status(200).json({ applications });
  } catch (err) {
    next(err);
  }
}

export async function retryApplicationAi(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    if (!req.user) {
      throw new AppError(401, "Authentication required", "UNAUTHORIZED");
    }

    const applicationId = String(req.params.id);
    const application = await prisma.application.findUnique({
      where: { id: applicationId },
      include: {
        job: {
          select: { recruiterId: true },
        },
      },
    });

    if (!application) {
      throw new AppError(404, "Application not found", "APPLICATION_NOT_FOUND");
    }

    const isApplicantOwner =
      req.user.role === UserRole.APPLICANT &&
      application.applicantId === req.user.id;
    const isRecruiterOwner =
      req.user.role === UserRole.RECRUITER &&
      application.job.recruiterId === req.user.id;

    if (!isApplicantOwner && !isRecruiterOwner) {
      throw new AppError(403, "Access denied", "FORBIDDEN");
    }

    const updated = await prisma.application.update({
      where: { id: applicationId },
      data: {
        processingState: ProcessingState.PROCESSING,
      },
      include: {
        job: {
          select: {
            id: true,
            title: true,
            description: true,
            requiredSkills: true,
            minExperienceYears: true,
            status: true,
            createdAt: true,
          },
        },
      },
    });

    void processApplicationAi({ applicationId });

    res.status(202).json({
      message: "AI analysis re-queued",
      application: updated,
    });
  } catch (err) {
    next(err);
  }
}
