import { NextResponse, type NextRequest } from "next/server";
import { parseHost } from "@/lib/host";

const PASS_PREFIXES = ["/api/", "/_next/", "/uploads/"];
const PASS_EXACT = ["/api", "/favicon.ico", "/manifest.webmanifest", "/manifest.json", "/sw.js", "/robots.txt"];

function isPassThrough(path: string): boolean {
  if (PASS_EXACT.includes(path)) return true;
  if (PASS_PREFIXES.some((p) => path.startsWith(p))) return true;
  // Static files: last segment has a file extension.
  return /\.[a-z0-9]+$/i.test(path.split("/").pop() ?? "");
}

export function middleware(req: NextRequest) {
  const path = req.nextUrl.pathname;
  if (isPassThrough(path)) return NextResponse.next();

  // Edge runtime: read the env var directly, never import the DB or env.ts.
  const root = process.env.ROOT_DOMAIN ?? "";
  const host = req.headers.get("host") ?? "";
  const parsed = parseHost(host, root);

  const notFound = () => NextResponse.rewrite(new URL("/_not-found", req.url), { status: 404 });

  switch (parsed.kind) {
    case "tenant": {
      const url = req.nextUrl.clone();
      url.pathname = `/site/${parsed.slug}${path === "/" ? "" : path}`;
      return NextResponse.rewrite(url);
    }
    case "app":
      if (path === "/site" || path.startsWith("/site/")) return notFound();
      return NextResponse.next();
    default:
      return notFound();
  }
}

export const config = { matcher: ["/((?!_next/static|_next/image).*)"] };
