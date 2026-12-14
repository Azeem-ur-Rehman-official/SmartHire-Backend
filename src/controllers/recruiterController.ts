import type { NextFunction, Request, Response } from "express";
import { ApplicationStatus, Prisma } from "../generated/prisma/client.js";
import { z } from "zod";
import { isGeminiConfigured } from "../config/env.js";
import { prisma } from "../config/prisma.js";
import { generateInterviewQuestions } from "../services/aiService.js";
import { sendApplicationStatusEmail } from "../services/emailService.js";
import {
  type ExportCandidateRow,
  generateApplicantsCsv,
  generateApplicantsPdf,
} from "../services/exportService.js";
import { createResumeSignedUrl } from "../services/storageService.js";
import { AppError } from "../utils/errors.js";

const applicantsQuerySchema = z.object({
  minScore: z.coerce.number().int().min(0).max(100).optional(),
  skills: z.string().trim().optional(),
  maxExperience: z.coerce.number().min(0).max(60).optional(),
  status: z
    .enum(["PENDING", "SHORTLISTED", "ON_HOLD", "REJECTED", "ALL"])
    .optional(),
});

const updateStatusSchema = z.object({
  status: z.enum([
    ApplicationStatus.SHORTLISTED,
    ApplicationStatus.ON_HOLD,
    ApplicationStatus.REJECTED,
  ]),
});

const exportQuerySchema = applicantsQuerySchema.extend({
  format: z.enum(["csv", "pdf"]).default("csv"),
});

interface ParsedResumeShape {
  yearsOfExperience?: number;
  skills?: string[];
}

function getParsedShape(parsedData: Prisma.JsonValue | null): ParsedResumeShape {
  if (!parsedData || typeof parsedData !== "object" || Array.isArray(parsedData)) {
    return {};
  }
  const obj = parsedData as Record<string, unknown>;
  return {
    yearsOfExperience:
      typeof obj.yearsOfExperience === "number"
        ? obj.yearsOfExperience
        : undefined,
    skills: Array.isArray(obj.skills)
      ? obj.skills.filter((s): s is string => typeof s === "string")
      : [],
  };
}

async function getOwnedJobWithFilteredApplicants(params: {
  jobId: string;
  recruiterId: string;
  query: z.infer<typeof applicantsQuerySchema>;
}) {
  const job = await prisma.job.findUnique({
    where: { id: params.jobId },
  });

  if (!job) {
    throw new AppError(404, "Job not found", "JOB_NOT_FOUND");
  }

  if (job.recruiterId !== params.recruiterId) {
    throw new AppError(
      403,
      "You can only view applicants for jobs you posted",
      "FORBIDDEN"
    );
  }

  const where: Prisma.ApplicationWhereInput = {
    jobId: params.jobId,
  };

  if (params.query.status && params.query.status !== "ALL") {
    where.status = params.query.status;
  }

  if (params.query.minScore !== undefined) {
    where.matchScore = { gte: params.query.minScore };
  }

  const rawApplications = await prisma.application.findMany({
    where,
    include: {
      applicant: {
        select: { id: true, name: true, email: true },
      },
    },
    orderBy: [{ createdAt: "desc" }],
  });

  const requestedSkills = params.query.skills
    ? params.query.skills
        .split(",")
        .map((s) => s.trim().toLowerCase())
        .filter(Boolean)
    : [];

  const filtered = rawApplications.filter((app) => {
    const parsed = getParsedShape(app.parsedData);

    if (params.query.maxExperience !== undefined) {
      const exp = parsed.yearsOfExperience;
      if (exp === undefined || exp > params.query.maxExperience) {
        return false;
      }
    }

    if (requestedSkills.length > 0) {
      const candidateSkills = (parsed.skills ?? []).map((s) => s.toLowerCase());
      const textLower = app.extractedText.toLowerCase();
      const matchesAll = requestedSkills.every(
        (reqSkill) =>
          candidateSkills.some(
            (cs) => cs === reqSkill || cs.includes(reqSkill)
          ) || textLower.includes(reqSkill)
      );
      if (!matchesAll) {
        return false;
      }
    }

    return true;
  });

  // Sort strictly by matchScore descending with nulls last
  filtered.sort((a, b) => {
    if (a.matchScore === null && b.matchScore === null) {
      return b.createdAt.getTime() - a.createdAt.getTime();
    }
    if (a.matchScore === null) return 1;
    if (b.matchScore === null) return -1;
    if (b.matchScore !== a.matchScore) return b.matchScore - a.matchScore;
    return b.createdAt.getTime() - a.createdAt.getTime();
  });

  return { job, applications: filtered };
}

export async function getJobApplicants(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    if (!req.user) {
      throw new AppError(401, "Authentication required", "UNAUTHORIZED");
    }

    const query = applicantsQuerySchema.parse(req.query);
    const { job, applications } = await getOwnedJobWithFilteredApplicants({
      jobId: String(req.params.id),
      recruiterId: req.user.id,
      query,
    });

    res.status(200).json({ job, applicants: applications });
  } catch (err) {
    next(err);
  }
}

export async function getApplicantResumeSignedUrl(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    if (!req.user) {
      throw new AppError(401, "Authentication required", "UNAUTHORIZED");
    }

    const application = await prisma.application.findUnique({
      where: { id: String(req.params.id) },
      include: {
        job: { select: { recruiterId: true } },
      },
    });

    if (!application) {
      throw new AppError(404, "Application not found", "APPLICATION_NOT_FOUND");
    }

    if (application.job.recruiterId !== req.user.id) {
      throw new AppError(403, "Access denied", "FORBIDDEN");
    }

    const signedUrl = await createResumeSignedUrl(
      application.resumeStoragePath,
      3600
    );

    res.status(200).json({
      signedUrl,
      expiresIn: 3600,
      fileName: application.originalFileName,
    });
  } catch (err) {
    next(err);
  }
}

export async function updateApplicationStatus(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    if (!req.user) {
      throw new AppError(401, "Authentication required", "UNAUTHORIZED");
    }

    const { status } = updateStatusSchema.parse(req.body);
    const applicationId = String(req.params.id);

    const existing = await prisma.application.findUnique({
      where: { id: applicationId },
      include: {
        job: { select: { id: true, title: true, recruiterId: true } },
        applicant: { select: { name: true, email: true } },
      },
    });

    if (!existing) {
      throw new AppError(404, "Application not found", "APPLICATION_NOT_FOUND");
    }

    if (existing.job.recruiterId !== req.user.id) {
      throw new AppError(403, "Access denied", "FORBIDDEN");
    }

    const updated = await prisma.application.update({
      where: { id: applicationId },
      data: { status },
      include: {
        applicant: { select: { id: true, name: true, email: true } },
      },
    });

    void sendApplicationStatusEmail({
      applicantEmail: existing.applicant.email,
      applicantName: existing.applicant.name,
      jobTitle: existing.job.title,
      status,
    });

    res.status(200).json({ application: updated });
  } catch (err) {
    next(err);
  }
}

export async function createInterviewQuestions(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    if (!req.user) {
      throw new AppError(401, "Authentication required", "UNAUTHORIZED");
    }

    if (!isGeminiConfigured) {
      throw new AppError(
        503,
        "GEMINI_API_KEY is not configured on the server",
        "AI_NOT_CONFIGURED"
      );
    }

    const applicationId = String(req.params.id);
    const application = await prisma.application.findUnique({
      where: { id: applicationId },
      include: {
        job: true,
      },
    });

    if (!application) {
      throw new AppError(404, "Application not found", "APPLICATION_NOT_FOUND");
    }

    if (application.job.recruiterId !== req.user.id) {
      throw new AppError(403, "Access denied", "FORBIDDEN");
    }

    if (!application.extractedText || application.extractedText.trim().length < 20) {
      throw new AppError(
        400,
        "Resume text has not been extracted yet. Retry AI screening first.",
        "MISSING_RESUME_TEXT"
      );
    }

    const questions = await generateInterviewQuestions({
      jobTitle: application.job.title,
      jobDescription: application.job.description,
      requiredSkills: application.job.requiredSkills,
      minExperienceYears: application.job.minExperienceYears,
      extractedText: application.extractedText,
      parsedData: application.parsedData,
      matchSummary: application.matchSummary,
      missingSkills: application.missingSkills,
    });

    const updated = await prisma.application.update({
      where: { id: applicationId },
      data: {
        interviewQuestions: questions as Prisma.InputJsonValue,
      },
      include: {
        applicant: { select: { id: true, name: true, email: true } },
      },
    });

    res.status(200).json({
      interviewQuestions: questions,
      application: updated,
    });
  } catch (err) {
    next(err);
  }
}

export async function exportJobApplicants(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    if (!req.user) {
      throw new AppError(401, "Authentication required", "UNAUTHORIZED");
    }

    const query = exportQuerySchema.parse(req.query);
    const { job, applications } = await getOwnedJobWithFilteredApplicants({
      jobId: String(req.params.id),
      recruiterId: req.user.id,
      query,
    });

    const rows: ExportCandidateRow[] = applications.map((app, index) => {
      const parsed = getParsedShape(app.parsedData);
      return {
        rank: index + 1,
        applicantName: app.applicant.name,
        applicantEmail: app.applicant.email,
        matchScore: app.matchScore,
        status: app.status,
        processingState: app.processingState,
        yearsOfExperience: parsed.yearsOfExperience ?? "N/A",
        skills: parsed.skills ?? [],
        missingSkills: app.missingSkills,
        strengths: app.strengths,
        matchSummary: app.matchSummary ?? "",
        appliedAt: app.createdAt.toISOString().slice(0, 10),
      };
    });

    const safeSlug = job.title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "")
      .slice(0, 40);

    if (query.format === "pdf") {
      const pdfBuffer = await generateApplicantsPdf({
        jobTitle: job.title,
        minExperienceYears: job.minExperienceYears,
        requiredSkills: job.requiredSkills,
        rows,
      });

      res.setHeader("Content-Type", "application/pdf");
      res.setHeader(
        "Content-Disposition",
        `attachment; filename="${safeSlug || "candidates"}-report.pdf"`
      );
      res.status(200).send(pdfBuffer);
      return;
    }

    const csv = generateApplicantsCsv(rows);
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="${safeSlug || "candidates"}-report.csv"`
    );
    res.status(200).send(csv);
  } catch (err) {
    next(err);
  }
}

export async function getRecruiterStats(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    if (!req.user) {
      throw new AppError(401, "Authentication required", "UNAUTHORIZED");
    }

    const jobs = await prisma.job.findMany({
      where: { recruiterId: req.user.id },
      include: {
        applications: {
          include: {
            applicant: { select: { id: true, name: true, email: true } },
          },
          orderBy: { createdAt: "desc" },
        },
      },
      orderBy: { createdAt: "desc" },
    });

    const allApps = jobs.flatMap((j) =>
      j.applications.map((a) => ({ ...a, jobTitle: j.title }))
    );

    const scoredApps = allApps.filter((a) => a.matchScore !== null);
    const averageMatchScore =
      scoredApps.length > 0
        ? Math.round(
            scoredApps.reduce((sum, a) => sum + (a.matchScore ?? 0), 0) /
              scoredApps.length
          )
        : 0;

    const statusBreakdown = {
      PENDING: allApps.filter((a) => a.status === "PENDING").length,
      SHORTLISTED: allApps.filter((a) => a.status === "SHORTLISTED").length,
      ON_HOLD: allApps.filter((a) => a.status === "ON_HOLD").length,
      REJECTED: allApps.filter((a) => a.status === "REJECTED").length,
    };

    const scoreDistribution = [
      {
        range: "80-100",
        label: "Strong Fit (80-100)",
        count: scoredApps.filter((a) => (a.matchScore ?? 0) >= 80).length,
      },
      {
        range: "60-79",
        label: "Good Fit (60-79)",
        count: scoredApps.filter(
          (a) => (a.matchScore ?? 0) >= 60 && (a.matchScore ?? 0) < 80
        ).length,
      },
      {
        range: "40-59",
        label: "Partial Fit (40-59)",
        count: scoredApps.filter(
          (a) => (a.matchScore ?? 0) >= 40 && (a.matchScore ?? 0) < 60
        ).length,
      },
      {
        range: "0-39",
        label: "Low Fit (0-39)",
        count: scoredApps.filter((a) => (a.matchScore ?? 0) < 40).length,
      },
    ];

    const missingSkillCounts = new Map<string, number>();
    for (const app of allApps) {
      for (const skill of app.missingSkills) {
        const key = skill.trim();
        if (key) {
          missingSkillCounts.set(key, (missingSkillCounts.get(key) ?? 0) + 1);
        }
      }
    }

    const topMissingSkills = Array.from(missingSkillCounts.entries())
      .map(([skill, count]) => ({ skill, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 8);

    const jobsOverview = jobs.map((job) => {
      const jobScored = job.applications.filter((a) => a.matchScore !== null);
      const avgScore =
        jobScored.length > 0
          ? Math.round(
              jobScored.reduce((sum, a) => sum + (a.matchScore ?? 0), 0) /
                jobScored.length
            )
          : null;
      return {
        id: job.id,
        title: job.title,
        status: job.status,
        applicantCount: job.applications.length,
        shortlistedCount: job.applications.filter(
          (a) => a.status === "SHORTLISTED"
        ).length,
        avgScore,
      };
    });

    const recentApplications = [...allApps]
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
      .slice(0, 6)
      .map((a) => ({
        id: a.id,
        jobId: a.jobId,
        jobTitle: a.jobTitle,
        applicantName: a.applicant.name,
        applicantEmail: a.applicant.email,
        matchScore: a.matchScore,
        status: a.status,
        processingState: a.processingState,
        createdAt: a.createdAt,
      }));

    res.status(200).json({
      stats: {
        totalJobs: jobs.length,
        openJobs: jobs.filter((j) => j.status === "OPEN").length,
        closedJobs: jobs.filter((j) => j.status === "CLOSED").length,
        totalApplications: allApps.length,
        completedAiCount: allApps.filter(
          (a) => a.processingState === "COMPLETED"
        ).length,
        processingCount: allApps.filter(
          (a) => a.processingState === "PROCESSING"
        ).length,
        failedCount: allApps.filter((a) => a.processingState === "FAILED").length,
        averageMatchScore,
        statusBreakdown,
        scoreDistribution,
        topMissingSkills,
        jobsOverview,
        recentApplications,
      },
    });
  } catch (err) {
    next(err);
  }
}
