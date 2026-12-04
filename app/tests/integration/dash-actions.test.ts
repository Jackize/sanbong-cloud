import { beforeEach, describe, expect, it, vi } from "vitest";
import { and, eq } from "drizzle-orm";
import { db } from "@/server/db/client";
import { account, bookings, priceRules, pushSubscriptions, session as sessionTable, tenantPaymentConfigs, user } from "@/server/db/schema";
import { auth } from "@/server/auth";
import { createStaffUser, createTenantWithOwner } from "@/server/tenants";
import { insertBooking, makeCourt, makeTenant, makeVenue } from "../helpers/factories";
import { resetDb } from "../helpers/db";
import type { SessionUser } from "@/server/session";

const mocks = vi.hoisted(() => ({ requireUser: vi.fn() }));
vi.mock("@/server/session", async () => {
  const actual = await vi.importActual<typeof import("@/server/session")>("@/server/session");
  return { ...actual, requireUser: mocks.requireUser };
});

import {
  blockTimeAction,
  createBookingAction,
  transitionBookingAction,
  updateBookingAction,
} from "@/app/(dash)/(panel)/actions";
import { createStaffAction, removeStaffAction, savePaymentAction } from "@/app/(dash)/(panel)/settings/actions";

let session: SessionUser;
async function as(role: SessionUser["role"], tenantId: string | null, userId = "u1") {
  const actual = await vi.importActual<typeof import("@/server/session")>("@/server/session");
  session = { userId, tenantId, role };
  mocks.requireUser.mockImplementation(async (roles?: SessionUser["role"][]) =>
    actual.assertRole(session, roles),
  );
}
const form = (o: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(o)) f.set(k, v);
  return f;
};
const at = (s: string) => new Date(`${s}+07:00`);

async function setup() {
  const t = await makeTenant();
  const v = await makeVenue(t.id);
  const court = await makeCourt(t.id, v.id);
  await db.insert(priceRules).values({
    tenantId: t.id, venueId: v.id, courtType: "five", daysOfWeek: [0, 1, 2, 3, 4, 5, 6],
    startMinute: 0, endMinute: 1440, pricePerHour: 300000,
  });
  return { t, v, court };
}
const bookingForm = (courtId: string, over: Record<string, string> = {}) =>
  form({
    courtId, start: at("2026-12-07T18:00").toISOString(), durationMin: "60",
    name: "Anh Nam", phone: "0912345678", source: "phone", totalPrice: "300000", ...over,
  });

beforeEach(async () => {
  await resetDb();
  mocks.requireUser.mockReset();
});

describe("booking actions", () => {
  it("creates a booking for the session tenant and ignores a tenantId in the form", async () => {
    const a = await setup();
    const b = await setup();
    await as("owner", a.t.id);
    const res = await createBookingAction(bookingForm(a.court.id, { tenantId: b.t.id }));
    expect(res).toEqual({ ok: true });
    const rows = await db.select().from(bookings);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ tenantId: a.t.id, status: "CONFIRMED", source: "phone", depositAmount: 0 });
    expect(rows[0].createdByUserId).toBe("u1");
  });

  it("cannot book another tenant's court even if the form claims the other tenant", async () => {
    const a = await setup();
    const b = await setup();
    await as("owner", a.t.id);
    const res = await createBookingAction(bookingForm(b.court.id, { tenantId: b.t.id }));
    expect(res.ok).toBe(false);
    expect(await db.select().from(bookings)).toHaveLength(0);
  });

  it("returns 'Giờ này đã có đơn' on overlap", async () => {
    const a = await setup();
    await as("staff", a.t.id);
    expect(await createBookingAction(bookingForm(a.court.id))).toEqual({ ok: true });
    expect(await createBookingAction(bookingForm(a.court.id, { name: "Khác", phone: "0987654321" }))).toEqual({
      ok: false,
      error: "Giờ này đã có đơn",
    });
  });

  it("maps validation errors to their Vietnamese message", async () => {
    const a = await setup();
    await as("owner", a.t.id);
    const res = await createBookingAction(bookingForm(a.court.id, { phone: "123" }));
    expect(res).toEqual({ ok: false, error: "Số điện thoại không hợp lệ" });
    const bad = await createBookingAction(form({ courtId: "nope" }));
    expect(bad.ok).toBe(false);
  });

  it("blockTimeAction creates a block without customer data", async () => {
    const a = await setup();
    await as("owner", a.t.id);
    const res = await blockTimeAction(
      form({ courtId: a.court.id, start: at("2026-12-07T10:00").toISOString(), durationMin: "60", note: "Bảo trì" }),
    );
    expect(res).toEqual({ ok: true });
    const [row] = await db.select().from(bookings);
    expect(row).toMatchObject({ source: "block", status: "CONFIRMED", totalPrice: 0, note: "Bảo trì" });
  });

  it("update and transition act only on the session tenant's bookings", async () => {
    const a = await setup();
    const b = await setup();
    const mine = await insertBooking({
      tenantId: a.t.id, courtId: a.court.id, period: { start: at("2026-12-07T09:00"), end: at("2026-12-07T10:00") },
    });
    const theirs = await insertBooking({
      tenantId: b.t.id, courtId: b.court.id, period: { start: at("2026-12-07T09:00"), end: at("2026-12-07T10:00") },
    });
    await as("owner", a.t.id);
    expect(await updateBookingAction(form({ bookingId: mine.id, name: "Mới", totalPrice: "123000" }))).toEqual({ ok: true });
    const [m] = await db.select().from(bookings).where(eq(bookings.id, mine.id));
    expect(m).toMatchObject({ customerName: "Mới", totalPrice: 123000 });
    expect((await updateBookingAction(form({ bookingId: theirs.id, name: "Hack" }))).ok).toBe(false);
    expect((await transitionBookingAction(form({ bookingId: theirs.id, to: "CANCELLED" }))).ok).toBe(false);
    const [t] = await db.select().from(bookings).where(eq(bookings.id, theirs.id));
    expect(t).toMatchObject({ customerName: "Khách", status: "CONFIRMED" });

    expect(await transitionBookingAction(form({ bookingId: mine.id, to: "COMPLETED" }))).toEqual({ ok: true });
    expect((await transitionBookingAction(form({ bookingId: mine.id, to: "bogus" }))).ok).toBe(false);
  });

  it("confirming a NEEDS_ATTENTION booking whose slot was retaken reports 'Giờ này đã có đơn'", async () => {
    const a = await setup();
    const period = { start: at("2026-12-07T09:00"), end: at("2026-12-07T10:00") };
    const stuck = await insertBooking({
      tenantId: a.t.id, courtId: a.court.id, period, status: "NEEDS_ATTENTION",
      attentionReason: "late_payment_slot_taken", source: "online",
    });
    await insertBooking({ tenantId: a.t.id, courtId: a.court.id, period });
    await as("owner", a.t.id);
    expect(await transitionBookingAction(form({ bookingId: stuck.id, to: "CONFIRMED" }))).toEqual({
      ok: false,
      error: "Giờ này đã có đơn",
    });
    expect(await transitionBookingAction(form({ bookingId: stuck.id, to: "CANCELLED" }))).toEqual({ ok: true });
  });

  it("superadmin and users without a role are rejected", async () => {
    const a = await setup();
    await as("superadmin", null);
    await expect(createBookingAction(bookingForm(a.court.id))).rejects.toThrow();
    expect(await db.select().from(bookings)).toHaveLength(0);
  });
});

describe("settings actions", () => {
  const payForm = () =>
    form({ clientId: "c", apiKey: "k", checksumKey: "s", depositType: "percent", depositValue: "30" });

  it("blocks staff from saving payment config", async () => {
    const a = await setup();
    await as("staff", a.t.id);
    await expect(savePaymentAction(payForm())).rejects.toThrow();
    expect(await db.select().from(tenantPaymentConfigs)).toHaveLength(0);
  });

  it("blocks staff from creating staff accounts", async () => {
    const a = await setup();
    await as("staff", a.t.id);
    await expect(
      createStaffAction(form({ email: "x@y.vn", name: "X", password: "password123" })),
    ).rejects.toThrow();
    expect(await db.select().from(user)).toHaveLength(0);
  });

  it("owner creates staff in the session tenant, ignoring a tenantId in the form", async () => {
    const a = await setup();
    const b = await setup();
    await as("owner", a.t.id);
    const res = await createStaffAction(
      form({ email: "Nv@Example.vn", name: "Nhân viên", password: "password123", tenantId: b.t.id }),
    );
    expect(res).toEqual({ ok: true });
    const [u] = await db.select().from(user).where(eq(user.email, "nv@example.vn"));
    expect(u).toMatchObject({ role: "staff", tenantId: a.t.id });
    expect(await createStaffAction(form({ email: "nv@example.vn", name: "Trùng", password: "password123" }))).toEqual({
      ok: false,
      error: "Email đã được sử dụng",
    });
    expect((await createStaffAction(form({ email: "z@z.vn", name: "Z", password: "short" }))).ok).toBe(false);
  });

  it("rejects an invalid deposit before touching payOS", async () => {
    const a = await setup();
    await as("owner", a.t.id);
    const f = payForm();
    f.set("depositValue", "150");
    const res = await savePaymentAction(f);
    expect(res.ok).toBe(false);
    expect(await db.select().from(tenantPaymentConfigs).where(and(eq(tenantPaymentConfigs.tenantId, a.t.id)))).toHaveLength(0);
  });
});


describe("remove staff", () => {
  async function tenantWithStaff(slug: string) {
    const { tenantId, userId: ownerId } = await createTenantWithOwner({
      slug, name: slug, phone: "0900000000", ownerEmail: `chu@${slug}.vn`, ownerName: "Chủ", ownerPassword: "matkhau-123",
    });
    const staffId = await createStaffUser(tenantId, { email: `nv@${slug}.vn`, name: "NV", password: "matkhau-123" });
    return { tenantId, ownerId, staffId };
  }
  const removeForm = (userId: string) => form({ userId });

  it("owner removes their own tenant's staff, with sessions, accounts and push subscriptions", async () => {
    const a = await tenantWithStaff("sana");
    await auth.api.signInEmail({ body: { email: "nv@sana.vn", password: "matkhau-123" } });
    await db.insert(pushSubscriptions).values({
      userId: a.staffId, tenantId: a.tenantId, endpoint: "https://push/nv", p256dh: "p", auth: "a",
    });
    await as("owner", a.tenantId, a.ownerId);
    expect(await removeStaffAction(removeForm(a.staffId))).toEqual({ ok: true });
    expect(await db.select().from(user).where(eq(user.id, a.staffId))).toHaveLength(0);
    expect(await db.select().from(sessionTable).where(eq(sessionTable.userId, a.staffId))).toHaveLength(0);
    expect(await db.select().from(account).where(eq(account.userId, a.staffId))).toHaveLength(0);
    expect(await db.select().from(pushSubscriptions).where(eq(pushSubscriptions.userId, a.staffId))).toHaveLength(0);
    await expect(auth.api.signInEmail({ body: { email: "nv@sana.vn", password: "matkhau-123" } })).rejects.toThrow();
  });

  it("refuses another tenant's staff, an owner, self and a bogus id", async () => {
    const a = await tenantWithStaff("sana");
    const b = await tenantWithStaff("sanb");
    await as("owner", a.tenantId, a.ownerId);
    for (const id of [b.staffId, b.ownerId, a.ownerId, "khong-ton-tai", ""]) {
      expect(await removeStaffAction(removeForm(id))).toMatchObject({ ok: false });
    }
    expect(await db.select().from(user)).toHaveLength(4);
  });

  it("staff cannot remove staff", async () => {
    const a = await tenantWithStaff("sana");
    const other = await createStaffUser(a.tenantId, { email: "nv2@sana.vn", name: "NV2", password: "matkhau-123" });
    await as("staff", a.tenantId, a.staffId);
    await expect(removeStaffAction(removeForm(other))).rejects.toThrow();
    expect(await db.select().from(user).where(eq(user.id, other))).toHaveLength(1);
  });
});
