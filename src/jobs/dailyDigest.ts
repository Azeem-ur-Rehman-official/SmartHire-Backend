import cron from "node-cron";
import { env } from "../config/env.js";
import { prisma } from "../config/prisma.js";
import { sendEmail } from "../services/emailService.js";

export async function runDailyDigestOnce(): Promise<void> {
  const since = new Date(Date.now() - 24 * 60 * 60 * 1000);

  const recruiters = await prisma.user.findMany({
    where: { role: "RECRUITER" },
    select: {
      id: true,
      name: true,
      email: true,
    },
  });

  for (const recruiter of recruiters) {
    const recentApps = await prisma.application.findMany({
      where: {
        createdAt: { gte: since },
        job: { recruiterId: recruiter.id },
      },
      include: {
        job: { select: { title: true } },
        applicant: { select: { name: true, email: true } },
      },
      orderBy: { matchScore: "desc" },
    });

    if (recentApps.length === 0) {
      continue;
    }

    const lines = recentApps.map((app) => {
      const score =
        app.matchScore !== null ? `${app.matchScore}/100` : app.processingState;
      return `- ${app.applicant.name} (${app.applicant.email}) -> ${app.job.title} | Score: ${score} | Status: ${app.status}`;
    });

    const htmlRows = recentApps
      .map((app) => {
        const score =
          app.matchScore !== null ? `${app.matchScore}/100` : app.processingState;
        return `<li><strong>${app.applicant.name}</strong> applied for <strong>${app.job.title}</strong> — Score: <strong>${score}</strong> (${app.status})</li>`;
      })
      .join("");

    await sendEmail({
      to: recruiter.email,
      subject: `SmartHire Daily Digest: ${recentApps.length} new application(s) in the last 24h`,
      text: `Hi ${recruiter.name},\n\nHere are the new applications received in the last 24 hours:\n\n${lines.join("\n")}\n\nLog in to SmartHire to review candidates.`,
      html: `
        <div style="font-family: Arial, sans-serif; color: #0f172a; line-height: 1.6;">
          <h2 style="color: #0369a1;">SmartHire 24-Hour Recruiter Digest</h2>
          <p>Hi ${recruiter.name},</p>
          <p>You received <strong>${recentApps.length}</strong> new application(s) in the past 24 hours:</p>
          <ul>${htmlRows}</ul>
          <p>Sign in to SmartHire to inspect ranked scores, feedback, and CVs.</p>
        </div>
      `,
    });
  }
}

export function startDailyDigestCron(): void {
  if (!env.ENABLE_DAILY_DIGEST) {
    console.info("[Cron] Daily recruiter digest is disabled.");
    return;
  }

  // Runs every day at 08:00 AM server time
  cron.schedule("0 8 * * *", async () => {
    try {
      console.info("[Cron] Running daily recruiter digest...");
      await runDailyDigestOnce();
    } catch (err) {
      console.error("[Cron] Daily digest failed:", err);
    }
  });

  console.info("[Cron] Daily recruiter digest scheduled (0 8 * * *).");
}
