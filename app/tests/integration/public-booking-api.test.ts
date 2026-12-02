import { beforeEach, describe, expect, it } from "vitest";
import { GET } from "@/app/api/public/bookings/[token]/route";
import { resetDb } from "../helpers/db";
import { insertBooking, makeCourt, makeTenant, makeVenue } from "../helpers/factories";

beforeEach(resetDb);

const call = (token: string) =>
  GET(new Request(`http://x/api/public/bookings/${token}`), { params: Promise.resolve({ token }) });

describe("GET /api/public/bookings/[token]", () => {
  it("404s for an unknown token", async () => {
    const res = await call("nope");
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "not_found" });
  });

  it("returns the booking with the phone masked", async () => {
    const t = await makeTenant();
    const v = await makeVenue(t.id);
    const c = await makeCourt(t.id, v.id, { name: "Sân 5 A" });
    const start = new Date(Date.now() + 86_400_000);
    start.setUTCMinutes(0, 0, 0);
    const b = await insertBooking({
      tenantId: t.id,
      courtId: c.id,
      period: { start, end: new Date(start.getTime() + 3600_000) },
      status: "HOLD",
      holdExpiresAt: new Date(Date.now() + 600_000),
      customerPhone: "0912345678",
      totalPrice: 300000,
      depositAmount: 90000,
      lookupToken: "tok-1",
    });
    const res = await call(b.lookupToken);
    expect(res.status).toBe(200);
    const j = await res.json();
    expect(j).toMatchObject({
      status: "HOLD",
      court: "Sân 5 A",
      totalPrice: 300000,
      depositAmount: 90000,
      customerPhone: "09******78",
      start: start.toISOString(),
    });
    expect(JSON.stringify(j)).not.toContain("0912345678");
  });

  it("reports a lapsed hold as EXPIRED", async () => {
    const t = await makeTenant();
    const v = await makeVenue(t.id);
    const c = await makeCourt(t.id, v.id);
    const start = new Date(Date.now() + 86_400_000);
    start.setUTCMinutes(0, 0, 0);
    await insertBooking({
      tenantId: t.id,
      courtId: c.id,
      period: { start, end: new Date(start.getTime() + 3600_000) },
      status: "HOLD",
      holdExpiresAt: new Date(Date.now() - 1000),
      lookupToken: "tok-2",
    });
    expect((await (await call("tok-2")).json()).status).toBe("EXPIRED");
  });
});
