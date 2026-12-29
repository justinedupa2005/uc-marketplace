"use client";

import { isUploadLimitError } from "@/lib/abuse-limits";
import { createClient } from "@/lib/supabase/client";
import { hasPrivateImageSignature, PRIVATE_IMAGE_EXTENSIONS, PRIVATE_IMAGE_MAX_BYTES } from "./private-images";

export async function validateDirectImages(files: File[], maximum = 5) {
  try {
    if (!files.length || files.length > maximum) return false;
    for (const file of files) {
      if (file.size <= 0 || file.size > PRIVATE_IMAGE_MAX_BYTES ||
        !Object.hasOwn(PRIVATE_IMAGE_EXTENSIONS, file.type) || !(await hasPrivateImageSignature(file))) return false;
    }
    return true;
  } catch { return false; }
}

export type DirectUploadResult = "uploaded" | "failed" | "limited";

// Keep ID evidence unchanged. Reduce only large listing JPEGs, preserving orientation and MIME.
async function smallerListingPhoto(file: File) {
  if (file.type !== "image/jpeg" || file.size < 1024 * 1024 || typeof createImageBitmap !== "function") return file;
  let bitmap: ImageBitmap | undefined;
  try {
    bitmap = await createImageBitmap(file);
    const scale = Math.min(1, 1920 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext("2d");
    if (!context) return file;
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const jpeg = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, "image/jpeg", 0.86));
    if (!jpeg || jpeg.type !== file.type || jpeg.size >= file.size || !(await hasPrivateImageSignature(jpeg))) return file;
    return new File([jpeg], file.name, { type: file.type });
  } catch {
    return file;
  } finally {
    bitmap?.close();
  }
}

export async function uploadPrivateImages(
  bucket: "listing-images" | "student-verifications", paths: string[], files: File[],
): Promise<DirectUploadResult> {
  const storage = createClient().storage.from(bucket);
  const attempted: string[] = [];
  let limited = false;
  try {
    if (paths.length !== files.length) return "failed";
    for (const [index, file] of files.entries()) {
      // Include an attempted path even if Storage accepted it but its response
      // was lost. Never overwrite an existing object or use a privileged key.
      attempted.push(paths[index]);
      const body = bucket === "listing-images" ? await smallerListingPhoto(file) : file;
      const { error } = await storage.upload(paths[index], body, {
        contentType: file.type, cacheControl: bucket === "student-verifications" ? "0" : "3600", upsert: false,
      });
      if (error) {
        limited = isUploadLimitError(error);
        throw new Error("Upload unavailable");
      }
    }
    return "uploaded";
  } catch {
    // No finalize action has been dispatched yet. RLS independently refuses
    // deletion if a concurrent submission already references an object.
    for (const path of attempted) {
      try { await storage.remove([path]); } catch { /* Keep scoped leftovers for retry/cleanup. */ }
    }
    return limited ? "limited" : "failed";
  }
}
