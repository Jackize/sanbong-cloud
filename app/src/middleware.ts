import { NextResponse, type NextRequest } from "next/server";
import { routeRequest } from "@/lib/routing";

export function middleware(req: NextRequest) {
  // Edge runtime: read the env var directly, never import the DB or env.ts.
  const d = routeRequest(req.headers.get("host") ?? "", req.nextUrl.pathname, process.env.ROOT_DOMAIN ?? "");
  if (d.action === "rewrite") {
    const url = req.nextUrl.clone();
    url.pathname = d.path;
    return NextResponse.rewrite(url);
  }
  if (d.action === "notFound") {
    return NextResponse.rewrite(new URL("/_not-found", req.url), { status: 404 });
  }
  return NextResponse.next();
}

export const config = { matcher: ["/((?!_next/static|_next/image).*)"] };
