import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { db } from "@/server/db/client";
import { bookings, payments, priceRules, tenantPaymentConfigs } from "@/server/db/schema";
import { decryptSecret } from "@/lib/crypto";
import { InvalidBookingError, getBookingByToken } from "@/server/bookings";
import {
  getPaymentConfigSummary,
  handlePayosWebhook,
  savePaymentConfig,
  setGatewayFactoryForTests,
  startOnlineBooking,
} from "@/server/payments/service";
import * as notify from "@/server/notify";
import { POST } from "@/app/api/payos/webhook/[tenantId]/route";
import { resetDb } from "../helpers/db";
import { insertBooking, makeCourt, makeTenant, makeVenue } from "../helpers/factories";
import { FakeGateway } from "../helpers/fake-gateway";
import { encryptSecret } from "@/lib/crypto";

let gw: FakeGateway;
let notifySpy: ReturnType<typeof vi.spyOn>;

const config = {
  clientId: "cid",
  apiKey: "akey",
  checksumKey: "ckey",
  depositType: "percent" as const,
  depositValue: 30,
};

function nextSlot(hoursAhead = 48) {
  // top of the hour in the future, inside 06:00-23:00 +07:00 (use 10:00 +07:00 two days ahead)
  const d = new Date(Date.now() + hoursAhead * 3600_000);
  const day = new Date(d.getTime() + 7 * 3600_000).toISOString().slice(0, 10);
  return new Date(`${day}T10:00:00+07:00`);
}

async function setup() {
  const tenant = await makeTenant();
  const venue = await makeVenue(tenant.id);
  const court = await makeCourt(tenant.id, venue.id);
  await db.insert(priceRules).values({
    tenantId: tenant.id, venueId: venue.id, courtType: "five", daysOfWeek: [0, 1, 2, 3, 4, 5, 6],
    startMinute: 0, endMinute: 1440, pricePerHour: 300000,
  });
  return { tenant, venue, court };
}

async function paymentFor(bookingId: string) {
  const [p] = await db.select().from(payments).where(eq(payments.bookingId, bookingId));
  return p;
}
async function bookingRow(id: string) {
  const [b] = await db.select().from(bookings).where(eq(bookings.id, id));
  return b;
}
const hook = (orderCode: number, amount: number, code = "00") => ({
  signature: "valid",
  data: { orderCode, amount, code },
});

async function start(ctx: Awaited<ReturnType<typeof setup>>, start = nextSlot()) {
  await db.insert(tenantPaymentConfigs).values({
    tenantId: ctx.tenant.id,
    payosClientIdEnc: encryptSecret("c"),
    payosApiKeyEnc: encryptSecret("a"),
    payosChecksumKeyEnc: encryptSecret("k"),
    depositType: "percent",
    depositValue: 30,
  }).onConflictDoNothing();
  const { lookupToken } = await startOnlineBooking(ctx.tenant.id, {
    courtId: ctx.court.id,
    start,
    durationMin: 60,
    customerName: "An",
    customerPhone: "0912345678",
  });
  const b = (await getBookingByToken(lookupToken))!;
  const p = await paymentFor(b.id);
  return { b, p, lookupToken };
}

beforeEach(async () => {
  await resetDb();
  gw = new FakeGateway();
  setGatewayFactoryForTests(async () => gw);
  notifySpy = vi.spyOn(notify, "notifyOwner").mockResolvedValue(undefined);
});
afterEach(() => {
  setGatewayFactoryForTests(null);
  vi.restoreAllMocks();
});

describe("startOnlineBooking", () => {
  it("creates HOLD + PENDING payment with expiredAt = holdExpiresAt", async () => {
    const ctx = await setup();
    const { b, p } = await start(ctx);
    expect(b.status).toBe("HOLD");
    expect(p.status).toBe("PENDING");
    expect(p.amount).toBe(b.depositAmount);
    expect(p.checkoutUrl).toContain("pay.test");
    const call = gw.createLinkCalls[0];
    expect(call.expiredAt).toBe(Math.floor(b.holdExpiresAt!.getTime() / 1000));
    expect(call.orderCode).toBe(p.orderCode);
    expect(call.amount).toBe(b.depositAmount);
    expect(call.returnUrl).toBe(`http://${ctx.tenant.slug}.localhost:3000/dat-san/${b.lookupToken}`);
    expect(call.cancelUrl).toBe(call.returnUrl);
  });

  it("rejects when the tenant has no payment config", async () => {
    const ctx = await setup();
    await expect(
      startOnlineBooking(ctx.tenant.id, {
        courtId: ctx.court.id, start: nextSlot(), durationMin: 60,
        customerName: "An", customerPhone: "0912345678",
      }),
    ).rejects.toThrow("Sân chưa nhận đặt online");
  });

  it("createLink failure expires the hold", async () => {
    const ctx = await setup();
    gw.failCreateLink = true;
    await expect(start(ctx)).rejects.toThrow(InvalidBookingError);
    const [b] = await db.select().from(bookings);
    expect(b.status).toBe("EXPIRED");
    const [p] = await db.select().from(payments);
    expect(p.status).toBe("CANCELLED");
  });
});

describe("handlePayosWebhook", () => {
  it("confirms a HOLD", async () => {
    const ctx = await setup();
    const { b, p } = await start(ctx);
    expect(await handlePayosWebhook(ctx.tenant.id, hook(p.orderCode, p.amount))).toBe("ok");
    const after = await bookingRow(b.id);
    expect(after.status).toBe("CONFIRMED");
    expect(after.holdExpiresAt).toBeNull();
    const pay = await paymentFor(b.id);
    expect(pay.status).toBe("PAID");
    expect(pay.paidAt).toBeInstanceOf(Date);
    expect(pay.rawWebhook).toBeTruthy();
    expect(notifySpy).toHaveBeenCalledWith(ctx.tenant.id, { type: "booking_confirmed", bookingId: b.id });
  });

  it("answers without waiting for owner notifications", async () => {
    const ctx = await setup();
    const { b, p } = await start(ctx);
    notifySpy.mockReturnValue(new Promise<void>(() => {})); // never settles
    const result = await Promise.race([
      handlePayosWebhook(ctx.tenant.id, hook(p.orderCode, p.amount)),
      new Promise((r) => setTimeout(() => r("timed out"), 2000)),
    ]);
    expect(result).toBe("ok");
    expect((await bookingRow(b.id)).status).toBe("CONFIRMED");
    expect(notifySpy).toHaveBeenCalledTimes(1);
  });

  it("ignores a duplicate webhook", async () => {
    const ctx = await setup();
    const { p } = await start(ctx);
    expect(await handlePayosWebhook(ctx.tenant.id, hook(p.orderCode, p.amount))).toBe("ok");
    expect(await handlePayosWebhook(ctx.tenant.id, hook(p.orderCode, p.amount))).toBe("ignored");
    expect(notifySpy).toHaveBeenCalledTimes(1);
  });

  it("rejects a bad signature (route 400, booking still HOLD)", async () => {
    const ctx = await setup();
    const { b, p } = await start(ctx);
    const res = await POST(
      new Request("http://x/api/payos/webhook/" + ctx.tenant.id, {
        method: "POST",
        body: JSON.stringify({ signature: "forged", data: { orderCode: p.orderCode, amount: p.amount, code: "00" } }),
      }),
      { params: Promise.resolve({ tenantId: ctx.tenant.id }) },
    );
    expect(res.status).toBe(400);
    expect((await bookingRow(b.id)).status).toBe("HOLD");
    expect((await paymentFor(b.id)).status).toBe("PENDING");
  });

  it("route returns 200 for a valid webhook", async () => {
    const ctx = await setup();
    const { b, p } = await start(ctx);
    const res = await POST(
      new Request("http://x", { method: "POST", body: JSON.stringify(hook(p.orderCode, p.amount)) }),
      { params: Promise.resolve({ tenantId: ctx.tenant.id }) },
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ success: true });
    expect((await bookingRow(b.id)).status).toBe("CONFIRMED");
  });

  it("route returns 200 for non-uuid tenant and tenant without config", async () => {
    const ctx = await setup();
    setGatewayFactoryForTests(async () => null);
    for (const tenantId of ["nope", ctx.tenant.id, randomUUID()]) {
      const res = await POST(
        new Request("http://x", { method: "POST", body: JSON.stringify(hook(1, 1)) }),
        { params: Promise.resolve({ tenantId }) },
      );
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ success: true });
    }
  });

  it("late payment, slot still free -> CONFIRMED", async () => {
    const ctx = await setup();
    const { b, p } = await start(ctx);
    await db.update(bookings).set({ status: "EXPIRED" }).where(eq(bookings.id, b.id));
    expect(await handlePayosWebhook(ctx.tenant.id, hook(p.orderCode, p.amount))).toBe("ok");
    expect((await bookingRow(b.id)).status).toBe("CONFIRMED");
    expect(notifySpy).toHaveBeenCalledWith(ctx.tenant.id, { type: "booking_confirmed", bookingId: b.id });
  });

  it("late payment, slot taken -> NEEDS_ATTENTION late_payment_slot_taken", async () => {
    const ctx = await setup();
    const { b, p } = await start(ctx);
    await db.update(bookings).set({ status: "EXPIRED" }).where(eq(bookings.id, b.id));
    await insertBooking({ tenantId: ctx.tenant.id, courtId: ctx.court.id, period: b.period });
    expect(await handlePayosWebhook(ctx.tenant.id, hook(p.orderCode, p.amount))).toBe("ok");
    const after = await bookingRow(b.id);
    expect(after.status).toBe("NEEDS_ATTENTION");
    expect(after.attentionReason).toBe("late_payment_slot_taken");
    expect((await paymentFor(b.id)).status).toBe("PAID");
    expect(notifySpy).toHaveBeenCalledWith(ctx.tenant.id, { type: "booking_needs_attention", bookingId: b.id });
  });

  it("underpaid -> NEEDS_ATTENTION amount_mismatch", async () => {
    const ctx = await setup();
    const { b, p } = await start(ctx);
    expect(await handlePayosWebhook(ctx.tenant.id, hook(p.orderCode, p.amount - 1))).toBe("ok");
    const after = await bookingRow(b.id);
    expect(after.status).toBe("NEEDS_ATTENTION");
    expect(after.attentionReason).toBe("amount_mismatch");
    expect((await paymentFor(b.id)).status).toBe("PAID");
    expect(notifySpy).toHaveBeenCalledWith(ctx.tenant.id, { type: "booking_needs_attention", bookingId: b.id });
  });

  it("unknown orderCode -> 'ignored' and HTTP 200", async () => {
    const ctx = await setup();
    await start(ctx);
    expect(await handlePayosWebhook(ctx.tenant.id, hook(999999999, 1000))).toBe("ignored");
    const res = await POST(
      new Request("http://x", { method: "POST", body: JSON.stringify(hook(999999999, 1000)) }),
      { params: Promise.resolve({ tenantId: ctx.tenant.id }) },
    );
    expect(res.status).toBe(200);
    expect(notifySpy).not.toHaveBeenCalled();
  });

  it("another tenant's orderCode is ignored", async () => {
    const ctx = await setup();
    const other = await makeTenant();
    const { b, p } = await start(ctx);
    expect(await handlePayosWebhook(other.id, hook(p.orderCode, p.amount))).toBe("ignored");
    expect((await bookingRow(b.id)).status).toBe("HOLD");
  });

  it("non-'00' code is ignored", async () => {
    const ctx = await setup();
    const { b, p } = await start(ctx);
    expect(await handlePayosWebhook(ctx.tenant.id, hook(p.orderCode, p.amount, "01"))).toBe("ignored");
    expect((await bookingRow(b.id)).status).toBe("HOLD");
    expect((await paymentFor(b.id)).status).toBe("PENDING");
  });

  it("payment for a cancelled booking is kept and flagged", async () => {
    const ctx = await setup();
    const { b, p } = await start(ctx);
    await db.update(bookings).set({ status: "CANCELLED" }).where(eq(bookings.id, b.id));
    expect(await handlePayosWebhook(ctx.tenant.id, hook(p.orderCode, p.amount))).toBe("ok");
    expect((await bookingRow(b.id)).status).toBe("NEEDS_ATTENTION");
    expect((await paymentFor(b.id)).status).toBe("PAID");
  });
});

describe("payment config", () => {
  it("saves encrypted keys and confirms the webhook url", async () => {
    const t = await makeTenant();
    await savePaymentConfig(t.id, config);
    expect(gw.confirmedUrls).toEqual([`http://app.localhost:3000/api/payos/webhook/${t.id}`]);
    const [row] = await db.select().from(tenantPaymentConfigs);
    expect(row.payosApiKeyEnc).not.toContain("akey");
    expect(decryptSecret(row.payosApiKeyEnc)).toBe("akey");
    const summary = await getPaymentConfigSummary(t.id);
    expect(summary).toEqual({ configured: true, depositType: "percent", depositValue: 30 });
    expect(JSON.stringify(summary)).not.toContain("akey");
  });

  it("payOS rejecting the keys stores nothing", async () => {
    const t = await makeTenant();
    gw.rejectConfirm = true;
    await expect(savePaymentConfig(t.id, config)).rejects.toThrow("Khóa payOS không hợp lệ");
    expect(await db.select().from(tenantPaymentConfigs)).toHaveLength(0);
    expect((await getPaymentConfigSummary(t.id)).configured).toBe(false);
  });

  it("changing keys: the test webhook signed with the NEW key is accepted during save", async () => {
    const t = await makeTenant();
    await db.insert(tenantPaymentConfigs).values({
      tenantId: t.id,
      payosClientIdEnc: encryptSecret("c"),
      payosApiKeyEnc: encryptSecret("a"),
      payosChecksumKeyEnc: encryptSecret("A"),
    });
    let current = new FakeGateway("A");
    class Candidate extends FakeGateway {
      result: string | undefined;
      async confirmWebhookUrl() {
        this.result = await handlePayosWebhook(t.id, {
          signature: "B",
          data: { orderCode: 1, amount: 1, code: "00" },
        });
      }
    }
    const candidate = new Candidate("B");
    setGatewayFactoryForTests(async (_id, creds) => (creds ? candidate : current));
    await savePaymentConfig(t.id, { ...config, checksumKey: "B" });
    expect(candidate.result).toBe("ignored");
    const [row] = await db.select().from(tenantPaymentConfigs);
    expect(decryptSecret(row.payosChecksumKeyEnc)).toBe("B");

    // After saving, only the new key verifies.
    current = candidate;
    await expect(
      handlePayosWebhook(t.id, { signature: "A", data: { orderCode: 1, amount: 1, code: "00" } }),
    ).rejects.toThrow();
  });
});
