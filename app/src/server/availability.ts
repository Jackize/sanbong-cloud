import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { db } from "@/server/db/client";
import { bookings, courts, priceRules, venues } from "@/server/db/schema";
import { operatingWindow, type OpDate } from "@/lib/time";
import { quotePrice } from "@/server/pricing";

export type Slot = { courtId: string; start: Date; end: Date; price: number };

const STEP_MS = 30 * 60_000;

/** Bookable slots (all active courts) for a venue's operating day. Scoped by tenant. */
export async function listSlots(
  tenantId: string,
  venueId: string,
  date: OpDate,
  durationMin: number,
  now: Date = new Date(),
): Promise<Slot[]> {
  const [venue] = await db
    .select()
    .from(venues)
    .where(and(eq(venues.id, venueId), eq(venues.tenantId, tenantId)));
  if (!venue || !venue.allowedDurations.includes(durationMin)) return [];
  const window = operatingWindow(venue.openingHours, date);
  if (!window) return [];

  const courtRows = await db
    .select()
    .from(courts)
    .where(and(eq(courts.venueId, venueId), eq(courts.tenantId, tenantId), eq(courts.active, true)))
    .orderBy(asc(courts.sortOrder), asc(courts.name));
  if (courtRows.length === 0) return [];

  const rules = await db
    .select()
    .from(priceRules)
    .where(and(eq(priceRules.venueId, venueId), eq(priceRules.tenantId, tenantId)));

  const windowRange = `[${window.start.toISOString()},${window.end.toISOString()})`;
  const busy = await db
    .select({ courtId: bookings.courtId, period: bookings.period })
    .from(bookings)
    .where(
      and(
        eq(bookings.tenantId, tenantId),
        inArray(bookings.courtId, courtRows.map((c) => c.id)),
        sql`${bookings.period} && ${windowRange}::tstzrange`,
        sql`(${bookings.status} = 'CONFIRMED' or (${bookings.status} = 'HOLD' and ${bookings.holdExpiresAt} > ${now.toISOString()}::timestamptz))`,
      ),
    );

  const durMs = durationMin * 60_000;
  const slots: Slot[] = [];
  for (const court of courtRows) {
    const mine = busy.filter((b) => b.courtId === court.id);
    for (let s = window.start.getTime(); s + durMs <= window.end.getTime(); s += STEP_MS) {
      if (s <= now.getTime()) continue;
      const e = s + durMs;
      if (mine.some((b) => b.period.start.getTime() < e && b.period.end.getTime() > s)) continue;
      const start = new Date(s);
      const end = new Date(e);
      const price = quotePrice(rules, court, start, end);
      if (price === null) continue;
      slots.push({ courtId: court.id, start, end, price });
    }
  }
  return slots;
}
