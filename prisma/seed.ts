import "dotenv/config";
import { PrismaPg } from "@prisma/adapter-pg";
import {
  ApplicationStatus,
  JobStatus,
  PrismaClient,
  ProcessingState,
  UserRole,
} from "../src/generated/prisma/client.js";
import bcrypt from "bcryptjs";

const adapter = new PrismaPg({
  connectionString: process.env.DATABASE_URL ?? "",
});

const prisma = new PrismaClient({ adapter });

async function main() {
  const passwordHash = await bcrypt.hash("Password123!", 10);

  const recruiter = await prisma.user.upsert({
    where: { email: "recruiter@smarthire.dev" },
    update: {},
    create: {
      name: "Sarah Jenkins",
      email: "recruiter@smarthire.dev",
      passwordHash,
      role: UserRole.RECRUITER,
    },
  });

  const applicant = await prisma.user.upsert({
    where: { email: "applicant@smarthire.dev" },
    update: {},
    create: {
      name: "Alex Rivera",
      email: "applicant@smarthire.dev",
      passwordHash,
      role: UserRole.APPLICANT,
    },
  });

  const secondaryApplicant = await prisma.user.upsert({
    where: { email: "priya.patel@smarthire.dev" },
    update: {},
    create: {
      name: "Priya Patel",
      email: "priya.patel@smarthire.dev",
      passwordHash,
      role: UserRole.APPLICANT,
    },
  });

  const existingJobs = await prisma.job.findMany({
    where: { recruiterId: recruiter.id },
  });

  if (existingJobs.length === 0) {
    const jobsData = [
      {
        title: "Senior Full-Stack Engineer (Next.js & Node.js)",
        description:
          "Lead the architecture and delivery of SmartHire's core SaaS workflows. You will design resilient REST APIs in TypeScript/Express, optimize PostgreSQL queries with Prisma, and build accessible React 19 interfaces with Next.js App Router and Tailwind CSS.",
        requiredSkills: ["TypeScript", "Next.js", "React", "Node.js", "PostgreSQL", "Prisma"],
        minExperienceYears: 4,
        status: JobStatus.OPEN,
      },
      {
        title: "AI / LLM Platform Engineer",
        description:
          "Build structured document extraction, candidate evaluation pipelines, and prompt evaluation harnesses powered by Google Gemini. Experience with JSON Schema structured outputs, Zod validation, and asynchronous job processing is essential.",
        requiredSkills: ["TypeScript", "Python", "Gemini API", "Zod", "NLP", "PostgreSQL"],
        minExperienceYears: 3,
        status: JobStatus.OPEN,
      },
      {
        title: "Frontend Product Engineer",
        description:
          "Craft crisp, high-craft enterprise SaaS interfaces with strong visual hierarchy, responsive layouts, and smooth micro-interactions. Collaborate closely with product design on reusable design systems and interactive analytics dashboards.",
        requiredSkills: ["React", "Next.js", "TypeScript", "Tailwind CSS", "Accessibility", "REST APIs"],
        minExperienceYears: 2,
        status: JobStatus.OPEN,
      },
      {
        title: "Backend Distributed Systems Engineer",
        description:
          "Own high-throughput document ingestion, private cloud storage integrations, PDF/DOCX parsing pipelines, and automated reporting services. Strong grasp of Node.js streams, security best practices, and SQL performance tuning.",
        requiredSkills: ["Node.js", "TypeScript", "Express", "PostgreSQL", "Supabase", "Docker"],
        minExperienceYears: 3,
        status: JobStatus.OPEN,
      },
      {
        title: "DevOps & Cloud Reliability Engineer",
        description:
          "Manage CI/CD pipelines, containerized deployments, secrets management, and observability across PostgreSQL, Supabase Storage, and Node.js services. Champion reliability, automated backups, and zero-downtime releases.",
        requiredSkills: ["Docker", "Kubernetes", "AWS", "Terraform", "CI/CD", "Linux"],
        minExperienceYears: 4,
        status: JobStatus.OPEN,
      },
      {
        title: "Associate Software Engineer (Backend)",
        description:
          "Great opportunity for early-career engineers passionate about TypeScript, clean API design, automated testing, and AI-enabled developer tools. You will work alongside senior mentors shipping real customer-facing features.",
        requiredSkills: ["TypeScript", "Node.js", "SQL", "Git", "REST APIs"],
        minExperienceYears: 1,
        status: JobStatus.OPEN,
      },
      {
        title: "Data & Analytics Engineer",
        description:
          "Design recruiting funnel metrics, skill-gap taxonomy models, and interactive executive reporting pipelines. Transform raw hiring events into reliable analytics tables and exportable reports.",
        requiredSkills: ["SQL", "PostgreSQL", "Python", "Data Modeling", "ETL", "TypeScript"],
        minExperienceYears: 2,
        status: JobStatus.OPEN,
      },
      {
        title: "Staff Security Architect (Legacy Hiring Wave)",
        description:
          "Lead application security reviews, RBAC governance, signed-URL storage audits, and SOC2 readiness across engineering teams.",
        requiredSkills: ["AppSec", "OAuth2", "JWT", "PostgreSQL", "Cloud Security"],
        minExperienceYears: 6,
        status: JobStatus.CLOSED,
      },
    ];

    const createdJobs = [];
    for (const job of jobsData) {
      const created = await prisma.job.create({
        data: {
          recruiterId: recruiter.id,
          ...job,
        },
      });
      createdJobs.push(created);
    }

    // Seed sample applications so recruiter dashboard & ranked candidates are populated immediately
    const fullStackJob = createdJobs[0];
    const frontendJob = createdJobs[2];

    await prisma.application.create({
      data: {
        jobId: fullStackJob.id,
        applicantId: secondaryApplicant.id,
        resumeStoragePath: `${fullStackJob.id}/${secondaryApplicant.id}/sample-priya-patel.pdf`,
        originalFileName: "Priya_Patel_Senior_FullStack_CV.pdf",
        extractedText:
          "Priya Patel - Senior Full-Stack Engineer with 5 years of experience in TypeScript, React, Next.js, Node.js, Express, PostgreSQL, and Prisma.",
        parsedData: {
          candidateName: "Priya Patel",
          email: "priya.patel@smarthire.dev",
          yearsOfExperience: 5,
          skills: ["TypeScript", "Next.js", "React", "Node.js", "PostgreSQL", "Prisma", "Docker"],
          recentRoles: [
            {
              title: "Senior Software Engineer",
              company: "CloudScale Labs",
              duration: "2023 - Present",
            },
            {
              title: "Full-Stack Developer",
              company: "FinPulse",
              duration: "2021 - 2023",
            },
          ],
          education: ["B.S. Computer Science"],
        },
        matchScore: 92,
        matchSummary:
          "Strong alignment with all core stack requirements including TypeScript, Next.js, Node.js, and Prisma with 5 years of production full-stack experience.",
        strengths: [
          "Exceeds 4+ years experience requirement (5 years)",
          "Direct hands-on expertise with Next.js, React, Node.js, and PostgreSQL",
          "Production Prisma ORM and SaaS architecture background",
        ],
        missingSkills: [],
        resumeFeedback: {
          overallAssessment:
            "Well-structured technical resume with strong stack coverage. Quantifying latency or throughput gains on key projects would make it even stronger.",
          missingKeywords: ["App Router", "REST API design"],
          improvementTips: [
            "Add measurable impact metrics (e.g., p95 latency reduction or query speedup) to your CloudScale Labs role.",
            "Explicitly highlight Next.js App Router and server/client boundary decisions.",
          ],
          suggestedBulletRewrites: [
            "Architected Next.js + Prisma multi-tenant SaaS workflows serving 50k+ monthly active users with 35% faster API response times.",
          ],
        },
        interviewQuestions: {
          technical: [
            {
              question:
                "How do you prevent N+1 queries and manage transaction boundaries in Prisma under concurrent load?",
              focusArea: "Prisma & PostgreSQL",
              expectedSignals: "Uses include/select projections, interactive transactions, proper indexing.",
            },
            {
              question:
                "In Next.js App Router, how do you structure auth-aware data fetching between Server and Client Components?",
              focusArea: "Next.js Architecture",
              expectedSignals: "Clear separation of server-only secrets, client tokens/cookies, and hydration boundaries.",
            },
          ],
          behavioral: [
            {
              question:
                "Tell me about a time you diagnosed a tricky production bottleneck across frontend and database layers.",
              focusArea: "Ownership & Debugging",
              expectedSignals: "Structured root-cause analysis, observability, lasting fix.",
            },
          ],
          gapProbing: [
            {
              question:
                "Walk through how you design rate limiting and secure file upload pipelines for multi-tenant SaaS.",
              focusArea: "API Security",
              expectedSignals: "MIME validation, size limits, private bucket signed URLs.",
            },
          ],
        },
        processingState: ProcessingState.COMPLETED,
        status: ApplicationStatus.SHORTLISTED,
      },
    });

    await prisma.application.create({
      data: {
        jobId: frontendJob.id,
        applicantId: applicant.id,
        resumeStoragePath: `${frontendJob.id}/${applicant.id}/sample-alex-rivera.pdf`,
        originalFileName: "Alex_Rivera_Frontend_Resume.pdf",
        extractedText:
          "Alex Rivera - Frontend Engineer with 3 years of experience building React, TypeScript, and Tailwind CSS applications.",
        parsedData: {
          candidateName: "Alex Rivera",
          email: "applicant@smarthire.dev",
          yearsOfExperience: 3,
          skills: ["React", "TypeScript", "Tailwind CSS", "Next.js", "REST APIs"],
          recentRoles: [
            {
              title: "Frontend Engineer",
              company: "BrightFlow Studio",
              duration: "2023 - Present",
            },
          ],
          education: ["B.S. Software Engineering"],
        },
        matchScore: 86,
        matchSummary:
          "Solid match for Frontend Product Engineer with 3 years of React, TypeScript, and Tailwind CSS delivery.",
        strengths: [
          "Meets 2+ years experience requirement",
          "Strong React, TypeScript, and Tailwind CSS foundation",
        ],
        missingSkills: ["Accessibility"],
        resumeFeedback: {
          overallAssessment:
            "Clean frontend portfolio experience. Adding WCAG accessibility testing and component library ownership details will boost recruiter confidence.",
          missingKeywords: ["WCAG 2.1", "ARIA", "Keyboard Navigation"],
          improvementTips: [
            "Highlight any WCAG AA contrast, keyboard navigation, or screen-reader audits you performed.",
            "Mention Lighthouse or Core Web Vitals improvements from your BrightFlow Studio projects.",
          ],
          suggestedBulletRewrites: [
            "Built an accessible React + Tailwind design system (WCAG AA compliant) used across 12 SaaS workflows.",
          ],
        },
        processingState: ProcessingState.COMPLETED,
        status: ApplicationStatus.PENDING,
      },
    });
  }

  console.log("Seed completed successfully:");
  console.log("  Recruiter: recruiter@smarthire.dev / Password123!");
  console.log("  Applicant: applicant@smarthire.dev / Password123!");
}

main()
  .catch((err) => {
    console.error("Seed failed:", err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
