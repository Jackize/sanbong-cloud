import { and, eq, gte, inArray, lt, sql } from "drizzle-orm";
import { db } from "@/server/db/client";
import { account, bookings, tenants, user, type Tenant } from "@/server/db/schema";
import { auth } from "@/server/auth";
import { RESERVED_SLUGS, isValidSlug } from "@/lib/slug";

export { RESERVED_SLUGS, isValidSlug };

function checkPassword(p: string): void {
  if (p.length < 8 || p.length > 128) throw new Error("Mật khẩu phải từ 8 đến 128 ký tự");
}

async function hashPassword(p: string): Promise<string> {
  checkPassword(p);
  return (await auth.$context).password.hash(p);
}

type Role = "owner" | "staff" | "superadmin";
type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/** Inserts user + credential account using better-auth's own password hasher. */
export async function insertCredentialUser(
  tx: Tx,
  v: { email: string; name: string; hash: string; role: Role; tenantId: string | null },
): Promise<string> {
  const ctx = await auth.$context;
  const id = ctx.generateId({ model: "user" }) || crypto.randomUUID();
  await tx.insert(user).values({
    id,
    name: v.name,
    email: v.email.trim().toLowerCase(),
    emailVerified: true,
    role: v.role,
    tenantId: v.tenantId,
  });
  await tx.insert(account).values({
    id: crypto.randomUUID(),
    accountId: id,
    providerId: "credential",
    userId: id,
    password: v.hash,
  });
  return id;
}

export async function createTenantWithOwner(input: {
  slug: string;
  name: string;
  phone: string;
  ownerEmail: string;
  ownerName: string;
  ownerPassword: string;
}): Promise<{ tenantId: string; userId: string }> {
  if (!isValidSlug(input.slug)) throw new Error("Tên miền con không hợp lệ");
  const hash = await hashPassword(input.ownerPassword);
  return db.transaction(async (tx) => {
    const [t] = await tx
      .insert(tenants)
      .values({ slug: input.slug, name: input.name, phone: input.phone, status: "trial" })
      .returning({ id: tenants.id });
    const userId = await insertCredentialUser(tx, {
      email: input.ownerEmail,
      name: input.ownerName,
      hash,
      role: "owner",
      tenantId: t.id,
    });
    return { tenantId: t.id, userId };
  });
}

export async function createStaffUser(
  tenantId: string,
  input: { email: string; name: string; password: string },
): Promise<string> {
  const hash = await hashPassword(input.password);
  return db.transaction((tx) =>
    insertCredentialUser(tx, { email: input.email, name: input.name, hash, role: "staff", tenantId }),
  );
}

/**
 * Deletes a staff user of `tenantId`. Owners, other tenants' users and the actor themself are never removed.
 * Sessions, credential accounts and push subscriptions go with the user (ON DELETE CASCADE).
 * Returns false when nothing matched.
 */
export async function removeStaffUser(tenantId: string, actorUserId: string, staffUserId: string): Promise<boolean> {
  if (!staffUserId || staffUserId === actorUserId) return false;
  const rows = await db
    .delete(user)
    .where(and(eq(user.id, staffUserId), eq(user.tenantId, tenantId), eq(user.role, "staff")))
    .returning({ id: user.id });
  return rows.length > 0;
}

export async function createSuperadmin(email: string, password: string): Promise<string> {
  const hash = await hashPassword(password);
  return db.transaction((tx) =>
    insertCredentialUser(tx, { email, name: "Superadmin", hash, role: "superadmin", tenantId: null }),
  );
}

/** Returns false when no tenant has this id. */
export async function setTenantStatus(id: string, status: Tenant["status"]): Promise<boolean> {
  const rows = await db.update(tenants).set({ status }).where(eq(tenants.id, id)).returning({ id: tenants.id });
  return rows.length > 0;
}

export async function setTenantPlan(
  id: string,
  input: { plan: string; planExpiresAt: Date | null },
): Promise<boolean> {
  const rows = await db
    .update(tenants)
    .set({ plan: input.plan, planExpiresAt: input.planExpiresAt })
    .where(eq(tenants.id, id))
    .returning({ id: tenants.id });
  return rows.length > 0;
}

export async function getTenantBySlug(slug: string): Promise<Tenant | null> {
  const [row] = await db.select().from(tenants).where(eq(tenants.slug, slug)).limit(1);
  return row ?? null;
}

/** `month` is 'YYYY-MM', interpreted in +07:00. */
export async function listTenantsWithMonthlyCounts(
  month: string,
): Promise<Array<Tenant & { bookingCount: number }>> {
  const m = /^(\d{4})-(\d{2})$/.exec(month);
  if (!m) throw new Error("month must be YYYY-MM");
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const from = new Date(`${month}-01T00:00:00+07:00`);
  const next = mo === 12 ? `${y + 1}-01` : `${y}-${String(mo + 1).padStart(2, "0")}`;
  const to = new Date(`${next}-01T00:00:00+07:00`);
  const counts = await db
    .select({ tenantId: bookings.tenantId, n: sql<number>`count(*)::int` })
    .from(bookings)
    .where(
      and(
        inArray(bookings.status, ["CONFIRMED", "COMPLETED", "NO_SHOW"]),
        gte(sql`lower(${bookings.period})`, from),
        lt(sql`lower(${bookings.period})`, to),
      ),
    )
    .groupBy(bookings.tenantId);
  const byTenant = new Map(counts.map((c) => [c.tenantId, c.n]));
  const all = await db.select().from(tenants).orderBy(tenants.createdAt);
  return all.map((t) => ({ ...t, bookingCount: byTenant.get(t.id) ?? 0 }));
}
