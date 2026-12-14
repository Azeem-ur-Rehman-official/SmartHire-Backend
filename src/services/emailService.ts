import nodemailer, { type Transporter } from "nodemailer";
import { env, isSmtpConfigured } from "../config/env.js";

let transporter: Transporter | null = null;

function getTransporter(): Transporter | null {
  if (!isSmtpConfigured) {
    return null;
  }
  if (!transporter) {
    transporter = nodemailer.createTransport({
      host: env.SMTP_HOST,
      port: env.SMTP_PORT,
      secure: env.SMTP_PORT === 465,
      auth: {
        user: env.SMTP_USER,
        pass: env.SMTP_PASS,
      },
    });
  }
  return transporter;
}

export async function sendEmail(params: {
  to: string;
  subject: string;
  html: string;
  text: string;
}): Promise<void> {
  const client = getTransporter();
  if (!client) {
    console.info(
      `[Email Dry-Run] To: ${params.to} | Subject: ${params.subject}`
    );
    return;
  }

  try {
    await client.sendMail({
      from: env.SMTP_FROM,
      to: params.to,
      subject: params.subject,
      text: params.text,
      html: params.html,
    });
  } catch (err) {
    console.error("[Email Send Failed]", err);
  }
}

export async function sendApplicationStatusEmail(params: {
  applicantEmail: string;
  applicantName: string;
  jobTitle: string;
  status: string;
}): Promise<void> {
  const statusLabel = params.status.replace(/_/g, " ");
  const subject = `SmartHire Update: Your application for ${params.jobTitle}`;
  const text = `Hi ${params.applicantName},\n\nYour application status for "${params.jobTitle}" has been updated to: ${statusLabel}.\n\nLog in to SmartHire to view your match score and AI resume feedback.\n\nBest,\nSmartHire Team`;
  const html = `
    <div style="font-family: Arial, sans-serif; color: #0f172a; line-height: 1.6;">
      <h2 style="color: #0369a1;">Application Status Updated</h2>
      <p>Hi ${params.applicantName},</p>
      <p>Your application status for <strong>${params.jobTitle}</strong> has been updated to <strong>${statusLabel}</strong>.</p>
      <p>Log in to SmartHire to review your application details and tailored AI resume feedback.</p>
      <p style="color: #475569; font-size: 13px;">SmartHire AI Screening Platform</p>
    </div>
  `;

  await sendEmail({
    to: params.applicantEmail,
    subject,
    text,
    html,
  });
}

export async function sendNewApplicationRecruiterAlert(params: {
  recruiterEmail: string;
  recruiterName: string;
  applicantName: string;
  jobTitle: string;
  matchScore: number | null;
}): Promise<void> {
  const scoreText =
    params.matchScore !== null ? `${params.matchScore}/100` : "Pending";
  const subject = `New Applicant for ${params.jobTitle} (Score: ${scoreText})`;
  const text = `Hi ${params.recruiterName},\n\n${params.applicantName} applied for "${params.jobTitle}". AI Match Score: ${scoreText}.\n\nOpen SmartHire to review their ranked profile and generated interview questions.`;
  const html = `
    <div style="font-family: Arial, sans-serif; color: #0f172a; line-height: 1.6;">
      <h2 style="color: #0369a1;">New Application Scored</h2>
      <p>Hi ${params.recruiterName},</p>
      <p><strong>${params.applicantName}</strong> applied for <strong>${params.jobTitle}</strong>.</p>
      <p>AI Match Score: <strong>${scoreText}</strong></p>
      <p>Open SmartHire to review their ranked profile, AI insights, and downloadable CV.</p>
    </div>
  `;

  await sendEmail({
    to: params.recruiterEmail,
    subject,
    text,
    html,
  });
}
