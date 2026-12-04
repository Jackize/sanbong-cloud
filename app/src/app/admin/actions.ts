"use server";

import { randomBytes } from "node:crypto";
import { z } from "zod";
import { requireUser } from "@/server/session";
import { createTenantWithOwner, isValidSlug, setTenantPlan, setTenantStatus } from "@/server/tenants";
import { INVALID_INPUT, failure, pgCode } from "@/server/action-errors";
import type { ActionResult } from "@/lib/action-result";

export type CreateTenantResult =
  | { ok: true; slug: string; ownerEmail: string; tempPassword: string }
  | { ok: false; error: string };

const createSchema = z.object({
  slug: z.string().trim().toLowerCase().refine(isValidSlug),
  name: z.string().trim().min(1).max(100),
  phone: z.string().trim().min(6).max(20),
  ownerName: z.string().trim().min(1).max(80),
  ownerEmail: z.string().trim().toLowerCase().email().max(254),
});

const str = (fd: FormData, k: string) => {
  const v = fd.get(k);
  return typeof v === "string" ? v : "";
};

/** 16 url-safe characters (96 bits). Returned to the caller once; never stored or logged. */
const generatePassword = () => randomBytes(12).toString("base64url");

export async function createTenantAction(fd: FormData): Promise<CreateTenantResult> {
  await requireUser(["superadmin"]);
  const p = createSchema.safeParse({
    slug: str(fd, "slug"),
    name: str(fd, "name"),
    phone: str(fd, "phone"),
    ownerName: str(fd, "ownerName"),
    ownerEmail: str(fd, "ownerEmail"),
  });
  if (!p.success) return INVALID_INPUT as CreateTenantResult;
  const tempPassword = generatePassword();
  try {
    await createTenantWithOwner({
      slug: p.data.slug,
      name: p.data.name,
      phone: p.data.phone,
      ownerEmail: p.data.ownerEmail,
      ownerName: p.data.ownerName,
      ownerPassword: tempPassword,
    });
    return { ok: true, slug: p.data.slug, ownerEmail: p.data.ownerEmail, tempPassword };
  } catch (e) {
    if (pgCode(e) === "23505") return { ok: false, error: "Tên miền con hoặc email đã được sử dụng" };
    return failure(e) as CreateTenantResult;
  }
}

const idSchema = z.string().uuid();
const TENANT_NOT_FOUND: ActionResult = { ok: false, error: "Không tìm thấy chủ sân" };
const statusSchema = z.enum(["trial", "active", "suspended"]);

export async function setTenantStatusAction(tenantId: string, status: string): Promise<ActionResult> {
  await requireUser(["superadmin"]);
  const id = idSchema.safeParse(tenantId);
  const st = statusSchema.safeParse(status);
  if (!id.success || !st.success) return INVALID_INPUT;
  try {
    return (await setTenantStatus(id.data, st.data)) ? { ok: true } : TENANT_NOT_FOUND;
  } catch (e) {
    return failure(e);
  }
}

/**
 * `planExpiresAt`: null/"" (no expiry) or a real calendar date YYYY-MM-DD, meaning the end of that day in +07:00.
 * Anything else (rolled-over dates like 2027-02-31, "2027", datetimes) is undefined = invalid.
 */
function parseExpiry(v: string | null): Date | null | undefined {
  if (v === null || v === "") return null;
  if (typeof v !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return undefined;
  const day = new Date(`${v}T00:00:00Z`);
  if (Number.isNaN(day.getTime()) || day.toISOString().slice(0, 10) !== v) return undefined;
  return new Date(`${v}T23:59:59+07:00`);
}

export async function updatePlanAction(
  tenantId: string,
  input: { plan: string; planExpiresAt: string | null },
): Promise<ActionResult> {
  await requireUser(["superadmin"]);
  const id = idSchema.safeParse(tenantId);
  const plan = z.string().trim().min(1).max(40).safeParse(input?.plan);
  const expires = parseExpiry(input?.planExpiresAt ?? null);
  if (!id.success || !plan.success || expires === undefined) return INVALID_INPUT;
  try {
    return (await setTenantPlan(id.data, { plan: plan.data, planExpiresAt: expires })) ? { ok: true } : TENANT_NOT_FOUND;
  } catch (e) {
    return failure(e);
  }
}
