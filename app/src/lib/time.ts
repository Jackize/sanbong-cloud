import type { OpeningHours } from "@/server/db/schema";

/** Fixed Asia/Ho_Chi_Minh offset (UTC+07:00, no DST). */
const OFFSET_MS = 7 * 60 * 60 * 1000;
const DAY_MIN = 1440;

export type OpDate = string; // "YYYY-MM-DD", the operating day in +07:00

const shifted = (d: Date) => new Date(d.getTime() + OFFSET_MS);

export function localMinuteOfDay(d: Date): number {
  const s = shifted(d);
  return s.getUTCHours() * 60 + s.getUTCMinutes();
}

/** 0 = Sunday … 6 = Saturday, in local time. */
export function localDayOfWeek(d: Date): number {
  return shifted(d).getUTCDay();
}

export function todayOpDate(now: Date = new Date()): OpDate {
  return shifted(now).toISOString().slice(0, 10);
}

export function formatLocalTime(d: Date): string {
  const m = localMinuteOfDay(d);
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
}

function toMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
}

/** Start of the given local date at 00:00 +07:00 as a UTC instant. */
function dayStart(date: OpDate): Date {
  return new Date(`${date}T00:00:00+07:00`);
}

/** The operating window of an operating day; `close <= open` means it ends the next day. */
export function operatingWindow(
  hours: OpeningHours,
  date: OpDate,
): { start: Date; end: Date } | null {
  const base = dayStart(date);
  const dow = String(shifted(base).getUTCDay()) as keyof OpeningHours;
  const h = hours[dow];
  if (!h) return null;
  const open = toMinutes(h.open);
  let close = toMinutes(h.close);
  if (close <= open) close += DAY_MIN;
  return {
    start: new Date(base.getTime() + open * 60_000),
    end: new Date(base.getTime() + close * 60_000),
  };
}

/** `date` shifted by `n` calendar days. */
export function addOpDays(date: OpDate, n: number): OpDate {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/**
 * The operating day a customer is "in" right now: the day whose operating window
 * contains `now` (yesterday's for a cross-midnight venue after midnight), else today.
 */
export function currentOperatingDate(hours: OpeningHours, now: Date = new Date()): OpDate {
  const today = todayOpDate(now);
  for (const d of [today, addOpDays(today, -1)]) {
    const w = operatingWindow(hours, d);
    if (w && now >= w.start && now < w.end) return d;
  }
  return today;
}

const WEEKDAYS = ["CN", "T2", "T3", "T4", "T5", "T6", "T7"];

/** "T4 03/12/2026" in +07:00. */
export function formatLocalDay(d: Date, withYear = true): string {
  const s = shifted(d).toISOString();
  const dm = `${s.slice(8, 10)}/${s.slice(5, 7)}`;
  return `${WEEKDAYS[localDayOfWeek(d)]} ${dm}${withYear ? `/${s.slice(0, 4)}` : ""}`;
}
