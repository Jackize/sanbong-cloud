import { parseHost } from "@/lib/host";

export type RouteDecision =
  | { action: "next" }
  | { action: "rewrite"; path: string }
  | { action: "notFound" };

const PASS_PREFIXES = ["/api/", "/_next/", "/uploads/"];
const STATIC_EXT = /\.(?:ico|png|jpe?g|svg|webp|css|js|map|txt|xml|webmanifest|woff2)$/i;

function isPassThrough(path: string): boolean {
  if (path === "/api" || PASS_PREFIXES.some((p) => path.startsWith(p))) return true;
  return STATIC_EXT.test(path);
}

const isSitePath = (p: string) => p === "/site" || p.startsWith("/site/");

/** Pure, edge-safe routing decision. Host is classified first; path rules never override it. */
export function routeRequest(host: string, pathname: string, rootDomain: string): RouteDecision {
  const h = parseHost(host, rootDomain);
  switch (h.kind) {
    case "app":
      if (isSitePath(pathname)) return { action: "notFound" };
      return { action: "next" };
    case "tenant":
      if (!isSitePath(pathname) && isPassThrough(pathname)) return { action: "next" };
      return { action: "rewrite", path: `/site/${h.slug}${pathname}` };
    default:
      return { action: "notFound" };
  }
}
