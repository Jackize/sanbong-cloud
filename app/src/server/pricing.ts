import type { CourtType, PriceRule } from "@/server/db/schema";
import { localDayOfWeek, localMinuteOfDay } from "@/lib/time";

const MINUTE = 60_000;

/**
 * Price of one minute: precedence courtId > courtType > venue-wide. Among rules of
 * the same precedence that overlap, the highest pricePerHour wins (never undercharge).
 */
function minuteRate(
  rules: PriceRule[],
  court: { id: string; courtType: CourtType },
  at: Date,
): number | null {
  const dow = localDayOfWeek(at);
  const min = localMinuteOfDay(at);
  let best: { rank: number; price: number } | null = null;
  for (const r of rules) {
    if (!r.daysOfWeek.includes(dow) || min < r.startMinute || min >= r.endMinute) continue;
    let rank: number;
    if (r.courtId) {
      if (r.courtId !== court.id) continue;
      rank = 3;
    } else if (r.courtType) {
      if (r.courtType !== court.courtType) continue;
      rank = 2;
    } else rank = 1;
    if (!best || rank > best.rank || (rank === best.rank && r.pricePerHour > best.price)) {
      best = { rank, price: r.pricePerHour };
    }
  }
  return best ? best.price : null;
}

/** Total for [start, end), summed per minute, rounded to the nearest 1.000 ₫. Null if any minute is unpriced. */
export function quotePrice(
  rules: PriceRule[],
  court: { id: string; courtType: CourtType },
  start: Date,
  end: Date,
): number | null {
  let sum = 0; // price-per-hour * minutes
  for (let t = start.getTime(); t < end.getTime(); t += MINUTE) {
    const rate = minuteRate(rules, court, new Date(t));
    if (rate === null) return null;
    sum += rate;
  }
  return Math.round(sum / 60 / 1000) * 1000;
}

export function computeDeposit(
  total: number,
  cfg: { depositType: "percent" | "fixed"; depositValue: number },
): number {
  if (cfg.depositType === "percent") {
    return Math.ceil((total * cfg.depositValue) / 100 / 1000) * 1000;
  }
  return Math.min(cfg.depositValue, total);
}
