import { describe, expect, it } from "vitest";
import { routeRequest } from "@/lib/routing";

const root = "sanbong.cloud";
const app = "app.sanbong.cloud";
const tenant = "sanabc.sanbong.cloud";
const next = { action: "next" };
const nf = { action: "notFound" };

describe("routeRequest", () => {
  it("app host: /site blocked even with dots; dotted app paths pass", () => {
    expect(routeRequest(app, "/site/x", root)).toEqual(nf);
    expect(routeRequest(app, "/site/x/a.b", root)).toEqual(nf);
    expect(routeRequest(app, "/admin.json", root)).toEqual(next);
    expect(routeRequest(app, "/login", root)).toEqual(next);
  });
  it("/admin is served on the app host only; tenant hosts rewrite it into their own site tree", () => {
    expect(routeRequest(app, "/admin", root)).toEqual(next);
    expect(routeRequest(app, "/admin/new", root)).toEqual(next);
    expect(routeRequest(tenant, "/admin", root)).toEqual({ action: "rewrite", path: "/site/sanabc/admin" });
  });
  it("tenant host: rewrites everything except api/_next/uploads/whitelisted assets", () => {
    expect(routeRequest(tenant, "/", root)).toEqual({ action: "rewrite", path: "/site/sanabc/" });
    expect(routeRequest(tenant, "/book", root)).toEqual({ action: "rewrite", path: "/site/sanabc/book" });
    expect(routeRequest(tenant, "/admin.json", root)).toEqual({ action: "rewrite", path: "/site/sanabc/admin.json" });
    expect(routeRequest(tenant, "/site/x/a.b", root)).toEqual({ action: "rewrite", path: "/site/sanabc/site/x/a.b" });
    expect(routeRequest(tenant, "/favicon.ico", root)).toEqual(next);
    expect(routeRequest(tenant, "/api/public/x", root)).toEqual(next);
    expect(routeRequest(tenant, "/_next/static/a.js", root)).toEqual(next);
    expect(routeRequest(tenant, "/uploads/a/b.jpg", root)).toEqual(next);
  });
  it("root, unknown and IP hosts are 404 for every path", () => {
    for (const h of [root, "www.sanbong.cloud", "evil.com", "127.0.0.1:3000", "api.sanbong.cloud"]) {
      for (const p of ["/", "/logo.png", "/api/x", "/login"]) expect(routeRequest(h, p, root)).toEqual(nf);
    }
  });
});
