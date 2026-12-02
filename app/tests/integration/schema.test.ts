import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { db } from "@/server/db/client";
import { bookings } from "@/server/db/schema";
import { pool, resetDb } from "../helpers/db";
import { insertBooking, makeCourt, makeTenant, makeVenue } from "../helpers/factories";

afterAll(() => pool.end());

// 2026-12-02 in UTC+07:00
const at = (h: number, m = 0) => new Date(Date.UTC(2026, 11, 2, h - 7, m));
const period = (h1: number, m1: number, h2: number, m2: number) => ({
  start: at(h1, m1),
  end: at(h2, m2),
});

let tenantId: string;
let courtId: string;
let court2Id: string;

beforeEach(async () => {
  await resetDb();
  const t = await makeTenant();
  const v = await makeVenue(t.id);
  tenantId = t.id;
  courtId = (await makeCourt(t.id, v.id)).id;
  court2Id = (await makeCourt(t.id, v.id, { name: "Sân 2" })).id;
});

const book = (p: ReturnType<typeof period>, extra = {}) =>
  insertBooking({ tenantId, courtId, period: p, ...extra });

async function codeOf(p: Promise<unknown>) {
  try {
    await p;
  } catch (e) {
    const err = e as { code?: string; cause?: { code?: string } };
    return err.code ?? err.cause?.code;
  }
  return undefined;
}

describe("bookings no-overlap constraint", () => {
  it("rejects overlapping active bookings on same court", async () => {
    await book(period(18, 0, 19, 0), { status: "CONFIRMED" });
    const code = await codeOf(book(period(18, 30, 19, 30), { status: "HOLD" }));
    expect(code).toBe("23P01");
  });

  it("allows adjacent bookings", async () => {
    await book(period(18, 0, 19, 0));
    await expect(book(period(19, 0, 20, 0))).resolves.toBeTruthy();
  });

  it.each(["CANCELLED", "EXPIRED", "NEEDS_ATTENTION"] as const)(
    "ignores inactive status %s",
    async (status) => {
      await book(period(18, 0, 19, 0), { status });
      await expect(book(period(18, 0, 19, 0), { status: "CONFIRMED" })).resolves.toBeTruthy();
    },
  );

  it("allows same time on different courts", async () => {
    await book(period(18, 0, 19, 0));
    await expect(
      insertBooking({ tenantId, courtId: court2Id, period: period(18, 0, 19, 0) }),
    ).resolves.toBeTruthy();
  });

  it("rejects activating a booking into an occupied slot", async () => {
    await book(period(18, 0, 19, 0), { status: "CONFIRMED" });
    const expired = await book(period(18, 0, 19, 0), { status: "EXPIRED" });
    const code = await codeOf(
      db.update(bookings).set({ status: "CONFIRMED" }).where(eq(bookings.id, expired.id)),
    );
    expect(code).toBe("23P01");
  });

  it("round-trips period as Dates and enforces half-open bounds", async () => {
    const b = await book(period(18, 0, 19, 0));
    expect(b.period.start.getTime()).toBe(at(18).getTime());
    expect(b.period.end.getTime()).toBe(at(19).getTime());
    const bad = await codeOf(
      pool.query(
        `insert into bookings (tenant_id, court_id, period, customer_name, customer_phone, total_price, source, status, lookup_token)
         values ($1, $2, tstzrange($3, $4, '(]'), 'x', '0', 1, 'phone', 'CONFIRMED', 'tok-bounds')`,
        [tenantId, courtId, at(20), at(21)],
      ),
    );
    expect(bad).toBe("23514");
  });
});
