import { and, eq } from "drizzle-orm";
import { encryptSecret } from "@/lib/crypto";
import { env } from "@/lib/env";
import { db } from "@/server/db/client";
import {
  bookings,
  payments,
  tenantPaymentConfigs,
  tenants,
  type Booking,
} from "@/server/db/schema";
import {
  InvalidBookingError,
  createHold,
  type CreateHoldInput,
} from "@/server/bookings";
import { notifyOwner } from "@/server/notify";
import { WebhookSignatureError } from "./errors";
import { gatewayForTenant, type PaymentGateway } from "./gateway";

export { setGatewayFactoryForTests } from "./gateway";

type DepositType = "percent" | "fixed";

function pgCode(err: unknown): string | undefined {
  const e = err as { code?: string; cause?: { code?: string } };
  return e?.code ?? e?.cause?.code;
}

// Candidate gateways awaiting payOS' test webhook during savePaymentConfig.
// In-process map: assumes a single-process deploy.
const pendingGateways = new Map<string, PaymentGateway>();

export async function savePaymentConfig(
  tenantId: string,
  input: {
    clientId: string;
    apiKey: string;
    checksumKey: string;
    depositType: DepositType;
    depositValue: number;
  },
): Promise<void> {
  const gw = await gatewayForTenant(tenantId, {
    clientId: input.clientId,
    apiKey: input.apiKey,
    checksumKey: input.checksumKey,
  });
  if (!gw) throw new Error("Khóa payOS không hợp lệ");
  // Validate with payOS first so a bad key is never stored.
  // payOS posts a signed test webhook while confirming; it is signed with the NEW key.
  pendingGateways.set(tenantId, gw);
  try {
    await gw.confirmWebhookUrl(`${env.APP_URL}/api/payos/webhook/${tenantId}`);
  } catch {
    throw new Error("Khóa payOS không hợp lệ");
  } finally {
    pendingGateways.delete(tenantId);
  }
  const values = {
    payosClientIdEnc: encryptSecret(input.clientId),
    payosApiKeyEnc: encryptSecret(input.apiKey),
    payosChecksumKeyEnc: encryptSecret(input.checksumKey),
    depositType: input.depositType,
    depositValue: input.depositValue,
  };
  await db
    .insert(tenantPaymentConfigs)
    .values({ tenantId, ...values })
    .onConflictDoUpdate({ target: tenantPaymentConfigs.tenantId, set: values });
}

export async function getPaymentConfigSummary(
  tenantId: string,
): Promise<{ configured: boolean; depositType: DepositType; depositValue: number }> {
  const [cfg] = await db
    .select({ t: tenantPaymentConfigs.depositType, v: tenantPaymentConfigs.depositValue })
    .from(tenantPaymentConfigs)
    .where(eq(tenantPaymentConfigs.tenantId, tenantId));
  return cfg
    ? { configured: true, depositType: cfg.t, depositValue: cfg.v }
    : { configured: false, depositType: "percent", depositValue: 30 };
}

export async function startOnlineBooking(
  tenantId: string,
  input: Omit<CreateHoldInput, "deposit">,
): Promise<{ lookupToken: string }> {
  const [cfg] = await db
    .select()
    .from(tenantPaymentConfigs)
    .where(eq(tenantPaymentConfigs.tenantId, tenantId));
  if (!cfg) throw new InvalidBookingError("Sân chưa nhận đặt online");
  const [tenant] = await db.select().from(tenants).where(eq(tenants.id, tenantId));
  if (!tenant) throw new InvalidBookingError("Không tìm thấy sân");

  const hold = await createHold(tenantId, {
    ...input,
    deposit: { depositType: cfg.depositType, depositValue: cfg.depositValue },
  });

  try {
    const gw = await gatewayForTenant(tenantId);
    if (!gw) throw new Error("no gateway");
    const [pay] = await db
      .insert(payments)
      .values({ tenantId, bookingId: hold.id, amount: hold.depositAmount })
      .returning();
    const proto = new URL(env.APP_URL).protocol;
    const url = `${proto}//${tenant.slug}.${env.ROOT_DOMAIN}/dat-san/${hold.lookupToken}`;
    const link = await gw.createLink({
      orderCode: pay.orderCode,
      amount: pay.amount,
      description: `SB${pay.orderCode}`.slice(0, 9),
      returnUrl: url,
      cancelUrl: url,
      expiredAt: Math.floor(hold.holdExpiresAt!.getTime() / 1000),
    });
    await db
      .update(payments)
      .set({ checkoutUrl: link.checkoutUrl, qrCode: link.qrCode })
      .where(eq(payments.id, pay.id));
  } catch (err) {
    console.error("startOnlineBooking: payment link failed", err);
    await db
      .update(bookings)
      .set({ status: "EXPIRED" })
      .where(and(eq(bookings.id, hold.id), eq(bookings.status, "HOLD")));
    await db
      .update(payments)
      .set({ status: "CANCELLED" })
      .where(eq(payments.bookingId, hold.id));
    throw new InvalidBookingError("Không tạo được mã thanh toán, vui lòng thử lại");
  }
  return { lookupToken: hold.lookupToken };
}

type Outcome = { bookingId: string; type: "booking_confirmed" | "booking_needs_attention" } | null;

export async function handlePayosWebhook(
  tenantId: string,
  body: unknown,
): Promise<"ok" | "ignored"> {
  const stored = await gatewayForTenant(tenantId);
  const pending = pendingGateways.get(tenantId);
  if (!stored && !pending) return "ignored";
  let data: Awaited<ReturnType<PaymentGateway["verifyWebhook"]>> | undefined;
  for (const gw of [stored, pending]) {
    if (!gw) continue;
    try {
      data = await gw.verifyWebhook(body);
      break;
    } catch {
      // try the next candidate
    }
  }
  if (!data) throw new WebhookSignatureError();
  if (data.code !== "00") return "ignored";

  const result = await db.transaction(async (tx): Promise<{ handled: boolean; outcome: Outcome }> => {
    const [pay] = await tx
      .select()
      .from(payments)
      .where(and(eq(payments.orderCode, data.orderCode), eq(payments.tenantId, tenantId)))
      .for("update");
    if (!pay || pay.status === "PAID") return { handled: false, outcome: null };

    const [booking] = await tx
      .select()
      .from(bookings)
      .where(and(eq(bookings.id, pay.bookingId), eq(bookings.tenantId, tenantId)))
      .for("update");

    await tx
      .update(payments)
      .set({ status: "PAID", paidAt: new Date(), rawWebhook: body as object })
      .where(eq(payments.id, pay.id));
    if (!booking) return { handled: true, outcome: null };

    const needsAttention = async (reason: NonNullable<Booking["attentionReason"]>): Promise<Outcome> => {
      await tx
        .update(bookings)
        .set({ status: "NEEDS_ATTENTION", attentionReason: reason, holdExpiresAt: null })
        .where(eq(bookings.id, booking.id));
      return { bookingId: booking.id, type: "booking_needs_attention" };
    };
    const confirmed = (): Outcome => ({ bookingId: booking.id, type: "booking_confirmed" });

    // Already settled by someone else (owner confirmed it, or it is already flagged).
    if (booking.status === "CONFIRMED" || booking.status === "NEEDS_ATTENTION") {
      return { handled: true, outcome: null };
    }
    if (data.amount < booking.depositAmount) {
      return { handled: true, outcome: await needsAttention("amount_mismatch") };
    }
    if (booking.status === "HOLD") {
      await tx
        .update(bookings)
        .set({ status: "CONFIRMED", holdExpiresAt: null })
        .where(eq(bookings.id, booking.id));
      return { handled: true, outcome: confirmed() };
    }
    if (booking.status === "EXPIRED") {
      try {
        // Savepoint: a 23P01 must not abort the whole transaction.
        await tx.transaction(async (sp) => {
          await sp
            .update(bookings)
            .set({ status: "CONFIRMED", holdExpiresAt: null })
            .where(eq(bookings.id, booking.id));
        });
        return { handled: true, outcome: confirmed() };
      } catch (err) {
        if (pgCode(err) !== "23P01") throw err;
        return { handled: true, outcome: await needsAttention("late_payment_slot_taken") };
      }
    }
    // CANCELLED / COMPLETED / NO_SHOW: money arrived for a dead booking; never drop it silently.
    return { handled: true, outcome: await needsAttention("late_payment_slot_taken") };
  });

  if (result.outcome) {
    // Fire-and-forget after commit: notification latency must never hold the webhook response
    // (single long-lived Node process, so the promise keeps running after we answer payOS).
    const { type, bookingId } = result.outcome;
    void Promise.resolve()
      .then(() => notifyOwner(tenantId, { type, bookingId }))
      .catch((err) => console.error("notifyOwner failed", err));
  }
  return result.handled ? "ok" : "ignored";
}
