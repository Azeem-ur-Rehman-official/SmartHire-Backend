import { ProcessingState, Prisma } from "../generated/prisma/client.js";
import { isGeminiConfigured } from "../config/env.js";
import { prisma } from "../config/prisma.js";
import { analyzeResumeAgainstJob } from "./aiService.js";
import { sendNewApplicationRecruiterAlert } from "./emailService.js";
import { downloadResumeFromSupabase } from "./storageService.js";
import { extractTextFromResume } from "./textExtractor.js";

export async function processApplicationAi(params: {
  applicationId: string;
  buffer?: Buffer;
  mimeType?: string;
}): Promise<void> {
  try {
    const application = await prisma.application.findUnique({
      where: { id: params.applicationId },
      include: {
        job: {
          include: {
            recruiter: {
              select: { name: true, email: true },
            },
          },
        },
        applicant: {
          select: { name: true, email: true },
        },
      },
    });

    if (!application) {
      return;
    }

    let extractedText = application.extractedText;

    if (!extractedText || extractedText.trim().length < 30) {
      const fileBuffer =
        params.buffer ??
        (await downloadResumeFromSupabase(application.resumeStoragePath));

      extractedText = await extractTextFromResume({
        buffer: fileBuffer,
        originalFileName: application.originalFileName,
        mimeType: params.mimeType,
      });

      await prisma.application.update({
        where: { id: application.id },
        data: { extractedText },
      });
    }

    if (!isGeminiConfigured) {
      throw new Error(
        "GEMINI_API_KEY is not configured; cannot score application."
      );
    }

    const analysis = await analyzeResumeAgainstJob({
      resumeText: extractedText,
      jobTitle: application.job.title,
      jobDescription: application.job.description,
      requiredSkills: application.job.requiredSkills,
      minExperienceYears: application.job.minExperienceYears,
    });

    await prisma.application.update({
      where: { id: application.id },
      data: {
        extractedText,
        parsedData: analysis.parsedData as Prisma.InputJsonValue,
        matchScore: analysis.matchScore,
        matchSummary: analysis.matchSummary,
        strengths: analysis.strengths,
        missingSkills: analysis.missingSkills,
        resumeFeedback: analysis.resumeFeedback as Prisma.InputJsonValue,
        processingState: ProcessingState.COMPLETED,
      },
    });

    await sendNewApplicationRecruiterAlert({
      recruiterEmail: application.job.recruiter.email,
      recruiterName: application.job.recruiter.name,
      applicantName: application.applicant.name,
      jobTitle: application.job.title,
      matchScore: analysis.matchScore,
    });
  } catch (err) {
    console.error(
      `[AI Pipeline Failed] applicationId=${params.applicationId}:`,
      err
    );
    await prisma.application
      .update({
        where: { id: params.applicationId },
        data: {
          processingState: ProcessingState.FAILED,
          matchSummary:
            err instanceof Error
              ? `AI screening failed: ${err.message}`
              : "AI screening failed unexpectedly.",
        },
      })
      .catch((updateErr) => {
        console.error("[AI Pipeline Failed Update Error]", updateErr);
      });
  }
}
