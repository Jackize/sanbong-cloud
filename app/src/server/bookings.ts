import { randomBytes } from "node:crypto";
import { and, asc, eq, inArray, ne, sql } from "drizzle-orm";
import { db } from "@/server/db/client";
import {
  bookings,
  courts,
  priceRules,
  tenants,
  venues,
  type Booking,
  type Court,
  type Tenant,
  type Venue,
} from "@/server/db/schema";
import { normalizeVnPhone } from "@/lib/phone";
import { addOpDays, operatingWindow, todayOpDate, type OpDate } from "@/lib/time";
import { computeDeposit, quotePrice } from "@/server/pricing";

export class SlotTakenError extends Error {
  constructor() {
    super("Khung giờ này đã có người đặt");
    this.name = "SlotTakenError";
  }
}
export class HoldLimitError extends Error {
  constructor() {
    super("Số điện thoại này đang giữ quá nhiều chỗ");
    this.name = "HoldLimitError";
  }
}
export class InvalidBookingError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InvalidBookingError";
  }
}
export class InvalidTransitionError extends Error {
  constructor(message = "Không thể chuyển trạng thái đơn này") {
    super(message);
    this.name = "InvalidTransitionError";
  }
}

export type CreateHoldInput = {
  courtId: string;
  start: Date;
  durationMin: number;
  customerName: string;
  customerPhone: string;
  deposit: { depositType: "percent" | "fixed"; depositValue: number };
};
export type BookingWithCourt = Booking & { court: Court };

const HOLD_MS = 10 * 60_000;
const STEP_MS = 30 * 60_000;
const MAX_ACTIVE_HOLDS = 2;

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

function pgCode(err: unknown): string | undefined {
  const e = err as { code?: string; cause?: { code?: string } };
  return e?.code ?? e?.cause?.code;
}

const rangeOf = (start: Date, end: Date) => `[${start.toISOString()},${end.toISOString()})`;

async function loadCourt(tx: Tx, tenantId: string, courtId: string) {
  const [row] = await tx
    .select({ court: courts, venue: venues })
    .from(courts)
    .innerJoin(venues, eq(venues.id, courts.venueId))
    .where(and(eq(courts.id, courtId), eq(courts.tenantId, tenantId)));
  if (!row) throw new InvalidBookingError("Không tìm thấy sân");
  return row;
}

function checkSlot(venue: Venue, start: Date, durationMin: number): Date {
  if (!venue.allowedDurations.includes(durationMin)) {
    throw new InvalidBookingError("Độ dài không hợp lệ");
  }
  if (start.getTime() % STEP_MS !== 0) {
    throw new InvalidBookingError("Giờ bắt đầu phải theo bước 30 phút");
  }
  const end = new Date(start.getTime() + durationMin * 60_000);
  // The start may belong to the previous operating day (e.g. 00:30 in a window closing at 01:00).
  const startDay = todayOpDate(start);
  const prevDay = todayOpDate(new Date(start.getTime() - 24 * 3600_000));
  const fits = [startDay, prevDay].some((d) => {
    const w = operatingWindow(venue.openingHours, d);
    return w && start >= w.start && end <= w.end;
  });
  if (!fits) throw new InvalidBookingError("Ngoài giờ mở cửa");
  return end;
}

async function quote(tx: Tx, tenantId: string, court: Court, start: Date, end: Date) {
  const rules = await tx
    .select()
    .from(priceRules)
    .where(and(eq(priceRules.venueId, court.venueId), eq(priceRules.tenantId, tenantId)));
  return quotePrice(rules, court, start, end);
}

async function releaseExpiredHolds(
  tx: Tx,
  courtId: string,
  start: Date,
  end: Date,
  now: Date,
  exceptId?: string,
) {
  await tx
    .update(bookings)
    .set({ status: "EXPIRED" })
    .where(
      and(
        eq(bookings.courtId, courtId),
        eq(bookings.status, "HOLD"),
        sql`${bookings.holdExpiresAt} < ${now.toISOString()}::timestamptz`,
        sql`${bookings.period} && ${rangeOf(start, end)}::tstzrange`,
        exceptId ? ne(bookings.id, exceptId) : undefined,
      ),
    );
}

async function guarded<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (err) {
    if (pgCode(err) === "23P01") throw new SlotTakenError();
    throw err;
  }
}

function newToken() {
  return randomBytes(24).toString("base64url");
}

export async function createHold(
  tenantId: string,
  input: CreateHoldInput,
  now: Date = new Date(),
): Promise<Booking> {
  const phone = normalizeVnPhone(input.customerPhone);
  if (!phone) throw new InvalidBookingError("Số điện thoại không hợp lệ");
  const name = input.customerName.trim();
  if (name.length < 1 || name.length > 80) {
    throw new InvalidBookingError("Tên phải từ 1 đến 80 ký tự");
  }
  return guarded(() =>
    db.transaction(async (tx) => {
      const { court, venue } = await loadCourt(tx, tenantId, input.courtId);
      if (!court.active) throw new InvalidBookingError("Sân không hoạt động");
      const end = checkSlot(venue, input.start, input.durationMin);
      if (input.start.getTime() <= now.getTime()) {
        throw new InvalidBookingError("Không thể đặt giờ đã qua");
      }
      const total = await quote(tx, tenantId, court, input.start, end);
      if (total === null) throw new InvalidBookingError("Khung giờ này chưa có giá");

      await tx.execute(
        sql`select pg_advisory_xact_lock(hashtext(${tenantId + ":" + phone}))`,
      );
      await releaseExpiredHolds(tx, court.id, input.start, end, now);

      const active = await tx
        .select({ n: sql<number>`count(*)::int` })
        .from(bookings)
        .where(
          and(
            eq(bookings.tenantId, tenantId),
            eq(bookings.customerPhone, phone),
            eq(bookings.status, "HOLD"),
            sql`${bookings.holdExpiresAt} > ${now.toISOString()}::timestamptz`,
          ),
        );
      if (active[0].n >= MAX_ACTIVE_HOLDS) throw new HoldLimitError();

      const [row] = await tx
        .insert(bookings)
        .values({
          tenantId,
          courtId: court.id,
          period: { start: input.start, end },
          customerName: name,
          customerPhone: phone,
          totalPrice: total,
          depositAmount: computeDeposit(total, input.deposit),
          source: "online",
          status: "HOLD",
          holdExpiresAt: new Date(now.getTime() + HOLD_MS),
          lookupToken: newToken(),
        })
        .returning();
      return row;
    }),
  );
}

type ManualInput = {
  courtId: string;
  start: Date;
  durationMin: number;
  customerName?: string;
  customerPhone?: string;
  source: "phone" | "walk_in" | "block";
  totalPrice?: number;
  note?: string;
};

function cleanContact(source: string, name?: string, phone?: string) {
  const n = (name ?? "").trim();
  const rawPhone = (phone ?? "").trim();
  if (source === "block") {
    const p = rawPhone ? normalizeVnPhone(rawPhone) : "";
    if (p === null) throw new InvalidBookingError("Số điện thoại không hợp lệ");
    return { name: n, phone: p };
  }
  const p = normalizeVnPhone(rawPhone);
  if (!p) throw new InvalidBookingError("Số điện thoại không hợp lệ");
  if (n.length < 1 || n.length > 80) throw new InvalidBookingError("Tên phải từ 1 đến 80 ký tự");
  return { name: n, phone: p };
}

export async function createManualBooking(
  tenantId: string,
  userId: string,
  input: ManualInput,
): Promise<Booking> {
  const { name, phone } = cleanContact(input.source, input.customerName, input.customerPhone);
  return guarded(() =>
    db.transaction(async (tx) => {
      const { court, venue } = await loadCourt(tx, tenantId, input.courtId);
      const end = checkSlot(venue, input.start, input.durationMin);
      let total = input.totalPrice;
      if (total === undefined) {
        total =
          input.source === "block" ? 0 : ((await quote(tx, tenantId, court, input.start, end)) ?? 0);
      }
      await releaseExpiredHolds(tx, court.id, input.start, end, new Date());
      const [row] = await tx
        .insert(bookings)
        .values({
          tenantId,
          courtId: court.id,
          period: { start: input.start, end },
          customerName: name,
          customerPhone: phone,
          totalPrice: total,
          depositAmount: 0,
          source: input.source,
          status: "CONFIRMED",
          lookupToken: newToken(),
          note: input.note,
          createdByUserId: userId,
        })
        .returning();
      return row;
    }),
  );
}

export async function updateBooking(
  tenantId: string,
  bookingId: string,
  patch: {
    courtId?: string;
    start?: Date;
    durationMin?: number;
    customerName?: string;
    customerPhone?: string;
    totalPrice?: number;
    note?: string;
  },
): Promise<Booking> {
  return guarded(() =>
    db.transaction(async (tx) => {
      const [cur] = await tx
        .select()
        .from(bookings)
        .where(and(eq(bookings.id, bookingId), eq(bookings.tenantId, tenantId)))
        .for("update");
      if (!cur) throw new InvalidBookingError("Không tìm thấy đơn");

      const courtId = patch.courtId ?? cur.courtId;
      const start = patch.start ?? cur.period.start;
      const durationMin =
        patch.durationMin ?? Math.round((cur.period.end.getTime() - cur.period.start.getTime()) / 60_000);
      const slotChanged =
        patch.courtId !== undefined || patch.start !== undefined || patch.durationMin !== undefined;
      let end = cur.period.end;
      if (slotChanged) {
        const { venue } = await loadCourt(tx, tenantId, courtId);
        end = checkSlot(venue, start, durationMin);
      }

      const contact = cleanContact(
        cur.source,
        patch.customerName ?? cur.customerName,
        patch.customerPhone ?? cur.customerPhone,
      );
      if (slotChanged) await releaseExpiredHolds(tx, courtId, start, end, new Date(), cur.id);

      const [row] = await tx
        .update(bookings)
        .set({
          courtId,
          period: { start, end },
          customerName: contact.name,
          customerPhone: contact.phone,
          ...(patch.totalPrice !== undefined ? { totalPrice: patch.totalPrice } : {}),
          ...(patch.note !== undefined ? { note: patch.note } : {}),
        })
        .where(eq(bookings.id, cur.id))
        .returning();
      return row;
    }),
  );
}

const TRANSITIONS: Record<string, string[]> = {
  CONFIRMED: ["CANCELLED", "COMPLETED", "NO_SHOW"],
  HOLD: ["CANCELLED"],
  NEEDS_ATTENTION: ["CANCELLED", "CONFIRMED"],
};

export async function transitionBooking(
  tenantId: string,
  bookingId: string,
  to: "CANCELLED" | "COMPLETED" | "NO_SHOW" | "CONFIRMED",
): Promise<Booking> {
  return guarded(() =>
    db.transaction(async (tx) => {
      const [cur] = await tx
        .select()
        .from(bookings)
        .where(and(eq(bookings.id, bookingId), eq(bookings.tenantId, tenantId)))
        .for("update");
      if (!cur) throw new InvalidBookingError("Không tìm thấy đơn");
      if (!TRANSITIONS[cur.status]?.includes(to)) throw new InvalidTransitionError();
      if (to === "CONFIRMED") {
        await releaseExpiredHolds(tx, cur.courtId, cur.period.start, cur.period.end, new Date(), cur.id);
      }
      const [row] = await tx
        .update(bookings)
        .set({
          status: to,
          ...(to === "CONFIRMED" ? { attentionReason: null, holdExpiresAt: null } : {}),
        })
        .where(eq(bookings.id, cur.id))
        .returning();
      return row;
    }),
  );
}

export async function sweepExpiredHolds(now: Date = new Date()): Promise<number> {
  const rows = await db
    .update(bookings)
    .set({ status: "EXPIRED" })
    .where(
      and(
        eq(bookings.status, "HOLD"),
        sql`${bookings.holdExpiresAt} < ${now.toISOString()}::timestamptz`,
      ),
    )
    .returning({ id: bookings.id });
  return rows.length;
}

export async function listBookingsForDay(
  tenantId: string,
  venueId: string,
  date: OpDate,
): Promise<BookingWithCourt[]> {
  const [venue] = await db
    .select()
    .from(venues)
    .where(and(eq(venues.id, venueId), eq(venues.tenantId, tenantId)));
  if (!venue) return [];
  // OpDate is the operating day: use its operating window, else the calendar day if closed.
  const win = operatingWindow(venue.openingHours, date);
  const dayStart = win?.start ?? new Date(`${date}T00:00:00+07:00`);
  const dayEnd = win?.end ?? new Date(dayStart.getTime() + 24 * 3600_000);
  const rows = await db
    .select({ booking: bookings, court: courts })
    .from(bookings)
    .innerJoin(courts, eq(courts.id, bookings.courtId))
    .where(
      and(
        eq(bookings.tenantId, tenantId),
        eq(courts.venueId, venueId),
        ne(bookings.status, "EXPIRED"),
        sql`${bookings.period} && ${rangeOf(dayStart, dayEnd)}::tstzrange`,
      ),
    )
    .orderBy(asc(sql`lower(${bookings.period})`));
  return rows.map((r) => ({ ...r.booking, court: r.court }));
}

/**
 * Active bookings (HOLD / CONFIRMED / NEEDS_ATTENTION) of an operating day that the day calendar cannot
 * show: outside the venue's current window (hours changed, or the day is now closed) or on an inactive court.
 * The day covers its calendar date plus its window; bookings inside the previous day's window belong there.
 */
export async function listOffWindowBookings(
  tenantId: string,
  venueId: string,
  date: OpDate,
): Promise<BookingWithCourt[]> {
  const [venue] = await db
    .select()
    .from(venues)
    .where(and(eq(venues.id, venueId), eq(venues.tenantId, tenantId)));
  if (!venue) return [];
  const win = operatingWindow(venue.openingHours, date);
  const prev = operatingWindow(venue.openingHours, addOpDays(date, -1));
  const calStart = new Date(`${date}T00:00:00+07:00`);
  const calEnd = new Date(calStart.getTime() + 24 * 3600_000);
  const from = win && win.start < calStart ? win.start : calStart;
  const to = win && win.end > calEnd ? win.end : calEnd;
  const rows = await db
    .select({ booking: bookings, court: courts })
    .from(bookings)
    .innerJoin(courts, eq(courts.id, bookings.courtId))
    .where(
      and(
        eq(bookings.tenantId, tenantId),
        eq(courts.venueId, venueId),
        inArray(bookings.status, ["HOLD", "CONFIRMED", "NEEDS_ATTENTION"]),
        sql`${bookings.period} && ${rangeOf(from, to)}::tstzrange`,
      ),
    )
    .orderBy(asc(sql`lower(${bookings.period})`));
  const within = (w: { start: Date; end: Date } | null, p: { start: Date; end: Date }) =>
    !!w && p.start >= w.start && p.end <= w.end;
  return rows
    .filter(({ booking: b }) => !within(prev, b.period) || within(win, b.period))
    .filter(({ booking: b, court }) => !court.active || !within(win, b.period))
    .map((r) => ({ ...r.booking, court: r.court }));
}

export async function getBookingByToken(
  token: string,
): Promise<(Booking & { court: Court; venue: Venue; tenant: Tenant }) | null> {
  const [row] = await db
    .select({ booking: bookings, court: courts, venue: venues, tenant: tenants })
    .from(bookings)
    .innerJoin(courts, eq(courts.id, bookings.courtId))
    .innerJoin(venues, eq(venues.id, courts.venueId))
    .innerJoin(tenants, eq(tenants.id, bookings.tenantId))
    .where(eq(bookings.lookupToken, token));
  return row ? { ...row.booking, court: row.court, venue: row.venue, tenant: row.tenant } : null;
}
