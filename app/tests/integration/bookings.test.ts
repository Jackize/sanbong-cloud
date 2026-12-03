import { beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { db } from "@/server/db/client";
import { bookings, priceRules, venues } from "@/server/db/schema";
import {
  HoldLimitError,
  InvalidBookingError,
  InvalidTransitionError,
  SlotTakenError,
  createHold,
  createManualBooking,
  listBookingsForDay,
  listOffWindowBookings,
  sweepExpiredHolds,
  transitionBooking,
  updateBooking,
  type CreateHoldInput,
} from "@/server/bookings";
import { computeDeposit } from "@/server/pricing";
import { resetDb } from "../helpers/db";
import { insertBooking, makeCourt, makeTenant, makeVenue } from "../helpers/factories";

const at = (s: string) => new Date(`${s}+07:00`);
const NOW = at("2026-12-01T00:00");
const dep = { depositType: "percent" as const, depositValue: 30 };
const all = [0, 1, 2, 3, 4, 5, 6];

async function setup() {
  const t = await makeTenant();
  const hours = { open: "06:00", close: "01:00" };
  const v = await makeVenue(t.id, {
    openingHours: { "0": hours, "1": hours, "2": hours, "3": hours, "4": hours, "5": hours, "6": hours },
  });
  const court = await makeCourt(t.id, v.id);
  await db.insert(priceRules).values({
    tenantId: t.id, venueId: v.id, courtType: "five", daysOfWeek: all,
    startMinute: 0, endMinute: 1440, pricePerHour: 300000,
  });
  return { t, v, court };
}

const holdInput = (courtId: string, over: Partial<CreateHoldInput> = {}): CreateHoldInput => ({
  courtId,
  start: at("2026-12-07T18:00"),
  durationMin: 60,
  customerName: "An",
  customerPhone: "0901234567",
  deposit: dep,
  ...over,
});

describe("bookings service", () => {
  beforeEach(resetDb);

  it("createHold sets 10 minute expiry and deposit", async () => {
    const { t, court } = await setup();
    const h = await createHold(t.id, holdInput(court.id), NOW);
    expect(h.status).toBe("HOLD");
    expect(h.source).toBe("online");
    expect(h.holdExpiresAt!.getTime() - NOW.getTime()).toBe(600_000);
    expect(h.totalPrice).toBe(300000);
    expect(h.depositAmount).toBe(computeDeposit(300000, dep));
    expect(h.lookupToken).toMatch(/^[A-Za-z0-9_-]{32}$/);
  });

  it("listOffWindowBookings finds active bookings outside the current window or on inactive courts", async () => {
    const { t, v, court } = await setup(); // open 06:00–01:00 every day
    const off = await makeCourt(t.id, v.id, { name: "Sân tắt", active: false });
    const mk = (a: string, b: string, over: Record<string, unknown> = {}) =>
      insertBooking({ tenantId: t.id, courtId: court.id, period: { start: at(a), end: at(b) }, ...over });
    const early = await mk("2026-12-07T04:00", "2026-12-07T05:00"); // before opening
    const straddle = await mk("2026-12-07T05:30", "2026-12-07T06:30"); // partly outside
    const inside = await mk("2026-12-07T18:00", "2026-12-07T19:00");
    const onOff = await mk("2026-12-07T19:00", "2026-12-07T20:00", { courtId: off.id, status: "HOLD", holdExpiresAt: at("2026-12-07T19:10") });
    const attention = await mk("2026-12-07T03:00", "2026-12-07T04:00", { status: "NEEDS_ATTENTION", source: "online" });
    await mk("2026-12-07T02:00", "2026-12-07T03:00", { status: "CANCELLED" });
    await mk("2026-12-07T02:00", "2026-12-07T03:00", { status: "EXPIRED" });
    await mk("2026-12-07T00:00", "2026-12-07T01:00"); // inside 12-06's window: shown on 12-06
    const otherVenue = await makeVenue(t.id);
    const otherCourt = await makeCourt(t.id, otherVenue.id);
    await insertBooking({ tenantId: t.id, courtId: otherCourt.id, period: { start: at("2026-12-07T04:00"), end: at("2026-12-07T05:00") } });

    const ids = async (d: string, venueId = v.id, tenantId = t.id) =>
      (await listOffWindowBookings(tenantId, venueId, d)).map((b) => b.id);
    expect(await ids("2026-12-07")).toEqual([attention.id, early.id, straddle.id, onOff.id]);
    expect(await ids("2026-12-07")).not.toContain(inside.id);

    // Closed day: every active booking of that calendar day is listed.
    await db.update(venues).set({ openingHours: { ...v.openingHours, "1": null } }).where(eq(venues.id, v.id));
    expect(await ids("2026-12-07")).toEqual([attention.id, early.id, straddle.id, inside.id, onOff.id]);

    const other = await makeTenant();
    expect(await ids("2026-12-07", v.id, other.id)).toEqual([]);
  });

  it("concurrent holds on same slot: exactly one wins", async () => {
    const { t, court } = await setup();
    const results = await Promise.allSettled(
      Array.from({ length: 10 }, () => createHold(t.id, holdInput(court.id), NOW)),
    );
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const rejected = results.filter((r): r is PromiseRejectedResult => r.status === "rejected");
    expect(rejected).toHaveLength(9);
    for (const r of rejected) expect(r.reason).toBeInstanceOf(SlotTakenError);
  });

  it("concurrent holds with distinct phones race on the constraint: exactly one wins", async () => {
    const { t, court } = await setup();
    const results = await Promise.allSettled(
      Array.from({ length: 10 }, (_, i) =>
        createHold(t.id, holdInput(court.id, { customerPhone: `09000000${String(i).padStart(2, "0")}` }), NOW),
      ),
    );
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const rejected = results.filter((r): r is PromiseRejectedResult => r.status === "rejected");
    expect(rejected).toHaveLength(9);
    for (const r of rejected) expect(r.reason).toBeInstanceOf(SlotTakenError);
  });

  it("listBookingsForDay uses the operating day window", async () => {
    const { t, v, court } = await setup();
    const mk = (a: string, b: string) =>
      insertBooking({ tenantId: t.id, courtId: court.id, period: { start: at(a), end: at(b) } });
    const prevLate = await mk("2026-12-07T00:00", "2026-12-07T01:00"); // belongs to 12-06
    const evening = await mk("2026-12-07T18:00", "2026-12-07T19:00");
    const lateNight = await mk("2026-12-08T00:00", "2026-12-08T01:00"); // belongs to 12-07
    const ids = async (d: string) => (await listBookingsForDay(t.id, v.id, d)).map((b) => b.id);
    expect(await ids("2026-12-07")).toEqual([evening.id, lateNight.id]);
    expect(await ids("2026-12-06")).toEqual([prevLate.id]);
  });

  it("updateBooking of only the note ignores later venue duration changes", async () => {
    const { t, v, court } = await setup();
    const m = await createManualBooking(t.id, "u1", {
      courtId: court.id, start: at("2026-12-07T18:00"), durationMin: 60,
      customerName: "B", customerPhone: "0922222222", source: "phone",
    });
    await db.update(venues).set({ allowedDurations: [90, 120] }).where(eq(venues.id, v.id));
    const u = await updateBooking(t.id, m.id, { note: "ghi chú" });
    expect(u.note).toBe("ghi chú");
    expect(u.period).toEqual(m.period);
    await expect(updateBooking(t.id, m.id, { durationMin: 60 })).rejects.toThrow("Độ dài không hợp lệ");
  });

  it("expired hold is released inline", async () => {
    const { t, court } = await setup();
    const old = await createHold(t.id, holdInput(court.id), NOW);
    const later = new Date(NOW.getTime() + 11 * 60_000);
    const fresh = await createHold(t.id, holdInput(court.id, { customerPhone: "0911111111" }), later);
    expect(fresh.status).toBe("HOLD");
    const [row] = await db.select().from(bookings).where(eq(bookings.id, old.id));
    expect(row.status).toBe("EXPIRED");
  });

  it("third active hold for same phone is rejected", async () => {
    const { t, court } = await setup();
    await createHold(t.id, holdInput(court.id, { start: at("2026-12-07T18:00") }), NOW);
    await createHold(t.id, holdInput(court.id, { start: at("2026-12-07T20:00"), customerPhone: "+84901234567" }), NOW);
    await expect(
      createHold(t.id, holdInput(court.id, { start: at("2026-12-07T22:00") }), NOW),
    ).rejects.toBeInstanceOf(HoldLimitError);
  });

  it("rejects start outside opening hours", async () => {
    const { t, court } = await setup();
    await expect(
      createHold(t.id, holdInput(court.id, { start: at("2026-12-07T04:00") }), NOW),
    ).rejects.toThrow(InvalidBookingError);
    await expect(
      createHold(t.id, holdInput(court.id, { start: at("2026-12-07T00:30"), durationMin: 60 }), NOW),
    ).rejects.toThrow("Ngoài giờ mở cửa");
  });

  it("accepts a start after midnight within the previous day's window", async () => {
    const { t, court } = await setup();
    const h = await createHold(t.id, holdInput(court.id, { start: at("2026-12-08T00:00") }), NOW);
    expect(h.status).toBe("HOLD");
  });

  it("rejects non-30-minute start", async () => {
    const { t, court } = await setup();
    await expect(
      createHold(t.id, holdInput(court.id, { start: at("2026-12-07T18:10") }), NOW),
    ).rejects.toThrow("Giờ bắt đầu phải theo bước 30 phút");
  });

  it("rejects past start", async () => {
    const { t, court } = await setup();
    await expect(
      createHold(t.id, holdInput(court.id, { start: at("2026-12-07T18:00") }), at("2026-12-07T19:00")),
    ).rejects.toThrow("Không thể đặt giờ đã qua");
  });

  it("manual booking over an online hold fails", async () => {
    const { t, court } = await setup();
    await createHold(t.id, holdInput(court.id), new Date()); // manual path uses real time
    await expect(
      createManualBooking(t.id, "u1", {
        courtId: court.id, start: at("2026-12-07T18:00"), durationMin: 60,
        customerName: "B", customerPhone: "0922222222", source: "phone",
      }),
    ).rejects.toBeInstanceOf(SlotTakenError);
  });

  it("manual booking is confirmed without deposit; block needs no contact", async () => {
    const { t, court } = await setup();
    const m = await createManualBooking(t.id, "u1", {
      courtId: court.id, start: at("2026-12-07T18:00"), durationMin: 60,
      customerName: "B", customerPhone: "0922222222", source: "walk_in",
    });
    expect([m.status, m.depositAmount, m.totalPrice]).toEqual(["CONFIRMED", 0, 300000]);
    const b = await createManualBooking(t.id, "u1", {
      courtId: court.id, start: at("2026-12-07T20:00"), durationMin: 60, source: "block",
    });
    expect([b.customerName, b.customerPhone, b.totalPrice]).toEqual(["", "", 0]);
  });

  it("updateBooking into an occupied slot throws SlotTakenError and leaves the booking unchanged", async () => {
    const { t, court } = await setup();
    const mk = (h: string) =>
      createManualBooking(t.id, "u1", {
        courtId: court.id, start: at(`2026-12-07T${h}`), durationMin: 60,
        customerName: "B", customerPhone: "0922222222", source: "phone",
      });
    await mk("18:00");
    const other = await mk("20:00");
    await expect(
      updateBooking(t.id, other.id, { start: at("2026-12-07T18:30"), customerName: "Đổi" }),
    ).rejects.toBeInstanceOf(SlotTakenError);
    const [row] = await db.select().from(bookings).where(eq(bookings.id, other.id));
    expect(row.period).toEqual(other.period);
    expect(row.customerName).toBe("B");
  });

  it("transition CONFIRMED→NO_SHOW ok; COMPLETED→CANCELLED throws InvalidTransitionError", async () => {
    const { t, court } = await setup();
    const a = await insertBooking({ tenantId: t.id, courtId: court.id, period: { start: at("2026-12-07T18:00"), end: at("2026-12-07T19:00") } });
    expect((await transitionBooking(t.id, a.id, "NO_SHOW")).status).toBe("NO_SHOW");
    const b = await insertBooking({ tenantId: t.id, courtId: court.id, period: { start: at("2026-12-07T20:00"), end: at("2026-12-07T21:00") } });
    await transitionBooking(t.id, b.id, "COMPLETED");
    await expect(transitionBooking(t.id, b.id, "CANCELLED")).rejects.toBeInstanceOf(InvalidTransitionError);
  });

  it("NEEDS_ATTENTION→CONFIRMED clears reason and throws SlotTakenError if slot taken", async () => {
    const { t, court } = await setup();
    const p = { start: at("2026-12-07T18:00"), end: at("2026-12-07T19:00") };
    const na = await insertBooking({ tenantId: t.id, courtId: court.id, period: p, status: "NEEDS_ATTENTION", attentionReason: "amount_mismatch" });
    const ok = await transitionBooking(t.id, na.id, "CONFIRMED");
    expect([ok.status, ok.attentionReason]).toEqual(["CONFIRMED", null]);
    const na2 = await insertBooking({ tenantId: t.id, courtId: court.id, period: p, status: "NEEDS_ATTENTION", attentionReason: "late_payment_slot_taken" });
    await expect(transitionBooking(t.id, na2.id, "CONFIRMED")).rejects.toBeInstanceOf(SlotTakenError);
  });

  it("tenant isolation", async () => {
    const { t, court } = await setup();
    const other = await makeTenant();
    const a = await insertBooking({ tenantId: t.id, courtId: court.id, period: { start: at("2026-12-07T18:00"), end: at("2026-12-07T19:00") } });
    await expect(updateBooking(other.id, a.id, { customerName: "X" })).rejects.toThrow("Không tìm thấy đơn");
    await expect(transitionBooking(other.id, a.id, "CANCELLED")).rejects.toThrow("Không tìm thấy đơn");
  });

  it("sweepExpiredHolds returns count and flips status", async () => {
    const { t, court } = await setup();
    const h = await createHold(t.id, holdInput(court.id), NOW);
    expect(await sweepExpiredHolds(NOW)).toBe(0);
    expect(await sweepExpiredHolds(new Date(NOW.getTime() + 11 * 60_000))).toBe(1);
    const [row] = await db.select().from(bookings).where(eq(bookings.id, h.id));
    expect(row.status).toBe("EXPIRED");
  });
});
