import { describe, expect, it } from "vitest";
import { parseHost } from "@/lib/host";

describe("parseHost", () => {
  const root = "sanbong.cloud";
  it("parses tenant, app, root, unknown", () => {
    expect(parseHost("sanabc.sanbong.cloud", root)).toEqual({ kind: "tenant", slug: "sanabc" });
    expect(parseHost("app.sanbong.cloud", root)).toEqual({ kind: "app" });
    expect(parseHost("sanbong.cloud", root)).toEqual({ kind: "root" });
    expect(parseHost("www.sanbong.cloud", root)).toEqual({ kind: "unknown" });
    expect(parseHost("evil.com", root)).toEqual({ kind: "unknown" });
    expect(parseHost("SanABC.sanbong.cloud:443", root)).toEqual({ kind: "tenant", slug: "sanabc" });
  });
  it("rejects nested and lookalike hosts", () => {
    expect(parseHost("a.b.sanbong.cloud", root)).toEqual({ kind: "unknown" });
    expect(parseHost("sanabc.sanbong.cloud.evil.com", root)).toEqual({ kind: "unknown" });
    expect(parseHost("-bad.sanbong.cloud", root)).toEqual({ kind: "unknown" });
  });
  it("treats reserved and invalid slugs as unknown, app stays app", () => {
    for (const r of ["api", "admin", "mail", "static", "www"]) {
      expect(parseHost(`${r}.sanbong.cloud`, root)).toEqual({ kind: "unknown" });
    }
    expect(parseHost("a.sanbong.cloud", root)).toEqual({ kind: "unknown" });
    expect(parseHost("app.sanbong.cloud", root)).toEqual({ kind: "app" });
  });
  it("works with a port in the root domain", () => {
    expect(parseHost("sanabc.localhost:3000", "localhost:3000")).toEqual({ kind: "tenant", slug: "sanabc" });
    expect(parseHost("app.localhost:3000", "localhost:3000")).toEqual({ kind: "app" });
    expect(parseHost("localhost:3000", "localhost:3000")).toEqual({ kind: "root" });
  });
});
