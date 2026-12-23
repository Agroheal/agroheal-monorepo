import { supabase } from "@/lib/supabaseClient";

/**
 * Evidence uploads for customer support complaints.
 * Files go to the private "support-evidence" bucket under the member's own
 * folder (<user_id>/...), so only that member or an admin/support agent can
 * read them. Viewing happens through short-lived signed URLs.
 */

export const SUPPORT_BUCKET = "support-evidence";
export const MAX_SUPPORT_MB = 5;
export const MAX_SUPPORT_FILES = 3;

const ALLOWED_TYPES = ["image/jpeg", "image/png", "image/webp", "application/pdf"];
const EXTENSIONS: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "application/pdf": "pdf",
};

/** Returns a plain-English problem with the file, or null if it is fine. */
export function checkSupportFile(file: File): string | null {
  if (!ALLOWED_TYPES.includes(file.type)) {
    return `"${file.name}" is not supported. Use a JPG, PNG, WEBP picture or a PDF.`;
  }
  if (file.size > MAX_SUPPORT_MB * 1024 * 1024) {
    return `"${file.name}" is too large. The limit is ${MAX_SUPPORT_MB} MB per file.`;
  }
  return null;
}

/** Uploads one evidence file and returns its storage path. Throws a readable error. */
export async function uploadSupportFile(userId: string, file: File): Promise<string> {
  const problem = checkSupportFile(file);
  if (problem) throw new Error(problem);

  const ext = EXTENSIONS[file.type] ?? "bin";
  const path = `${userId}/${crypto.randomUUID()}.${ext}`;

  const { error } = await supabase.storage
    .from(SUPPORT_BUCKET)
    .upload(path, file, { contentType: file.type, upsert: false, cacheControl: "31536000" });
  if (error) {
    throw new Error(
      /bucket not found/i.test(error.message)
        ? "File uploads are not switched on yet. Please try again later."
        : `Upload failed: ${error.message}`,
    );
  }

  return path;
}

/** Creates a temporary signed URL for a stored evidence path. */
export async function getSupportEvidenceUrl(path: string, expiresInSeconds = 3600): Promise<string | null> {
  const { data, error } = await supabase.storage
    .from(SUPPORT_BUCKET)
    .createSignedUrl(path, expiresInSeconds);
  if (error) return null;
  return data?.signedUrl ?? null;
}
