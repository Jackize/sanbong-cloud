import { describe, expect, it } from "vitest";
import { computeDeposit, quotePrice } from "@/server/pricing";
import type { PriceRule } from "@/server/db/schema";

const all = [0, 1, 2, 3, 4, 5, 6];
let n = 0;
function rule(p: Partial<PriceRule>): PriceRule {
  return {
    id: `r${n++}`, tenantId: "t", venueId: "v", courtType: null, courtId: null,
    daysOfWeek: all, startMinute: 0, endMinute: 1440, pricePerHour: 0, ...p,
  };
}
const court = { id: "c1", courtType: "five" as const };
const at = (s: string) => new Date(`${s}+07:00`);

describe("quotePrice", () => {
  const base = [
    rule({ courtType: "five", startMinute: 360, endMinute: 1020, pricePerHour: 300000 }),
    rule({ courtType: "five", startMinute: 1020, endMinute: 1440, pricePerHour: 400000 }),
  ];
  it("prorates across rule boundary", () => {
    expect(quotePrice(base, court, at("2026-12-07T16:30"), at("2026-12-07T17:30"))).toBe(350000);
  });
  it("court rule overrides type rule", () => {
    const rules = [...base, rule({ courtId: "c1", startMinute: 360, endMinute: 1440, pricePerHour: 500000 })];
    expect(quotePrice(rules, court, at("2026-12-07T18:00"), at("2026-12-07T19:00"))).toBe(500000);
  });
  it("uses the weekday of each minute across midnight", () => {
    const rules = [
      rule({ courtType: "five", daysOfWeek: [6], startMinute: 1380, endMinute: 1440, pricePerHour: 400000 }),
      rule({ courtType: "five", daysOfWeek: [0], startMinute: 0, endMinute: 60, pricePerHour: 600000 }),
    ];
    // Saturday 23:30-00:30 => 30' @400k + 30' @600k
    expect(quotePrice(rules, court, at("2026-12-05T23:30"), at("2026-12-06T00:30"))).toBe(500000);
  });
  it("returns null when any minute has no rule", () => {
    expect(quotePrice(base, court, at("2026-12-07T05:30"), at("2026-12-07T06:30"))).toBeNull();
  });
  it("same-precedence overlap takes the highest price", () => {
    const rules = [...base, rule({ courtType: "five", startMinute: 360, endMinute: 1020, pricePerHour: 350000 })];
    expect(quotePrice(rules, court, at("2026-12-07T08:00"), at("2026-12-07T09:00"))).toBe(350000);
  });
  it("venue-wide rule is the lowest precedence", () => {
    const rules = [rule({ pricePerHour: 100000 }), ...base];
    expect(quotePrice(rules, court, at("2026-12-07T08:00"), at("2026-12-07T09:00"))).toBe(300000);
    expect(quotePrice(rules, { id: "x", courtType: "seven" }, at("2026-12-07T08:00"), at("2026-12-07T09:00"))).toBe(100000);
  });
});

describe("computeDeposit", () => {
  it("percent rounds up to 1000", () => {
    expect(computeDeposit(350000, { depositType: "percent", depositValue: 30 })).toBe(105000);
    expect(computeDeposit(333000, { depositType: "percent", depositValue: 30 })).toBe(100000);
  });
  it("fixed is capped at total", () => {
    expect(computeDeposit(200000, { depositType: "fixed", depositValue: 300000 })).toBe(200000);
  });
});
