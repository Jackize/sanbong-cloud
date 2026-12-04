import { beforeEach, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { db } from "@/server/db/client";
import { account, tenants, user } from "@/server/db/schema";
import { auth } from "@/server/auth";
import { createTenantWithOwner, getTenantBySlug } from "@/server/tenants";
import { resetDb } from "../helpers/db";
import type { SessionUser } from "@/server/session";

const mocks = vi.hoisted(() => ({ requireUser: vi.fn() }));
vi.mock("@/server/session", async () => {
  const actual = await vi.importActual<typeof import("@/server/session")>("@/server/session");
  return { ...actual, requireUser: mocks.requireUser };
});

import {
  createTenantAction,
  setTenantStatusAction,
  updatePlanAction,
} from "@/app/admin/actions";

let session: SessionUser;
async function as(role: SessionUser["role"], tenantId: string | null) {
  const actual = await vi.importActual<typeof import("@/server/session")>("@/server/session");
  session = { userId: "u1", tenantId, role };
  mocks.requireUser.mockImplementation(async (roles?: SessionUser["role"][]) =>
    actual.assertRole(session, roles),
  );
}
const form = (o: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(o)) f.set(k, v);
  return f;
};
const newTenantForm = (over: Record<string, string> = {}) =>
  form({
    slug: "sanabc",
    name: "Sân ABC",
    phone: "0901234567",
    ownerName: "Chủ sân",
    ownerEmail: "Owner@abc.vn",
    ...over,
  });

async function existingTenant() {
  const { tenantId } = await createTenantWithOwner({
    slug: "sanxyz",
    name: "Sân XYZ",
    phone: "0900000000",
    ownerEmail: "owner@xyz.vn",
    ownerName: "Chủ XYZ",
    ownerPassword: "matkhau-12345",
  });
  return tenantId;
}

beforeEach(async () => {
  await resetDb();
  mocks.requireUser.mockReset();
});

describe("admin actions", () => {
  it("blocks an owner from creating a tenant", async () => {
    const tenantId = await existingTenant();
    await as("owner", tenantId);
    await expect(createTenantAction(newTenantForm())).rejects.toThrow();
    expect(await getTenantBySlug("sanabc")).toBeNull();
  });

  it("lets a superadmin create a tenant and returns a one-time password that logs the owner in", async () => {
    await as("superadmin", null);
    const res = await createTenantAction(newTenantForm());
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.slug).toBe("sanabc");
    expect(res.ownerEmail).toBe("owner@abc.vn");
    expect(res.tempPassword.length).toBeGreaterThanOrEqual(8);
    expect(res.tempPassword.length).toBeLessThanOrEqual(128);

    const t = await getTenantBySlug("sanabc");
    expect(t).toMatchObject({ name: "Sân ABC", phone: "0901234567", status: "trial" });
    const [u] = await db.select().from(user).where(eq(user.email, "owner@abc.vn"));
    expect(u).toMatchObject({ role: "owner", tenantId: t!.id });
    const [acc] = await db.select().from(account).where(eq(account.userId, u.id));
    expect(acc.password).toBeTruthy();
    expect(acc.password).not.toContain(res.tempPassword);
    const login = await auth.api.signInEmail({ body: { email: "owner@abc.vn", password: res.tempPassword } });
    expect(login.user.id).toBe(u.id);
  });

  it("generates a different password each time", async () => {
    await as("superadmin", null);
    const a = await createTenantAction(newTenantForm());
    const b = await createTenantAction(newTenantForm({ slug: "sanabd", ownerEmail: "b@abc.vn" }));
    expect(a.ok && b.ok && a.tempPassword !== b.tempPassword).toBe(true);
  });

  it("rejects reserved/invalid slugs, duplicates and bad input without leaking details", async () => {
    await as("superadmin", null);
    for (const slug of ["admin", "Bad Slug", "a"]) {
      expect(await createTenantAction(newTenantForm({ slug }))).toMatchObject({ ok: false });
    }
    expect(await createTenantAction(newTenantForm({ ownerEmail: "not-an-email" }))).toMatchObject({ ok: false });
    expect(await createTenantAction(newTenantForm({ name: "  " }))).toMatchObject({ ok: false });
    expect((await createTenantAction(newTenantForm())).ok).toBe(true);
    expect(await createTenantAction(newTenantForm({ ownerEmail: "other@abc.vn" }))).toMatchObject({ ok: false });
    expect(await createTenantAction(newTenantForm({ slug: "sanabd" }))).toMatchObject({ ok: false });
    expect(await db.select().from(tenants)).toHaveLength(1);
  });

  it("suspends a tenant: status changes and its owner is denied by requireUser", async () => {
    const tenantId = await existingTenant();
    await as("superadmin", null);
    expect(await setTenantStatusAction(tenantId, "suspended")).toEqual({ ok: true });
    expect((await getTenantBySlug("sanxyz"))!.status).toBe("suspended");

    await as("owner", tenantId);
    await expect(mocks.requireUser(["owner"])).rejects.toThrow();

    await as("superadmin", null);
    expect(await setTenantStatusAction(tenantId, "active")).toEqual({ ok: true });
    expect((await getTenantBySlug("sanxyz"))!.status).toBe("active");
    await as("owner", tenantId);
    await expect(mocks.requireUser(["owner"])).resolves.toMatchObject({ tenantId });
  });

  it("blocks non-superadmins from changing status or plan", async () => {
    const tenantId = await existingTenant();
    for (const role of ["owner", "staff"] as const) {
      await as(role, tenantId);
      await expect(setTenantStatusAction(tenantId, "suspended")).rejects.toThrow();
      await expect(updatePlanAction(tenantId, { plan: "pro", planExpiresAt: null })).rejects.toThrow();
    }
    const t = await getTenantBySlug("sanxyz");
    expect(t).toMatchObject({ status: "trial", plan: "trial" });
  });

  it("rejects an unknown status or tenant id", async () => {
    await as("superadmin", null);
    expect(await setTenantStatusAction("not-a-uuid", "active")).toMatchObject({ ok: false });
    expect(await setTenantStatusAction(await existingTenant(), "bogus" as never)).toMatchObject({ ok: false });
  });

  it("updates plan and expiry (superadmin only), accepting null and date strings", async () => {
    const tenantId = await existingTenant();
    await as("superadmin", null);
    expect(await updatePlanAction(tenantId, { plan: "pro", planExpiresAt: "2027-01-31" })).toEqual({ ok: true });
    let t = await getTenantBySlug("sanxyz");
    expect(t!.plan).toBe("pro");
    expect(t!.planExpiresAt!.toISOString()).toBe("2027-01-31T16:59:59.000Z");
    expect(await updatePlanAction(tenantId, { plan: "pro", planExpiresAt: null })).toEqual({ ok: true });
    t = await getTenantBySlug("sanxyz");
    expect(t!.planExpiresAt).toBeNull();
    expect(await updatePlanAction(tenantId, { plan: "", planExpiresAt: null })).toMatchObject({ ok: false });
    expect(await updatePlanAction(tenantId, { plan: "pro", planExpiresAt: "garbage" })).toMatchObject({ ok: false });
  });

  it("rejects rolled-over or loose expiry dates and leaves the plan unchanged", async () => {
    const tenantId = await existingTenant();
    await as("superadmin", null);
    for (const planExpiresAt of ["2027-02-31", "2027-13-01", "2027-00-10", "2027", "2027-1-5", "2027-01-31T10:00:00Z"]) {
      expect(await updatePlanAction(tenantId, { plan: "pro", planExpiresAt })).toMatchObject({ ok: false });
    }
    expect(await updatePlanAction(tenantId, { plan: "pro", planExpiresAt: "2028-02-29" })).toEqual({ ok: true });
    const t = await getTenantBySlug("sanxyz");
    expect(t!.planExpiresAt!.toISOString()).toBe("2028-02-29T16:59:59.000Z");
  });

  it("reports an error for a tenant id that does not exist", async () => {
    await as("superadmin", null);
    const missing = "00000000-0000-4000-8000-000000000000";
    expect(await setTenantStatusAction(missing, "suspended")).toMatchObject({ ok: false });
    expect(await updatePlanAction(missing, { plan: "pro", planExpiresAt: null })).toMatchObject({ ok: false });
  });
});
