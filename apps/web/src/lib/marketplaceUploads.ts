import { supabase } from "@/lib/supabaseClient";

/**
 * File uploads for the marketplace (product photos, stall certificates).
 * Files go to the public "marketplace" storage bucket under the stall's own
 * folder; storage rules (supabase/sql/marketplace_storage.sql) only let the
 * stall owner or an admin write there.
 */

export const MARKETPLACE_BUCKET = "marketplace";
export const MAX_UPLOAD_MB = 5;
export const MAX_PRODUCT_PHOTOS = 5;

const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"];
const DOCUMENT_TYPES = [...IMAGE_TYPES, "application/pdf"];

export type UploadKind = "products" | "standards";

const EXTENSIONS: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "application/pdf": "pdf",
};

/** Returns a plain-English problem with the file, or null if it is fine. */
export function checkUploadFile(file: File, kind: UploadKind): string | null {
  const allowed = kind === "products" ? IMAGE_TYPES : DOCUMENT_TYPES;
  if (!allowed.includes(file.type)) {
    return kind === "products"
      ? `"${file.name}" is not a photo. Use a JPG, PNG or WEBP picture.`
      : `"${file.name}" is not supported. Use a PDF or a JPG, PNG or WEBP picture.`;
  }
  if (file.size > MAX_UPLOAD_MB * 1024 * 1024) {
    return `"${file.name}" is too large. The limit is ${MAX_UPLOAD_MB} MB per file.`;
  }
  return null;
}

/** Uploads one file and returns its public URL. Throws a readable error. */
export async function uploadMarketplaceFile(
  stallId: string,
  kind: UploadKind,
  file: File,
): Promise<string> {
  const problem = checkUploadFile(file, kind);
  if (problem) throw new Error(problem);

  const ext = EXTENSIONS[file.type] ?? "bin";
  const path = `${stallId}/${kind}/${crypto.randomUUID()}.${ext}`;

  const { error } = await supabase.storage
    .from(MARKETPLACE_BUCKET)
    .upload(path, file, { contentType: file.type, upsert: false, cacheControl: "31536000" });
  if (error) {
    throw new Error(
      /bucket not found/i.test(error.message)
        ? "File uploads are not switched on yet. Please contact AgroHeal support."
        : `Upload failed: ${error.message}`,
    );
  }

  return supabase.storage.from(MARKETPLACE_BUCKET).getPublicUrl(path).data.publicUrl;
}

/**
 * Best-effort delete of a file we uploaded earlier (e.g. a photo the seller
 * removed). Ignores URLs that are not in our bucket, such as old pasted links.
 */
export async function removeMarketplaceFile(url: string): Promise<void> {
  const marker = `/storage/v1/object/public/${MARKETPLACE_BUCKET}/`;
  const idx = url.indexOf(marker);
  if (idx === -1) return;
  const path = decodeURIComponent(url.slice(idx + marker.length));
  await supabase.storage.from(MARKETPLACE_BUCKET).remove([path]);
}
