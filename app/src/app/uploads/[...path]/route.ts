import { readFile } from "node:fs/promises";
import path from "node:path";
import { CONTENT_TYPES, UPLOAD_FILE_RE, uploadDir } from "@/server/uploads";

export async function GET(_req: Request, ctx: { params: Promise<{ path: string[] }> }) {
  const { path: segments } = await ctx.params;
  // Exactly one segment that is a generated name: no traversal, no sub-directories.
  if (segments.length !== 1 || !UPLOAD_FILE_RE.test(segments[0])) {
    return new Response("Not found", { status: 404 });
  }
  const name = segments[0];
  try {
    const data = await readFile(path.join(uploadDir(), name));
    return new Response(new Uint8Array(data), {
      headers: {
        "Content-Type": CONTENT_TYPES[name.split(".")[1]],
        "Cache-Control": "public, max-age=31536000, immutable",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch {
    return new Response("Not found", { status: 404 });
  }
}
