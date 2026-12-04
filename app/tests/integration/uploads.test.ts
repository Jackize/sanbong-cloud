import { writeFileSync, mkdirSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { GET } from "@/app/uploads/[...path]/route";

const call = (...segs: string[]) =>
  GET(new Request("http://x/uploads/" + segs.join("/")), { params: Promise.resolve({ path: segs }) });
const NAME = "123e4567-e89b-12d3-a456-426614174000.png";

describe("GET /uploads/*", () => {
  it("serves a stored file with type and long cache", async () => {
    mkdirSync(process.env.UPLOAD_DIR!, { recursive: true });
    writeFileSync(path.join(process.env.UPLOAD_DIR!, NAME), Buffer.from([1, 2, 3]));
    const res = await call(NAME);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("image/png");
    expect(res.headers.get("cache-control")).toContain("max-age=31536000");
    expect(Buffer.from(await res.arrayBuffer())).toEqual(Buffer.from([1, 2, 3]));
  });

  it("rejects traversal, nested paths and odd names", async () => {
    for (const segs of [
      ["..", "etc", "passwd"],
      [".."],
      ["sub", NAME],
      ["..%2f..%2fpasswd"],
      ["123e4567-e89b-12d3-a456-426614174000.svg"],
      ["x.png"],
    ]) {
      expect((await call(...segs)).status).toBe(404);
    }
  });

  it("404s a well-formed name that does not exist", async () => {
    expect((await call("00000000-0000-0000-0000-000000000000.jpg")).status).toBe(404);
  });
});
