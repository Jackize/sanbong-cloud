import { beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { db } from "@/server/db/client";
import { account, user } from "@/server/db/schema";
import { auth } from "@/server/auth";
import {
  createStaffUser,
  createSuperadmin,
  createTenantWithOwner,
  getTenantBySlug,
  isValidSlug,
  listTenantsWithMonthlyCounts,
  setTenantStatus,
} from "@/server/tenants";
import { assertRole } from "@/server/session";
import { resetDb } from "../helpers/db";
import { insertBooking, makeCourt, makeTenant, makeVenue } from "../helpers/factories";

const input = {
  slug: "sanabc",
  name: "Sân ABC",
  phone: "0901234567",
  ownerEmail: "owner@abc.vn",
  ownerName: "Chủ sân",
  ownerPassword: "matkhau-12345",
};

beforeEach(resetDb);

describe("isValidSlug", () => {
  it("validates", () => {
    expect(isValidSlug("sanabc")).toBe(true);
    expect(isValidSlug("san-abc-1")).toBe(true);
    expect(isValidSlug("-abc")).toBe(false);
    expect(isValidSlug("abc-")).toBe(false);
    expect(isValidSlug("a")).toBe(false);
    expect(isValidSlug("ABC")).toBe(false);
    for (const s of ["app", "www", "api", "admin", "mail", "static"]) expect(isValidSlug(s)).toBe(false);
  });
});

describe("createTenantWithOwner", () => {
  it("creates a trial tenant and an owner who can sign in", async () => {
    const { tenantId, userId } = await createTenantWithOwner(input);
    const t = await getTenantBySlug("sanabc");
    expect(t?.id).toBe(tenantId);
    expect(t?.status).toBe("trial");
    const [u] = await db.select().from(user).where(eq(user.id, userId));
    expect(u).toMatchObject({ role: "owner", tenantId });
    const [a] = await db.select().from(account).where(eq(account.userId, userId));
    expect(a).toMatchObject({ providerId: "credential", accountId: userId });
    const res = await auth.api.signInEmail({
      body: { email: input.ownerEmail, password: input.ownerPassword },
    });
    expect(res.user.id).toBe(userId);
    await expect(
      auth.api.signInEmail({ body: { email: input.ownerEmail, password: "sai-mat-khau" } }),
    ).rejects.toThrow();
  });

  it("rejects duplicate, reserved and invalid slugs without leaving rows", async () => {
    await createTenantWithOwner(input);
    await expect(
      createTenantWithOwner({ ...input, ownerEmail: "other@abc.vn" }),
    ).rejects.toThrow();
    await expect(
      createTenantWithOwner({ ...input, slug: "app", ownerEmail: "x@abc.vn" }),
    ).rejects.toThrow();
    expect(await db.select().from(user)).toHaveLength(1);
  });

  it("rolls back the tenant when the owner email already exists", async () => {
    await createTenantWithOwner(input);
    await expect(createTenantWithOwner({ ...input, slug: "sanxyz" })).rejects.toThrow();
    expect(await getTenantBySlug("sanxyz")).toBeNull();
  });
});

describe("password validation", () => {
  it("rejects short and overlong passwords", async () => {
    await expect(createTenantWithOwner({ ...input, ownerPassword: "12345" })).rejects.toThrow();
    await expect(createTenantWithOwner({ ...input, ownerPassword: "x".repeat(129) })).rejects.toThrow();
    expect(await getTenantBySlug("sanabc")).toBeNull();
    const { tenantId } = await createTenantWithOwner(input);
    await expect(
      createStaffUser(tenantId, { email: "nv@abc.vn", name: "NV", password: "12345" }),
    ).rejects.toThrow();
    await expect(createSuperadmin("sa@x.vn", "12345")).rejects.toThrow();
  });
});

describe("createStaffUser", () => {
  it("creates a staff who can sign in", async () => {
    const { tenantId } = await createTenantWithOwner(input);
    const id = await createStaffUser(tenantId, { email: "nv@abc.vn", name: "NV", password: "nhanvien-123" });
    const [u] = await db.select().from(user).where(eq(user.id, id));
    expect(u).toMatchObject({ role: "staff", tenantId });
    const res = await auth.api.signInEmail({ body: { email: "nv@abc.vn", password: "nhanvien-123" } });
    expect(res.user.id).toBe(id);
  });
});

describe("setTenantStatus", () => {
  it("updates status", async () => {
    const t = await makeTenant();
    await setTenantStatus(t.id, "suspended");
    expect((await getTenantBySlug(t.slug))?.status).toBe("suspended");
    expect(await getTenantBySlug("nope")).toBeNull();
  });
});

describe("listTenantsWithMonthlyCounts", () => {
  it("counts only CONFIRMED/COMPLETED/NO_SHOW bookings starting in the +07:00 month", async () => {
    const t = await makeTenant();
    const v = await makeVenue(t.id);
    const c = await makeCourt(t.id, v.id);
    await makeTenant(); // zero bookings
    const mk = (start: string, status: "CONFIRMED" | "COMPLETED" | "NO_SHOW" | "CANCELLED" | "HOLD") =>
      insertBooking({
        tenantId: t.id,
        courtId: c.id,
        period: { start: new Date(start), end: new Date(new Date(start).getTime() + 3600_000) },
        status,
      });
    await mk("2026-12-05T10:00:00+07:00", "CONFIRMED");
    await mk("2026-12-06T10:00:00+07:00", "COMPLETED");
    await mk("2026-12-07T10:00:00+07:00", "NO_SHOW");
    await mk("2026-12-08T10:00:00+07:00", "CANCELLED");
    await mk("2026-12-09T10:00:00+07:00", "HOLD");
    await mk("2026-12-01T00:30:00+07:00", "CONFIRMED"); // Nov 30 17:30 UTC, still December in +07
    await mk("2026-11-30T23:30:00+07:00", "CONFIRMED"); // November
    await mk("2027-01-01T00:00:00+07:00", "CONFIRMED"); // January
    const rows = await listTenantsWithMonthlyCounts("2026-12");
    expect(rows).toHaveLength(2);
    expect(rows.find((r) => r.id === t.id)?.bookingCount).toBe(4);
    expect(rows.find((r) => r.id !== t.id)?.bookingCount).toBe(0);
    expect((await listTenantsWithMonthlyCounts("2026-11")).find((r) => r.id === t.id)?.bookingCount).toBe(1);
  });
});

describe("assertRole", () => {
  let owner: { userId: string; tenantId: string; role: "owner" };
  beforeEach(async () => {
    owner = { userId: "u", tenantId: (await makeTenant()).id, role: "owner" };
  });
  it("returns the user when allowed or no roles given", async () => {
    expect(await assertRole(owner, undefined)).toEqual(owner);
    expect(await assertRole(owner, ["owner", "staff"])).toEqual(owner);
  });
  it("denies wrong role", async () => {
    await expect(assertRole(owner, ["superadmin"])).rejects.toMatchObject({ code: "FORBIDDEN" });
  });
  it("denies users of a suspended tenant", async () => {
    const t = await makeTenant({ status: "suspended" });
    await expect(assertRole({ ...owner, tenantId: t.id }, ["owner"])).rejects.toMatchObject({
      code: "SUSPENDED",
    });
  });
  it("denies unknown roles and inconsistent role/tenant combos", async () => {
    const tid = (await makeTenant()).id;
    await expect(assertRole({ userId: "u", tenantId: tid, role: "god" as never })).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(assertRole({ userId: "u", tenantId: null, role: "owner" })).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(assertRole({ userId: "u", tenantId: null, role: "staff" })).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(assertRole({ userId: "u", tenantId: tid, role: "superadmin" })).rejects.toMatchObject({ code: "FORBIDDEN" });
  });
  it("lets superadmin (no tenant) through", async () => {
    const sa = { userId: "s", tenantId: null, role: "superadmin" as const };
    expect(await assertRole(sa, ["superadmin"])).toEqual(sa);
  });
});
