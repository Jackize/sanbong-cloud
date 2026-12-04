import { readFileSync, existsSync } from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { db } from "@/server/db/client";
import { priceRules, tenants } from "@/server/db/schema";
import {
  ValidationError,
  listCourts,
  listPriceRules,
  listVenues,
  replacePriceRules,
  updateBranding,
  upsertCourt,
  upsertVenue,
} from "@/server/venues";
import { resetDb } from "../helpers/db";
import { makeCourt, makeTenant, makeVenue } from "../helpers/factories";

const day = { open: "06:00", close: "23:00" };
const hours = { "0": day, "1": day, "2": day, "3": day, "4": day, "5": day, "6": null };
const venueInput = (over: Record<string, unknown> = {}) => ({
  name: "Cơ sở A",
  address: "1 Lê Lợi",
  phone: "0901234567",
  cancellationPolicy: "Hủy trước 24h",
  openingHours: hours,
  allowedDurations: [60, 90],
  ...over,
});
const rule = (over: Record<string, unknown> = {}) => ({
  courtType: "five" as const,
  courtId: null,
  daysOfWeek: [0, 1, 2, 3, 4, 5, 6],
  startMinute: 360,
  endMinute: 1020,
  pricePerHour: 200000,
  ...over,
});
// 1x1 PNG
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==",
  "base64",
);

beforeEach(async () => {
  await resetDb();
});

describe("upsertVenue", () => {
  it("creates and updates a venue", async () => {
    const t = await makeTenant();
    const v = await upsertVenue(t.id, venueInput());
    expect(v.name).toBe("Cơ sở A");
    const v2 = await upsertVenue(t.id, venueInput({ id: v.id, name: "Cơ sở B", allowedDurations: [120] }));
    expect(v2.id).toBe(v.id);
    expect((await listVenues(t.id)).map((x) => [x.name, x.allowedDurations])).toEqual([["Cơ sở B", [120]]]);
  });

  it("rejects durations outside {60,90,120} and empty sets", async () => {
    const t = await makeTenant();
    await expect(upsertVenue(t.id, venueInput({ allowedDurations: [45] }))).rejects.toThrow(ValidationError);
    await expect(upsertVenue(t.id, venueInput({ allowedDurations: [] }))).rejects.toThrow(ValidationError);
  });

  it("rejects malformed opening hours", async () => {
    const t = await makeTenant();
    for (const bad of [
      { ...hours, "1": { open: "6:00", close: "23:00" } },
      { ...hours, "1": { open: "06:15", close: "23:00" } },
      { ...hours, "1": { open: "06:00", close: "24:30" } },
      { "0": day },
    ]) {
      await expect(upsertVenue(t.id, venueInput({ openingHours: bad }))).rejects.toThrow(ValidationError);
    }
  });

  it("accepts a cross-midnight close", async () => {
    const t = await makeTenant();
    const v = await upsertVenue(t.id, venueInput({ openingHours: { ...hours, "1": { open: "06:00", close: "01:00" } } }));
    expect(v.openingHours["1"]).toEqual({ open: "06:00", close: "01:00" });
  });

  it("cannot read or update another tenant's venue", async () => {
    const a = await makeTenant();
    const b = await makeTenant();
    const vb = await makeVenue(b.id, { name: "của B" });
    expect(await listVenues(a.id)).toEqual([]);
    await expect(upsertVenue(a.id, venueInput({ id: vb.id, name: "chiếm" }))).rejects.toThrow(ValidationError);
    expect((await listVenues(b.id))[0].name).toBe("của B");
  });
});

describe("courts", () => {
  it("upserts and lists courts of the tenant's venue", async () => {
    const t = await makeTenant();
    const v = await makeVenue(t.id);
    const c = await upsertCourt(t.id, { venueId: v.id, name: "Sân 1", courtType: "five", active: true, sortOrder: 1 });
    await upsertCourt(t.id, { id: c.id, venueId: v.id, name: "Sân A", courtType: "seven", active: false, sortOrder: 2 });
    const list = await listCourts(t.id, v.id);
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ name: "Sân A", courtType: "seven", active: false });
  });

  it("rejects bad input and foreign venues/courts", async () => {
    const a = await makeTenant();
    const b = await makeTenant();
    const va = await makeVenue(a.id);
    const vb = await makeVenue(b.id);
    const cb = await makeCourt(b.id, vb.id);
    const base = { venueId: va.id, name: "S", courtType: "five" as const, active: true, sortOrder: 0 };
    await expect(upsertCourt(a.id, { ...base, name: "  " })).rejects.toThrow(ValidationError);
    await expect(upsertCourt(a.id, { ...base, courtType: "nine" as never })).rejects.toThrow(ValidationError);
    await expect(upsertCourt(a.id, { ...base, venueId: vb.id })).rejects.toThrow(ValidationError);
    await expect(upsertCourt(a.id, { ...base, id: cb.id })).rejects.toThrow(ValidationError);
    expect(await listCourts(a.id, vb.id)).toEqual([]);
  });
});

describe("replacePriceRules", () => {
  it("replaces every previous rule", async () => {
    const t = await makeTenant();
    const v = await makeVenue(t.id);
    await replacePriceRules(t.id, v.id, [rule(), rule({ startMinute: 1020, endMinute: 1380, pricePerHour: 300000 })]);
    expect(await listPriceRules(t.id, v.id)).toHaveLength(2);
    await replacePriceRules(t.id, v.id, [rule({ pricePerHour: 250000 })]);
    const after = await listPriceRules(t.id, v.id);
    expect(after.map((r) => r.pricePerHour)).toEqual([250000]);
    await replacePriceRules(t.id, v.id, []);
    expect(await listPriceRules(t.id, v.id)).toEqual([]);
  });

  it("rejects invalid rules and keeps the old set", async () => {
    const t = await makeTenant();
    const v = await makeVenue(t.id);
    await replacePriceRules(t.id, v.id, [rule()]);
    for (const bad of [
      rule({ startMinute: 600, endMinute: 600 }),
      rule({ startMinute: 700, endMinute: 600 }),
      rule({ startMinute: -1 }),
      rule({ endMinute: 1441 }),
      rule({ pricePerHour: 0 }),
      rule({ pricePerHour: 100.5 }),
      rule({ daysOfWeek: [] }),
      rule({ daysOfWeek: [7] }),
    ]) {
      await expect(replacePriceRules(t.id, v.id, [rule({ pricePerHour: 1000 }), bad])).rejects.toThrow(ValidationError);
    }
    expect((await listPriceRules(t.id, v.id)).map((r) => r.pricePerHour)).toEqual([200000]);
  });

  it("is tenant-scoped", async () => {
    const a = await makeTenant();
    const b = await makeTenant();
    const vb = await makeVenue(b.id);
    const cb = await makeCourt(b.id, vb.id);
    const va = await makeVenue(a.id);
    await replacePriceRules(b.id, vb.id, [rule()]);
    await expect(replacePriceRules(a.id, vb.id, [])).rejects.toThrow(ValidationError);
    await expect(replacePriceRules(a.id, va.id, [rule({ courtType: null, courtId: cb.id })])).rejects.toThrow(
      ValidationError,
    );
    expect(await listPriceRules(a.id, vb.id)).toEqual([]);
    expect(await db.select().from(priceRules).where(eq(priceRules.tenantId, b.id))).toHaveLength(1);
  });
});

describe("updateBranding", () => {
  const png = () => new File([PNG], "my photo.png", { type: "image/png" });

  it("rejects an invalid brand colour", async () => {
    const t = await makeTenant();
    await expect(updateBranding(t.id, { name: "X", phone: "0901234567", brandColor: "red" })).rejects.toThrow(
      ValidationError,
    );
    await expect(updateBranding(t.id, { name: "X", phone: "0901234567", brandColor: "#12345" })).rejects.toThrow(
      ValidationError,
    );
  });

  it("updates text fields", async () => {
    const t = await makeTenant();
    await updateBranding(t.id, { name: "Sân Mới", phone: "+84 901 234 567", brandColor: "#FF8800" });
    const [row] = await db.select().from(tenants).where(eq(tenants.id, t.id));
    expect(row).toMatchObject({ name: "Sân Mới", phone: "0901234567", brandColor: "#ff8800" });
  });

  it("stores images under UPLOAD_DIR with a random name, never the client filename", async () => {
    const t = await makeTenant();
    await updateBranding(t.id, { name: "X", phone: "0901234567", brandColor: "#34d399", logo: png() });
    const [row] = await db.select().from(tenants).where(eq(tenants.id, t.id));
    expect(row.logoUrl).toMatch(/^\/uploads\/[0-9a-f-]{36}\.png$/);
    expect(row.logoUrl).not.toContain("photo");
    const file = path.join(process.env.UPLOAD_DIR!, path.basename(row.logoUrl!));
    expect(existsSync(file)).toBe(true);
    expect(readFileSync(file).equals(PNG)).toBe(true);
    expect(row.coverUrl).toBeNull();
  });

  it("rejects non-images, spoofed types and files over 2 MB", async () => {
    const t = await makeTenant();
    const base = { name: "X", phone: "0901234567", brandColor: "#34d399" };
    const html = new File(["<script>alert(1)</script>"], "a.png", { type: "image/png" });
    const gif = new File([PNG], "a.gif", { type: "image/gif" });
    const big = new File([Buffer.concat([PNG, Buffer.alloc(2 * 1024 * 1024)])], "a.png", { type: "image/png" });
    for (const f of [html, gif, big]) {
      await expect(updateBranding(t.id, { ...base, cover: f })).rejects.toThrow(ValidationError);
    }
    const [row] = await db.select().from(tenants).where(eq(tenants.id, t.id));
    expect(row.coverUrl).toBeNull();
  });
});

