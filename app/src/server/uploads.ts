import { randomUUID } from "node:crypto";
import { mkdir, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { env } from "@/lib/env";

export const MAX_UPLOAD_BYTES = 2 * 1024 * 1024;
export const UPLOAD_FILE_RE = /^[0-9a-f-]{36}\.(jpg|png|webp)$/;

export const CONTENT_TYPES: Record<string, string> = {
  jpg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
};

export class UploadError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "UploadError";
  }
}

/** Detects the real image type from magic bytes; the client-declared type is not trusted. */
function sniff(b: Buffer): "jpg" | "png" | "webp" | null {
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "jpg";
  if (b.length >= 8 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
    return "png";
  }
  if (b.length >= 12 && b.toString("ascii", 0, 4) === "RIFF" && b.toString("ascii", 8, 12) === "WEBP") {
    return "webp";
  }
  return null;
}

export const uploadDir = () => path.resolve(env.UPLOAD_DIR);

/** Validates and stores an image under a random name. Returns its public URL `/uploads/<uuid>.<ext>`. */
export async function saveImage(file: File): Promise<string> {
  if (file.size > MAX_UPLOAD_BYTES) throw new UploadError("Ảnh tối đa 2 MB");
  if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
    throw new UploadError("Chỉ nhận ảnh JPG, PNG hoặc WebP");
  }
  const bytes = Buffer.from(await file.arrayBuffer());
  const ext = sniff(bytes);
  if (!ext) throw new UploadError("Chỉ nhận ảnh JPG, PNG hoặc WebP");
  const name = `${randomUUID()}.${ext}`;
  await mkdir(uploadDir(), { recursive: true });
  await writeFile(path.join(uploadDir(), name), bytes);
  return `/uploads/${name}`;
}

/** Best-effort removal of a previously stored upload given its public URL. */
export async function removeUpload(url: string | null | undefined): Promise<void> {
  const name = url?.startsWith("/uploads/") ? url.slice("/uploads/".length) : null;
  if (!name || !UPLOAD_FILE_RE.test(name)) return;
  await unlink(path.join(uploadDir(), name)).catch(() => {});
}
