"use server";

import { z } from "zod";
import { requireUser } from "@/server/session";
import { savePaymentConfig } from "@/server/payments/service";
import { createStaffUser, removeStaffUser } from "@/server/tenants";
import {
  replacePriceRules,
  updateBranding,
  upsertCourt,
  upsertVenue,
  type PriceRuleInput,
} from "@/server/venues";
import { INVALID_INPUT, failure, pgCode } from "@/server/action-errors";
import type { ActionResult } from "@/lib/action-result";

// tenantId always comes from the session; any tenantId in the form data is ignored.

const str = (fd: FormData, k: string) => {
  const v = fd.get(k);
  return typeof v === "string" ? v : "";
};
const file = (fd: FormData, k: string) => {
  const v = fd.get(k);
  return v instanceof File && v.size > 0 ? v : undefined;
};
const strings = (fd: FormData) => Object.fromEntries([...fd.entries()].filter(([, v]) => typeof v === "string"));

export async function saveVenueAction(fd: FormData): Promise<ActionResult> {
  const s = await requireUser(["owner", "staff"]);
  const openingHours = Object.fromEntries(
    [0, 1, 2, 3, 4, 5, 6].map((d) => [
      String(d),
      fd.get(`closed_${d}`) ? null : { open: str(fd, `open_${d}`), close: str(fd, `close_${d}`) },
    ]),
  );
  try {
    await upsertVenue(s.tenantId!, {
      id: str(fd, "venueId") || undefined,
      name: str(fd, "name"),
      address: str(fd, "address"),
      phone: str(fd, "phone"),
      cancellationPolicy: str(fd, "cancellationPolicy"),
      openingHours: openingHours as never,
      allowedDurations: fd.getAll("duration").map((v) => Number(v)),
    });
    return { ok: true };
  } catch (e) {
    return failure(e);
  }
}

export async function saveCourtAction(fd: FormData): Promise<ActionResult> {
  const s = await requireUser(["owner", "staff"]);
  try {
    await upsertCourt(s.tenantId!, {
      id: str(fd, "courtId") || undefined,
      venueId: str(fd, "venueId"),
      name: str(fd, "name"),
      courtType: str(fd, "courtType") as never,
      active: fd.get("active") === "on",
      sortOrder: Number(str(fd, "sortOrder") || 0),
    });
    return { ok: true };
  } catch (e) {
    return failure(e);
  }
}

const ruleSchema = z.object({
  target: z.string(),
  daysOfWeek: z.array(z.number()),
  startMinute: z.number(),
  endMinute: z.number(),
  pricePerHour: z.number(),
});

export async function savePricesAction(fd: FormData): Promise<ActionResult> {
  const s = await requireUser(["owner", "staff"]);
  let parsed: z.infer<typeof ruleSchema>[];
  try {
    parsed = z.array(ruleSchema).parse(JSON.parse(str(fd, "rules")));
  } catch {
    return INVALID_INPUT;
  }
  const rules: PriceRuleInput[] = parsed.map((r) => ({
    courtType: r.target.startsWith("type:") ? (r.target.slice(5) as never) : null,
    courtId: r.target.startsWith("court:") ? r.target.slice(6) : null,
    daysOfWeek: r.daysOfWeek,
    startMinute: r.startMinute,
    endMinute: r.endMinute,
    pricePerHour: r.pricePerHour,
  }));
  try {
    await replacePriceRules(s.tenantId!, str(fd, "venueId"), rules);
    return { ok: true };
  } catch (e) {
    return failure(e);
  }
}

export async function saveBrandingAction(fd: FormData): Promise<ActionResult> {
  const s = await requireUser(["owner", "staff"]);
  try {
    await updateBranding(s.tenantId!, {
      name: str(fd, "name"),
      phone: str(fd, "phone"),
      brandColor: str(fd, "brandColor"),
      logo: file(fd, "logo"),
      cover: file(fd, "cover"),
    });
    return { ok: true };
  } catch (e) {
    return failure(e);
  }
}

const paymentSchema = z
  .object({
    clientId: z.string().trim().min(1),
    apiKey: z.string().trim().min(1),
    checksumKey: z.string().trim().min(1),
    depositType: z.enum(["percent", "fixed"]),
    depositValue: z.coerce.number().int().positive(),
  })
  .refine((v) => (v.depositType === "percent" ? v.depositValue <= 100 : v.depositValue <= 100_000_000));

export async function savePaymentAction(fd: FormData): Promise<ActionResult> {
  const s = await requireUser(["owner"]);
  const p = paymentSchema.safeParse(strings(fd));
  if (!p.success) return { ok: false, error: "Vui lòng nhập đủ khóa payOS và mức cọc hợp lệ" };
  try {
    await savePaymentConfig(s.tenantId!, p.data);
    return { ok: true };
  } catch (e) {
    if (e instanceof Error && e.message === "Khóa payOS không hợp lệ") return { ok: false, error: e.message };
    return failure(e);
  }
}

const staffSchema = z.object({
  email: z.string().trim().email(),
  name: z.string().trim().min(1).max(80),
  password: z.string().min(8).max(128),
});

export async function createStaffAction(fd: FormData): Promise<ActionResult> {
  const s = await requireUser(["owner"]);
  const p = staffSchema.safeParse(strings(fd));
  if (!p.success) {
    const pw = p.error.issues.some((i) => i.path[0] === "password");
    return { ok: false, error: pw ? "Mật khẩu phải từ 8 đến 128 ký tự" : "Email hoặc tên không hợp lệ" };
  }
  try {
    await createStaffUser(s.tenantId!, p.data);
    return { ok: true };
  } catch (e) {
    if (pgCode(e) === "23505") return { ok: false, error: "Email đã được sử dụng" };
    return failure(e);
  }
}

export async function removeStaffAction(fd: FormData): Promise<ActionResult> {
  const s = await requireUser(["owner"]);
  const userId = str(fd, "userId");
  try {
    const removed = await removeStaffUser(s.tenantId!, s.userId, userId);
    return removed ? { ok: true } : { ok: false, error: "Không tìm thấy nhân viên" };
  } catch (e) {
    return failure(e);
  }
}
