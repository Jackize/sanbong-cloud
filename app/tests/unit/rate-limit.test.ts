import { describe, expect, it } from "vitest";
import { clientIp, createRateLimiter } from "@/server/rate-limit";

describe("createRateLimiter", () => {
  it("allows `limit` hits per key inside the window, then refuses", () => {
    const rl = createRateLimiter({ limit: 5, windowMs: 10 * 60_000 });
    const t0 = 1_000_000;
    for (let i = 0; i < 5; i++) expect(rl.hit("1.2.3.4", t0 + i * 1000)).toBe(true);
    expect(rl.hit("1.2.3.4", t0 + 6000)).toBe(false);
    expect(rl.hit("5.6.7.8", t0 + 6000)).toBe(true);
  });

  it("frees capacity as old hits leave the sliding window", () => {
    const rl = createRateLimiter({ limit: 2, windowMs: 60_000 });
    expect(rl.hit("a", 0)).toBe(true);
    expect(rl.hit("a", 30_000)).toBe(true);
    expect(rl.hit("a", 59_999)).toBe(false);
    expect(rl.hit("a", 60_000)).toBe(true); // the hit at 0 expired
    expect(rl.hit("a", 60_001)).toBe(false);
  });

  it("refused attempts do not extend the block", () => {
    const rl = createRateLimiter({ limit: 1, windowMs: 1000 });
    expect(rl.hit("a", 0)).toBe(true);
    for (let t = 100; t < 1000; t += 100) expect(rl.hit("a", t)).toBe(false);
    expect(rl.hit("a", 1000)).toBe(true);
  });

  it("forgets idle keys so memory stays bounded", () => {
    const rl = createRateLimiter({ limit: 1, windowMs: 1000 });
    for (let i = 0; i < 100; i++) rl.hit(`k${i}`, 0);
    expect(rl.size()).toBe(100);
    rl.hit("late", 5000);
    expect(rl.size()).toBe(1);
  });
});

describe("clientIp", () => {
  const h = (o: Record<string, string>) => new Headers(o);
  it("prefers cf-connecting-ip", () => {
    expect(clientIp(h({ "cf-connecting-ip": "9.9.9.9", "x-forwarded-for": "1.1.1.1" }))).toBe("9.9.9.9");
  });
  it("falls back to the first x-forwarded-for hop", () => {
    expect(clientIp(h({ "x-forwarded-for": " 1.1.1.1 , 10.0.0.2" }))).toBe("1.1.1.1");
  });
  it("uses 'unknown' when nothing is present", () => {
    expect(clientIp(h({}))).toBe("unknown");
    expect(clientIp(h({ "x-forwarded-for": "" }))).toBe("unknown");
  });
});
