import { createRequire } from "node:module";
import PDFDocument from "pdfkit";

const require = createRequire(import.meta.url);
const { Parser } = require("json2csv") as {
  Parser: new (opts?: { fields?: string[] }) => {
    parse: (data: unknown[]) => string;
  };
};

export interface ExportCandidateRow {
  rank: number;
  applicantName: string;
  applicantEmail: string;
  matchScore: number | null;
  status: string;
  processingState: string;
  yearsOfExperience: number | string;
  skills: string[];
  missingSkills: string[];
  strengths: string[];
  matchSummary: string;
  appliedAt: string;
}

export function generateApplicantsCsv(rows: ExportCandidateRow[]): string {
  const fields = [
    "Rank",
    "Candidate Name",
    "Email",
    "Match Score",
    "Status",
    "AI State",
    "Experience (Years)",
    "Detected Skills",
    "Missing Skills",
    "Match Summary",
    "Applied At",
  ];

  const data = rows.map((r) => ({
    Rank: r.rank,
    "Candidate Name": r.applicantName,
    Email: r.applicantEmail,
    "Match Score": r.matchScore ?? "Pending",
    Status: r.status,
    "AI State": r.processingState,
    "Experience (Years)": r.yearsOfExperience,
    "Detected Skills": r.skills.join("; "),
    "Missing Skills": r.missingSkills.join("; "),
    "Match Summary": r.matchSummary,
    "Applied At": r.appliedAt,
  }));

  const parser = new Parser({ fields });
  return parser.parse(data);
}

export async function generateApplicantsPdf(params: {
  jobTitle: string;
  minExperienceYears: number;
  requiredSkills: string[];
  rows: ExportCandidateRow[];
}): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ margin: 48, size: "A4" });
    const chunks: Buffer[] = [];

    doc.on("data", (chunk: Buffer) => chunks.push(chunk));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);

    doc
      .fontSize(20)
      .fillColor("#0369a1")
      .text("SmartHire Candidate Screening Report", { align: "left" });
    doc.moveDown(0.3);
    doc
      .fontSize(13)
      .fillColor("#0f172a")
      .text(`Role: ${params.jobTitle}`);
    doc
      .fontSize(10)
      .fillColor("#475569")
      .text(
        `Required Experience: ${params.minExperienceYears}+ yrs | Required Skills: ${params.requiredSkills.join(", ")}`
      );
    doc.text(
      `Total Candidates: ${params.rows.length} | Generated: ${new Date().toISOString().slice(0, 10)}`
    );
    doc.moveDown(1);

    if (params.rows.length === 0) {
      doc
        .fontSize(11)
        .fillColor("#334155")
        .text("No applicants matched the current report criteria.");
    }

    for (const row of params.rows) {
      if (doc.y > 700) {
        doc.addPage();
      }

      doc
        .fontSize(12)
        .fillColor("#0c4a6e")
        .text(
          `#${row.rank} ${row.applicantName} (${row.applicantEmail}) — Score: ${row.matchScore !== null ? `${row.matchScore}/100` : row.processingState}`
        );

      doc
        .fontSize(9.5)
        .fillColor("#334155")
        .text(
          `Status: ${row.status} | Experience: ${row.yearsOfExperience} yrs | Applied: ${row.appliedAt}`
        );

      if (row.matchSummary) {
        doc.moveDown(0.2);
        doc
          .fontSize(9.5)
          .fillColor("#0f172a")
          .text(`Summary: ${row.matchSummary}`);
      }

      if (row.strengths.length > 0) {
        doc
          .fontSize(9)
          .fillColor("#15803d")
          .text(`Strengths: ${row.strengths.join(" | ")}`);
      }

      if (row.missingSkills.length > 0) {
        doc
          .fontSize(9)
          .fillColor("#b91c1c")
          .text(`Missing Skills: ${row.missingSkills.join(", ")}`);
      }

      doc.moveDown(0.7);
      doc
        .moveTo(48, doc.y)
        .lineTo(547, doc.y)
        .strokeColor("#e2e8f0")
        .lineWidth(0.5)
        .stroke();
      doc.moveDown(0.7);
    }

    doc.end();
  });
}
