import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const sendNotification = vi.fn();
vi.mock("web-push", () => {
  const api = {
    setVapidDetails: vi.fn(),
    sendNotification: (...a: unknown[]) => sendNotification(...a),
  };
  return { default: api, ...api };
});

import { db } from "@/server/db/client";
import { pushSubscriptions, user } from "@/server/db/schema";
import { notifyOwner } from "@/server/notify";
import { resetDb } from "../helpers/db";
import { insertBooking, makeCourt, makeTenant, makeVenue } from "../helpers/factories";

async function makeUser(tenantId: string, role: "owner" | "staff", email: string) {
  const id = randomUUID();
  await db.insert(user).values({ id, name: role, email, tenantId, role });
  return id;
}
async function sub(userId: string, tenantId: string, endpoint: string) {
  await db.insert(pushSubscriptions).values({ userId, tenantId, endpoint, p256dh: "p", auth: "a" });
}

const fetchMock = vi.fn();

async function setup() {
  const a = await makeTenant();
  const b = await makeTenant();
  const owner = await makeUser(a.id, "owner", "owner@a.vn");
  const staff = await makeUser(a.id, "staff", "staff@a.vn");
  const otherOwner = await makeUser(b.id, "owner", "owner@b.vn");
  await sub(owner, a.id, "https://push/a1");
  await sub(staff, a.id, "https://push/a2");
  await sub(otherOwner, b.id, "https://push/b1");
  const venue = await makeVenue(a.id);
  const court = await makeCourt(a.id, venue.id, { name: "Sân 5 A" });
  // 19:00 +07:00 on Sat 2026-12-05 → T7 05/12
  const booking = await insertBooking({
    tenantId: a.id,
    courtId: court.id,
    customerName: "Nguyễn Văn An",
    customerPhone: "0912345678",
    period: { start: new Date("2026-12-05T19:00:00+07:00"), end: new Date("2026-12-05T20:00:00+07:00") },
  });
  return { a, b, booking };
}

beforeEach(async () => {
  await resetDb();
  sendNotification.mockReset();
  sendNotification.mockResolvedValue({});
  fetchMock.mockReset();
  fetchMock.mockResolvedValue(new Response("{}", { status: 200 }));
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => vi.unstubAllGlobals());

describe("notifyOwner", () => {
  it("pushes to every subscription of the tenant only, with title and url", async () => {
    const { a, booking } = await setup();
    await notifyOwner(a.id, { type: "booking_confirmed", bookingId: booking.id });
    const endpoints = sendNotification.mock.calls.map((c) => c[0].endpoint).sort();
    expect(endpoints).toEqual(["https://push/a1", "https://push/a2"]);
    const payload = JSON.parse(sendNotification.mock.calls[0][1]);
    expect(payload.title).toBe("Đơn mới: Sân 5 A · 19:00 T7 05/12");
    expect(payload.url).toBe("/?date=2026-12-05");
  });

  it("uses the attention title", async () => {
    const { a, booking } = await setup();
    await notifyOwner(a.id, { type: "booking_needs_attention", bookingId: booking.id });
    expect(JSON.parse(sendNotification.mock.calls[0][1]).title).toBe(
      "Cần xử lý: tiền về nhưng giờ đã mất",
    );
  });

  it("emails owners only, not staff", async () => {
    const { a, booking } = await setup();
    await notifyOwner(a.id, { type: "booking_confirmed", bookingId: booking.id });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("https://api.resend.com/emails");
    const body = JSON.parse(init.body);
    expect(body.to).toEqual(["owner@a.vn"]);
    expect(body.text).toContain("Nguyễn Văn An");
    expect(body.text).toContain("0912345678");
    expect(body.text).toContain("http://app.localhost:3000/?date=2026-12-05");
    expect(init.headers.Authorization).toBe("Bearer re_test");
  });

  it("bounds push and email with a 5 second timeout", async () => {
    const { a, booking } = await setup();
    await notifyOwner(a.id, { type: "booking_confirmed", bookingId: booking.id });
    for (const call of sendNotification.mock.calls) expect(call[2]).toMatchObject({ timeout: 5000 });
    const [, init] = fetchMock.mock.calls[0];
    expect(init.signal).toBeInstanceOf(AbortSignal);
  });

  it("resolves when the email request is aborted by its timeout", async () => {
    const { a, booking } = await setup();
    fetchMock.mockRejectedValue(new DOMException("The operation was aborted due to timeout", "TimeoutError"));
    await expect(
      notifyOwner(a.id, { type: "booking_confirmed", bookingId: booking.id }),
    ).resolves.toBeUndefined();
  });

  it("deletes subscriptions that answer 410 or 404", async () => {
    const { a, booking } = await setup();
    sendNotification.mockImplementation(async (s: { endpoint: string }) => {
      if (s.endpoint === "https://push/a1") throw Object.assign(new Error("gone"), { statusCode: 410 });
      if (s.endpoint === "https://push/a2") throw Object.assign(new Error("nf"), { statusCode: 404 });
    });
    await notifyOwner(a.id, { type: "booking_confirmed", bookingId: booking.id });
    const left = await db.select().from(pushSubscriptions);
    expect(left.map((r) => r.endpoint)).toEqual(["https://push/b1"]);
  });

  it("keeps subscription and resolves when push throws another error", async () => {
    const { a, booking } = await setup();
    sendNotification.mockRejectedValue(new Error("boom"));
    await expect(
      notifyOwner(a.id, { type: "booking_confirmed", bookingId: booking.id }),
    ).resolves.toBeUndefined();
    const left = await db.select().from(pushSubscriptions).where(eq(pushSubscriptions.tenantId, a.id));
    expect(left).toHaveLength(2);
  });

  it("resolves when email sending fails", async () => {
    const { a, booking } = await setup();
    fetchMock.mockRejectedValue(new Error("net"));
    await expect(
      notifyOwner(a.id, { type: "booking_confirmed", bookingId: booking.id }),
    ).resolves.toBeUndefined();
  });

  it("resolves for an unknown booking", async () => {
    const { a } = await setup();
    await expect(
      notifyOwner(a.id, { type: "booking_confirmed", bookingId: randomUUID() }),
    ).resolves.toBeUndefined();
    expect(sendNotification).not.toHaveBeenCalled();
  });
});
