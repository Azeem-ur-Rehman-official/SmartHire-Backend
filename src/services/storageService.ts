import { env } from "../config/env.js";
import { getSupabaseAdmin } from "../config/supabase.js";
import { AppError } from "../utils/errors.js";

function sanitizeFilename(originalName: string): string {
  const cleaned = originalName
    .trim()
    .replace(/[^a-zA-Z0-9._-]+/g, "_")
    .replace(/^_+|_+$/g, "");
  return cleaned || "resume.pdf";
}

export async function uploadResumeToSupabase(params: {
  jobId: string;
  applicantId: string;
  originalFileName: string;
  mimeType: string;
  buffer: Buffer;
}): Promise<string> {
  const supabase = getSupabaseAdmin();
  const safeName = sanitizeFilename(params.originalFileName);
  const storagePath = `${params.jobId}/${params.applicantId}/${Date.now()}-${safeName}`;

  const { error } = await supabase.storage
    .from(env.SUPABASE_STORAGE_BUCKET)
    .upload(storagePath, params.buffer, {
      contentType: params.mimeType,
      upsert: false,
    });

  if (error) {
    throw new AppError(
      502,
      `Failed to upload resume to Supabase Storage: ${error.message}`,
      "STORAGE_UPLOAD_FAILED"
    );
  }

  return storagePath;
}

export async function createResumeSignedUrl(
  storagePath: string,
  expiresInSeconds = 3600
): Promise<string> {
  const supabase = getSupabaseAdmin();

  const { data, error } = await supabase.storage
    .from(env.SUPABASE_STORAGE_BUCKET)
    .createSignedUrl(storagePath, expiresInSeconds);

  if (error || !data?.signedUrl) {
    throw new AppError(
      502,
      `Failed to generate signed URL: ${error?.message ?? "Unknown error"}`,
      "SIGNED_URL_FAILED"
    );
  }

  return data.signedUrl;
}

export async function downloadResumeFromSupabase(
  storagePath: string
): Promise<Buffer> {
  const supabase = getSupabaseAdmin();

  const { data, error } = await supabase.storage
    .from(env.SUPABASE_STORAGE_BUCKET)
    .download(storagePath);

  if (error || !data) {
    throw new AppError(
      502,
      `Failed to download resume from Supabase Storage: ${error?.message ?? "Unknown error"}`,
      "STORAGE_DOWNLOAD_FAILED"
    );
  }

  const arrayBuffer = await data.arrayBuffer();
  return Buffer.from(arrayBuffer);
}

export async function deleteResumeFromSupabase(
  storagePath: string
): Promise<void> {
  const supabase = getSupabaseAdmin();
  const { error } = await supabase.storage
    .from(env.SUPABASE_STORAGE_BUCKET)
    .remove([storagePath]);

  if (error) {
    console.warn(
      `[Storage] Failed to remove resume ${storagePath}: ${error.message}`
    );
  }
}
