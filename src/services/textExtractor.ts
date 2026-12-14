import { createRequire } from "node:module";
import path from "node:path";
import mammoth from "mammoth";
import { AppError } from "../utils/errors.js";

const require = createRequire(import.meta.url);
const pdfParse = require("pdf-parse") as (
  dataBuffer: Buffer
) => Promise<{ text: string }>;

function normalizeText(raw: string): string {
  return raw
    .replace(/\r\n/g, "\n")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export async function extractTextFromResume(params: {
  buffer: Buffer;
  originalFileName: string;
  mimeType?: string;
}): Promise<string> {
  const ext = path.extname(params.originalFileName).toLowerCase();
  const isPdf =
    params.mimeType === "application/pdf" || ext === ".pdf";
  const isDocx =
    params.mimeType ===
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document" ||
    ext === ".docx";

  let rawText = "";

  if (isPdf) {
    const result = await pdfParse(params.buffer);
    rawText = result.text ?? "";
  } else if (isDocx) {
    const result = await mammoth.extractRawText({ buffer: params.buffer });
    rawText = result.value ?? "";
  } else {
    throw new AppError(
      400,
      "Unsupported resume file format. Please upload PDF or DOCX.",
      "UNSUPPORTED_FILE"
    );
  }

  const cleaned = normalizeText(rawText);
  if (cleaned.length < 30) {
    throw new AppError(
      422,
      "Could not extract readable text from the uploaded resume. Ensure it is not a scanned image-only document.",
      "EMPTY_RESUME_TEXT"
    );
  }

  return cleaned;
}
