import { beforeEach, describe, expect, it } from "vitest";
import { db } from "@/server/db/client";
import { priceRules } from "@/server/db/schema";
import { listSlots } from "@/server/availability";
import { resetDb } from "../helpers/db";
import { insertBooking, makeCourt, makeTenant, makeVenue } from "../helpers/factories";

const all = [0, 1, 2, 3, 4, 5, 6];
const at = (s: string) => new Date(`${s}+07:00`);
const NOW = at("2026-12-01T00:00");
const hhmm = (d: Date) =>
  new Date(d.getTime() + 7 * 3600_000).toISOString().slice(11, 16);

async function setup(withPrice = true) {
  const t = await makeTenant();
  const hours = { open: "06:00", close: "01:00" };
  const v = await makeVenue(t.id, {
    openingHours: { "0": hours, "1": hours, "2": hours, "3": hours, "4": hours, "5": hours, "6": hours },
  });
  const a = await makeCourt(t.id, v.id, { name: "A", sortOrder: 0 });
  const b = await makeCourt(t.id, v.id, { name: "B", sortOrder: 1 });
  if (withPrice) {
    await db.insert(priceRules).values({
      tenantId: t.id, venueId: v.id, courtType: "five", daysOfWeek: all,
      startMinute: 0, endMinute: 1440, pricePerHour: 300000,
    });
  }
  return { t, v, a, b };
}
const starts = (slots: Awaited<ReturnType<typeof listSlots>>, courtId: string) =>
  slots.filter((s) => s.courtId === courtId).map((s) => hhmm(s.start));

describe("listSlots", () => {
  beforeEach(resetDb);

  it("blocks overlapping confirmed bookings per court", async () => {
    const { t, v, a, b } = await setup();
    await insertBooking({ tenantId: t.id, courtId: a.id, period: { start: at("2026-12-07T18:00"), end: at("2026-12-07T19:00") } });
    const slots = await listSlots(t.id, v.id, "2026-12-07", 60, NOW);
    const sa = starts(slots, a.id);
    expect(sa).not.toContain("17:30");
    expect(sa).not.toContain("18:00");
    expect(sa).not.toContain("18:30");
    expect(sa).toContain("17:00");
    expect(sa).toContain("19:00");
    expect(starts(slots, b.id)).toContain("18:00");
    expect(slots[0].courtId).toBe(a.id);
    expect(slots[0].price).toBe(300000);
  });

  it("ignores expired holds, honours live holds", async () => {
    const { t, v, a } = await setup();
    await insertBooking({ tenantId: t.id, courtId: a.id, status: "HOLD", holdExpiresAt: at("2026-11-30T23:00"),
      period: { start: at("2026-12-07T18:00"), end: at("2026-12-07T19:00") } });
    await insertBooking({ tenantId: t.id, courtId: a.id, status: "HOLD", holdExpiresAt: at("2026-12-01T00:10"),
      period: { start: at("2026-12-07T20:00"), end: at("2026-12-07T21:00") } });
    const sa = starts(await listSlots(t.id, v.id, "2026-12-07", 60, NOW), a.id);
    expect(sa).toContain("18:00");
    expect(sa).not.toContain("20:00");
  });

  it("includes slots after midnight in the operating day", async () => {
    const { t, v, a } = await setup();
    const slots = await listSlots(t.id, v.id, "2026-12-05", 60, NOW);
    const s = slots.find((x) => x.courtId === a.id && hhmm(x.start) === "00:00")!;
    expect(s.start.toISOString()).toBe(at("2026-12-06T00:00").toISOString());
    expect(starts(slots, a.id)).not.toContain("00:30"); // would end 01:30 > close
  });

  it("omits slots without a price", async () => {
    const { t, v } = await setup(false);
    expect(await listSlots(t.id, v.id, "2026-12-07", 60, NOW)).toEqual([]);
  });

  it("returns [] for a disallowed duration", async () => {
    const { t, v } = await setup();
    expect(await listSlots(t.id, v.id, "2026-12-07", 45, NOW)).toEqual([]);
  });

  it("omits past slots and inactive courts", async () => {
    const { t, v, a, b } = await setup();
    const { eq } = await import("drizzle-orm");
    const { courts } = await import("@/server/db/schema");
    await db.update(courts).set({ active: false }).where(eq(courts.id, b.id));
    const slots = await listSlots(t.id, v.id, "2026-12-07", 60, at("2026-12-07T10:00"));
    expect(starts(slots, b.id)).toEqual([]);
    expect(starts(slots, a.id)[0]).toBe("10:30");
  });

  it("is tenant-scoped", async () => {
    const { v } = await setup();
    const other = await makeTenant();
    expect(await listSlots(other.id, v.id, "2026-12-07", 60, NOW)).toEqual([]);
  });
});
