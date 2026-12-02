import { and, eq, gte, inArray, lt, sql } from "drizzle-orm";
import { db } from "@/server/db/client";
import { account, bookings, tenants, user, type Tenant } from "@/server/db/schema";
import { auth } from "@/server/auth";

export const RESERVED_SLUGS = ["app", "www", "api", "admin", "mail", "static"] as const;

const SLUG_RE = /^[a-z0-9](?:[a-z0-9-]{1,30}[a-z0-9])$/;

export function isValidSlug(s: string): boolean {
  return SLUG_RE.test(s) && !(RESERVED_SLUGS as readonly string[]).includes(s);
}

type Role = "owner" | "staff" | "superadmin";
type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/** Inserts user + credential account using better-auth's own password hasher. */
export async function insertCredentialUser(
  tx: Tx,
  v: { email: string; name: string; password: string; role: Role; tenantId: string | null },
): Promise<string> {
  const ctx = await auth.$context;
  const hash = await ctx.password.hash(v.password);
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
    password: hash,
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
  return db.transaction(async (tx) => {
    const [t] = await tx
      .insert(tenants)
      .values({ slug: input.slug, name: input.name, phone: input.phone, status: "trial" })
      .returning({ id: tenants.id });
    const userId = await insertCredentialUser(tx, {
      email: input.ownerEmail,
      name: input.ownerName,
      password: input.ownerPassword,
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
  return db.transaction((tx) => insertCredentialUser(tx, { ...input, role: "staff", tenantId }));
}

export async function createSuperadmin(email: string, password: string): Promise<string> {
  return db.transaction((tx) =>
    insertCredentialUser(tx, { email, name: "Superadmin", password, role: "superadmin", tenantId: null }),
  );
}

export async function setTenantStatus(id: string, status: Tenant["status"]): Promise<void> {
  await db.update(tenants).set({ status }).where(eq(tenants.id, id));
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
