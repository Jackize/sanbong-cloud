import { describe, expect, it } from "vitest";
import {
  addOpDays, currentOperatingDate, formatLocalDay, formatLocalTime, localDayOfWeek, localMinuteOfDay, operatingWindow, todayOpDate,
} from "@/lib/time";
import { maskPhone, normalizeVnPhone } from "@/lib/phone";
import { formatVnd } from "@/lib/money";
import type { OpeningHours } from "@/server/db/schema";

const hours: OpeningHours = {
  "0": { open: "06:00", close: "23:00" }, "1": { open: "06:00", close: "23:00" },
  "2": null, "3": { open: "06:00", close: "23:00" }, "4": { open: "06:00", close: "23:00" },
  "5": { open: "06:00", close: "23:00" }, "6": { open: "06:00", close: "01:00" },
};

describe("time", () => {
  it("builds a window that crosses midnight", () => {
    const w = operatingWindow(hours, "2026-12-05")!;
    expect(w.start.toISOString()).toBe(new Date("2026-12-05T06:00:00+07:00").toISOString());
    expect(w.end.toISOString()).toBe(new Date("2026-12-06T01:00:00+07:00").toISOString());
  });
  it("returns null on a closed day", () => {
    expect(operatingWindow(hours, "2026-12-08")).toBeNull(); // Tuesday
  });
  it("local helpers use +07:00", () => {
    const d = new Date("2026-12-05T17:30:00Z"); // 00:30 Sunday local
    expect(localMinuteOfDay(d)).toBe(30);
    expect(localDayOfWeek(d)).toBe(0);
    expect(formatLocalTime(d)).toBe("00:30");
    expect(todayOpDate(d)).toBe("2026-12-06");
  });
});

describe("phone", () => {
  it("normalizes", () => {
    expect(normalizeVnPhone("+84 912.345.678")).toBe("0912345678");
    expect(normalizeVnPhone("84912345678")).toBe("0912345678");
    expect(normalizeVnPhone("12345")).toBeNull();
  });
  it("masks", () => {
    expect(maskPhone("0912345678")).toBe("09******78");
  });
});

describe("money", () => {
  it("formats VND", () => {
    expect(formatVnd(400000)).toBe("400.000 ₫");
  });
});

describe("operating date", () => {
  it("adds days across month ends", () => {
    expect(addOpDays("2026-12-30", 3)).toBe("2027-01-02");
  });
  it("formats a day label", () => {
    expect(formatLocalDay(new Date("2026-12-03T12:00:00+07:00"))).toBe("T5 03/12/2026");
  });
  it("is today during opening hours and yesterday after midnight on a cross-midnight day", () => {
    // 2026-12-05 is a Saturday (6): 06:00-01:00 next day
    expect(currentOperatingDate(hours, new Date("2026-12-05T10:00:00+07:00"))).toBe("2026-12-05");
    expect(currentOperatingDate(hours, new Date("2026-12-06T00:30:00+07:00"))).toBe("2026-12-05");
    // closed in the early morning: falls back to today
    expect(currentOperatingDate(hours, new Date("2026-12-03T03:00:00+07:00"))).toBe("2026-12-03");
  });
});
