import * as webpush from "web-push";
import { and, eq } from "drizzle-orm";
import { db } from "@/server/db/client";
import { bookings, courts, pushSubscriptions, user } from "@/server/db/schema";
import { env } from "@/lib/env";
import { formatLocalDay, formatLocalTime, todayOpDate } from "@/lib/time";

export type OwnerEvent = {
  type: "booking_confirmed" | "booking_needs_attention";
  bookingId: string;
};

type Message = { title: string; body: string; url: string; opDate: string };

/** Upper bound for each outbound push / email request. */
const SEND_TIMEOUT_MS = 5000;

let vapidReady = false;
function ensureVapid(): boolean {
  if (!env.VAPID_PUBLIC_KEY || !env.VAPID_PRIVATE_KEY) return false;
  if (!vapidReady) {
    webpush.setVapidDetails(env.VAPID_SUBJECT, env.VAPID_PUBLIC_KEY, env.VAPID_PRIVATE_KEY);
    vapidReady = true;
  }
  return true;
}

async function buildMessage(tenantId: string, ev: OwnerEvent) {
  const [row] = await db
    .select({
      period: bookings.period,
      customerName: bookings.customerName,
      customerPhone: bookings.customerPhone,
      courtName: courts.name,
    })
    .from(bookings)
    .innerJoin(courts, eq(courts.id, bookings.courtId))
    .where(and(eq(bookings.id, ev.bookingId), eq(bookings.tenantId, tenantId)));
  if (!row) return null;
  const start = row.period.start;
  const opDate = todayOpDate(start);
  const when = `${formatLocalTime(start)} ${formatLocalDay(start, false)}`;
  const title =
    ev.type === "booking_confirmed"
      ? `Đơn mới: ${row.courtName} · ${when}`
      : "Cần xử lý: tiền về nhưng giờ đã mất";
  const body = `${row.customerName} · ${row.customerPhone} · ${row.courtName} · ${when}`;
  return { row, msg: { title, body, url: `/?date=${opDate}`, opDate } satisfies Message, when };
}

async function sendPush(tenantId: string, msg: Message) {
  if (!ensureVapid()) {
    console.debug("[notify] VAPID keys unset, skipping push");
    return;
  }
  const subs = await db.select().from(pushSubscriptions).where(eq(pushSubscriptions.tenantId, tenantId));
  const payload = JSON.stringify({ title: msg.title, body: msg.body, url: msg.url });
  await Promise.all(
    subs.map(async (s) => {
      try {
        await webpush.sendNotification(
          { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
          payload,
          { timeout: SEND_TIMEOUT_MS },
        );
      } catch (e) {
        const code = (e as { statusCode?: number }).statusCode;
        if (code === 404 || code === 410) {
          await db.delete(pushSubscriptions).where(eq(pushSubscriptions.id, s.id)).catch(() => {});
        } else {
          console.error("[notify] push failed", e);
        }
      }
    }),
  );
}

async function sendEmail(tenantId: string, msg: Message, detail: string) {
  if (!env.RESEND_API_KEY) {
    console.debug("[notify] RESEND_API_KEY unset, skipping email");
    return;
  }
  const owners = await db
    .select({ email: user.email })
    .from(user)
    .where(and(eq(user.tenantId, tenantId), eq(user.role, "owner")));
  if (owners.length === 0) return;
  const link = `${env.APP_URL}${msg.url}`;
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      from: env.MAIL_FROM,
      to: owners.map((o) => o.email),
      subject: msg.title,
      text: `${msg.title}\n\n${detail}\n\nXem lịch: ${link}\n`,
    }),
    signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
  });
  if (!res.ok) console.error("[notify] email failed", res.status);
}

/** Never throws: failures are logged only. */
export async function notifyOwner(tenantId: string, ev: OwnerEvent): Promise<void> {
  try {
    const built = await buildMessage(tenantId, ev);
    if (!built) return;
    const { row, msg, when } = built;
    const detail = [
      `Sân: ${row.courtName}`,
      `Giờ: ${when}`,
      `Khách: ${row.customerName}`,
      `SĐT: ${row.customerPhone}`,
    ].join("\n");
    await Promise.all([
      sendPush(tenantId, msg).catch((e) => console.error("[notify] push error", e)),
      sendEmail(tenantId, msg, detail).catch((e) => console.error("[notify] email error", e)),
    ]);
  } catch (e) {
    console.error("[notify] failed", e);
  }
}
