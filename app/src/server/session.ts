import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { eq } from "drizzle-orm";
import { auth } from "@/server/auth";
import { db } from "@/server/db/client";
import { tenants } from "@/server/db/schema";

const ROLES = ["owner", "staff", "superadmin"] as const;
export type Role = (typeof ROLES)[number];
export type SessionUser = { userId: string; tenantId: string | null; role: Role };

export class AuthError extends Error {
  constructor(
    public code: "FORBIDDEN" | "SUSPENDED",
    message: string,
  ) {
    super(message);
  }
}

/** Pure of Next request context: enforces role + tenant status for an already-resolved user. */
export async function assertRole(u: SessionUser, roles?: Role[]): Promise<SessionUser> {
  // Deny by default: unknown roles and inconsistent role/tenant combinations are rejected.
  const known = (ROLES as readonly string[]).includes(u.role);
  if (!known) throw new AuthError("FORBIDDEN", "Vai trò không hợp lệ");
  if (u.role === "superadmin" ? u.tenantId !== null : !u.tenantId) {
    throw new AuthError("FORBIDDEN", "Tài khoản không hợp lệ");
  }
  if (u.tenantId) {
    const [t] = await db.select({ status: tenants.status }).from(tenants).where(eq(tenants.id, u.tenantId));
    if (!t) throw new AuthError("FORBIDDEN", "Tenant không tồn tại");
    if (t.status === "suspended") throw new AuthError("SUSPENDED", "Tài khoản đang tạm ngưng");
  }
  if (roles && !roles.includes(u.role)) throw new AuthError("FORBIDDEN", "Không đủ quyền");
  return u;
}

export async function requireUser(roles?: Role[]): Promise<SessionUser> {
  const h = await headers();
  const s = await auth.api.getSession({ headers: h });
  if (!s) redirect("/login");
  const u = s.user as typeof s.user & { tenantId?: string | null; role?: Role | null };
  if (!u.role) redirect("/login");
  try {
    return await assertRole({ userId: u.id, tenantId: u.tenantId ?? null, role: u.role }, roles);
  } catch (e) {
    if (e instanceof AuthError && e.code === "SUSPENDED") {
      await auth.api.signOut({ headers: h });
      redirect("/login?error=suspended");
    }
    if (e instanceof AuthError) notFound();
    throw e;
  }
}
