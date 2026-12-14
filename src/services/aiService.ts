import { type Schema, Type } from "@google/genai";
import { z } from "zod";
import { env } from "../config/env.js";
import { getGeminiClient } from "../config/gemini.js";

export const parsedResumeSchema = z.object({
  candidateName: z.string().default("Unknown Candidate"),
  email: z.string().nullable().default(null),
  phone: z.string().nullable().default(null),
  location: z.string().nullable().default(null),
  yearsOfExperience: z.number().min(0).max(60).default(0),
  skills: z.array(z.string()).default([]),
  recentRoles: z
    .array(
      z.object({
        title: z.string(),
        company: z.string(),
        duration: z.string(),
      })
    )
    .default([]),
  education: z.array(z.string()).default([]),
});

export const resumeFeedbackSchema = z.object({
  overallAssessment: z.string(),
  missingKeywords: z.array(z.string()).default([]),
  improvementTips: z.array(z.string()).default([]),
  suggestedBulletRewrites: z.array(z.string()).default([]),
});

export const resumeAnalysisSchema = z.object({
  parsedData: parsedResumeSchema,
  matchScore: z.number().int().min(0).max(100),
  matchSummary: z.string(),
  strengths: z.array(z.string()).default([]),
  missingSkills: z.array(z.string()).default([]),
  resumeFeedback: resumeFeedbackSchema,
});

export type ResumeAnalysisResult = z.infer<typeof resumeAnalysisSchema>;

const interviewQuestionItemSchema = z.object({
  question: z.string(),
  focusArea: z.string(),
  expectedSignals: z.string(),
});

export const interviewQuestionsSchema = z.object({
  technical: z.array(interviewQuestionItemSchema).min(1),
  behavioral: z.array(interviewQuestionItemSchema).min(1),
  gapProbing: z.array(interviewQuestionItemSchema).default([]),
});

export type InterviewQuestionsResult = z.infer<typeof interviewQuestionsSchema>;

const resumeAnalysisResponseSchema: Schema = {
  type: Type.OBJECT,
  required: [
    "parsedData",
    "matchScore",
    "matchSummary",
    "strengths",
    "missingSkills",
    "resumeFeedback",
  ],
  properties: {
    parsedData: {
      type: Type.OBJECT,
      required: [
        "candidateName",
        "yearsOfExperience",
        "skills",
        "recentRoles",
        "education",
      ],
      properties: {
        candidateName: { type: Type.STRING },
        email: { type: Type.STRING, nullable: true },
        phone: { type: Type.STRING, nullable: true },
        location: { type: Type.STRING, nullable: true },
        yearsOfExperience: { type: Type.NUMBER },
        skills: { type: Type.ARRAY, items: { type: Type.STRING } },
        recentRoles: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            required: ["title", "company", "duration"],
            properties: {
              title: { type: Type.STRING },
              company: { type: Type.STRING },
              duration: { type: Type.STRING },
            },
          },
        },
        education: { type: Type.ARRAY, items: { type: Type.STRING } },
      },
    },
    matchScore: {
      type: Type.INTEGER,
      description: "0 to 100 job fit score based on required skills, experience, and domain relevance",
    },
    matchSummary: { type: Type.STRING },
    strengths: { type: Type.ARRAY, items: { type: Type.STRING } },
    missingSkills: { type: Type.ARRAY, items: { type: Type.STRING } },
    resumeFeedback: {
      type: Type.OBJECT,
      required: [
        "overallAssessment",
        "missingKeywords",
        "improvementTips",
        "suggestedBulletRewrites",
      ],
      properties: {
        overallAssessment: { type: Type.STRING },
        missingKeywords: { type: Type.ARRAY, items: { type: Type.STRING } },
        improvementTips: { type: Type.ARRAY, items: { type: Type.STRING } },
        suggestedBulletRewrites: {
          type: Type.ARRAY,
          items: { type: Type.STRING },
        },
      },
    },
  },
};

const interviewQuestionsResponseSchema: Schema = {
  type: Type.OBJECT,
  required: ["technical", "behavioral", "gapProbing"],
  properties: {
    technical: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        required: ["question", "focusArea", "expectedSignals"],
        properties: {
          question: { type: Type.STRING },
          focusArea: { type: Type.STRING },
          expectedSignals: { type: Type.STRING },
        },
      },
    },
    behavioral: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        required: ["question", "focusArea", "expectedSignals"],
        properties: {
          question: { type: Type.STRING },
          focusArea: { type: Type.STRING },
          expectedSignals: { type: Type.STRING },
        },
      },
    },
    gapProbing: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        required: ["question", "focusArea", "expectedSignals"],
        properties: {
          question: { type: Type.STRING },
          focusArea: { type: Type.STRING },
          expectedSignals: { type: Type.STRING },
        },
      },
    },
  },
};

async function generateStructuredJson<T>(params: {
  prompt: string;
  responseSchema: Schema;
  validator: z.ZodType<T, z.ZodTypeDef, unknown>;
}): Promise<T> {
  const ai = getGeminiClient();
  const models = [env.GEMINI_PRIMARY_MODEL, env.GEMINI_FALLBACK_MODEL];
  let lastError: unknown;

  for (const model of models) {
    try {
      const response = await ai.models.generateContent({
        model,
        contents: params.prompt,
        config: {
          responseMimeType: "application/json",
          responseSchema: params.responseSchema,
          temperature: 0.2,
        },
      });

      const rawText = response.text?.trim();
      if (!rawText) {
        throw new Error(`Model ${model} returned an empty response`);
      }

      const jsonPayload = JSON.parse(rawText);
      return params.validator.parse(jsonPayload);
    } catch (err) {
      lastError = err;
      console.warn(
        `[Gemini] Model "${model}" failed, trying fallback if available:`,
        err instanceof Error ? err.message : err
      );
    }
  }

  throw lastError instanceof Error
    ? lastError
    : new Error("All Gemini models failed to produce valid structured output");
}

export async function analyzeResumeAgainstJob(params: {
  resumeText: string;
  jobTitle: string;
  jobDescription: string;
  requiredSkills: string[];
  minExperienceYears: number;
}): Promise<ResumeAnalysisResult> {
  const prompt = `You are an expert technical recruiter and resume coach for SmartHire.
Analyze the candidate's resume objectively against the target job description.
Be strict, factual, and base all claims only on evidence present in the resume text.

TARGET JOB:
- Title: ${params.jobTitle}
- Minimum Experience Required: ${params.minExperienceYears} years
- Required Skills: ${params.requiredSkills.join(", ")}
- Description:
${params.jobDescription}

CANDIDATE RESUME TEXT:
${params.resumeText.slice(0, 24000)}

Instructions:
1. Extract structured candidate details into parsedData (estimate yearsOfExperience numerically from work history).
2. Score matchScore strictly from 0 to 100 considering requiredSkills coverage, yearsOfExperience vs ${params.minExperienceYears}, and role relevance.
3. Provide a concise matchSummary (2-3 sentences), concrete strengths, and missingSkills from the job's requiredSkills.
4. Provide actionable, tailored resumeFeedback to help the candidate strengthen their resume for this role.`;

  return generateStructuredJson({
    prompt,
    responseSchema: resumeAnalysisResponseSchema,
    validator: resumeAnalysisSchema,
  });
}

export async function generateInterviewQuestions(params: {
  jobTitle: string;
  jobDescription: string;
  requiredSkills: string[];
  minExperienceYears: number;
  extractedText: string;
  parsedData: unknown;
  matchSummary: string | null;
  missingSkills: string[];
}): Promise<InterviewQuestionsResult> {
  const prompt = `You are a senior hiring manager preparing a structured interview guide for SmartHire.
Generate tailored interview questions based on the job requirements and the specific candidate's resume and identified gaps.

JOB DETAILS:
- Title: ${params.jobTitle}
- Minimum Experience: ${params.minExperienceYears} years
- Required Skills: ${params.requiredSkills.join(", ")}
- Description: ${params.jobDescription}

CANDIDATE SUMMARY:
- Match Summary: ${params.matchSummary ?? "N/A"}
- Missing/Weak Skills: ${params.missingSkills.length > 0 ? params.missingSkills.join(", ") : "None highlighted"}
- Parsed Profile: ${JSON.stringify(params.parsedData ?? {})}
- Resume Excerpt:
${params.extractedText.slice(0, 12000)}

Instructions:
- Provide 4 specific technical questions grounded in the job stack and candidate's listed projects.
- Provide 2-3 behavioral questions evaluating ownership, collaboration, and problem-solving.
- Provide 2-3 gapProbing questions specifically testing missingSkills or depth of experience.`;

  return generateStructuredJson({
    prompt,
    responseSchema: interviewQuestionsResponseSchema,
    validator: interviewQuestionsSchema,
  });
}
