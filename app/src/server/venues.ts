import { and, asc, eq, inArray } from "drizzle-orm";
import { db } from "@/server/db/client";
import {
  courts,
  priceRules,
  tenants,
  venues,
  type Court,
  type CourtType,
  type OpeningHours,
  type PriceRule,
  type Venue,
} from "@/server/db/schema";
import { normalizeVnPhone } from "@/lib/phone";
import { removeUpload, saveImage, UploadError } from "@/server/uploads";

export class ValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ValidationError";
  }
}

const COURT_TYPES: CourtType[] = ["five", "seven", "eleven"];
const DURATIONS = [60, 90, 120];
const DAY_KEYS = ["0", "1", "2", "3", "4", "5", "6"] as const;
const HHMM = /^([01]\d|2[0-3]):(00|30)$/;

function checkOpeningHours(h: unknown): OpeningHours {
  if (!h || typeof h !== "object") throw new ValidationError("Giờ mở cửa không hợp lệ");
  const out: Record<string, { open: string; close: string } | null> = {};
  for (const k of DAY_KEYS) {
    const v = (h as Record<string, unknown>)[k];
    if (v === null) {
      out[k] = null;
      continue;
    }
    const { open, close } = (v ?? {}) as { open?: unknown; close?: unknown };
    if (typeof open !== "string" || typeof close !== "string" || !HHMM.test(open) || !HHMM.test(close)) {
      throw new ValidationError("Giờ mở cửa phải theo dạng HH:mm, bước 30 phút");
    }
    out[k] = { open, close };
  }
  return out as OpeningHours;
}

const text = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");

export async function listVenues(tenantId: string): Promise<Venue[]> {
  return db
    .select()
    .from(venues)
    .where(eq(venues.tenantId, tenantId))
    .orderBy(asc(venues.sortOrder), asc(venues.name));
}

export type VenueInput = {
  id?: string;
  name: string;
  address: string;
  phone: string;
  cancellationPolicy: string;
  openingHours: OpeningHours;
  allowedDurations: number[];
};

export async function upsertVenue(tenantId: string, input: VenueInput): Promise<Venue> {
  const name = text(input.name, 80);
  if (!name) throw new ValidationError("Tên cơ sở không được để trống");
  const rawPhone = text(input.phone, 20);
  const phone = rawPhone ? normalizeVnPhone(rawPhone) : "";
  if (phone === null) throw new ValidationError("Số điện thoại không hợp lệ");
  const durations = [...new Set(input.allowedDurations)].sort((a, b) => a - b);
  if (durations.length === 0 || durations.some((d) => !DURATIONS.includes(d))) {
    throw new ValidationError("Độ dài cho phép chỉ gồm 60, 90, 120 phút (chọn ít nhất một)");
  }
  const values = {
    name,
    address: text(input.address, 200) || null,
    phone: phone || null,
    cancellationPolicy: text(input.cancellationPolicy, 1000) || null,
    openingHours: checkOpeningHours(input.openingHours),
    allowedDurations: durations,
  };
  if (!input.id) {
    const [row] = await db.insert(venues).values({ tenantId, ...values }).returning();
    return row;
  }
  const [row] = await db
    .update(venues)
    .set(values)
    .where(and(eq(venues.id, input.id), eq(venues.tenantId, tenantId)))
    .returning();
  if (!row) throw new ValidationError("Không tìm thấy cơ sở");
  return row;
}

export async function listCourts(tenantId: string, venueId: string): Promise<Court[]> {
  return db
    .select()
    .from(courts)
    .where(and(eq(courts.tenantId, tenantId), eq(courts.venueId, venueId)))
    .orderBy(asc(courts.sortOrder), asc(courts.name));
}

async function ownsVenue(tenantId: string, venueId: string): Promise<boolean> {
  const [v] = await db
    .select({ id: venues.id })
    .from(venues)
    .where(and(eq(venues.id, venueId), eq(venues.tenantId, tenantId)));
  return !!v;
}

export async function upsertCourt(
  tenantId: string,
  input: { id?: string; venueId: string; name: string; courtType: CourtType; active: boolean; sortOrder: number },
): Promise<Court> {
  const name = text(input.name, 60);
  if (!name) throw new ValidationError("Tên sân không được để trống");
  if (!COURT_TYPES.includes(input.courtType)) throw new ValidationError("Loại sân không hợp lệ");
  if (!Number.isInteger(input.sortOrder) || Math.abs(input.sortOrder) > 1000) {
    throw new ValidationError("Thứ tự không hợp lệ");
  }
  if (!(await ownsVenue(tenantId, input.venueId))) throw new ValidationError("Không tìm thấy cơ sở");
  const values = { name, courtType: input.courtType, active: !!input.active, sortOrder: input.sortOrder };
  if (!input.id) {
    const [row] = await db
      .insert(courts)
      .values({ tenantId, venueId: input.venueId, ...values })
      .returning();
    return row;
  }
  const [row] = await db
    .update(courts)
    .set(values)
    .where(and(eq(courts.id, input.id), eq(courts.tenantId, tenantId), eq(courts.venueId, input.venueId)))
    .returning();
  if (!row) throw new ValidationError("Không tìm thấy sân");
  return row;
}

export async function listPriceRules(tenantId: string, venueId: string): Promise<PriceRule[]> {
  return db
    .select()
    .from(priceRules)
    .where(and(eq(priceRules.tenantId, tenantId), eq(priceRules.venueId, venueId)))
    .orderBy(asc(priceRules.startMinute), asc(priceRules.pricePerHour));
}

export type PriceRuleInput = Omit<PriceRule, "id" | "tenantId" | "venueId">;

export async function replacePriceRules(
  tenantId: string,
  venueId: string,
  rules: PriceRuleInput[],
): Promise<void> {
  if (!(await ownsVenue(tenantId, venueId))) throw new ValidationError("Không tìm thấy cơ sở");
  const courtIds = [...new Set(rules.map((r) => r.courtId).filter((x): x is string => !!x))];
  if (courtIds.length) {
    const found = await db
      .select({ id: courts.id })
      .from(courts)
      .where(and(eq(courts.tenantId, tenantId), eq(courts.venueId, venueId), inArray(courts.id, courtIds)));
    if (found.length !== courtIds.length) throw new ValidationError("Không tìm thấy sân");
  }
  const rows = rules.map((r) => {
    if (r.courtType && !COURT_TYPES.includes(r.courtType)) throw new ValidationError("Loại sân không hợp lệ");
    if (r.courtType && r.courtId) throw new ValidationError("Mỗi bảng giá chỉ áp dụng cho loại sân hoặc một sân");
    if (!Array.isArray(r.daysOfWeek) || r.daysOfWeek.length === 0 || r.daysOfWeek.some((d) => !Number.isInteger(d) || d < 0 || d > 6)) {
      throw new ValidationError("Chọn ít nhất một ngày trong tuần");
    }
    if (!Number.isInteger(r.startMinute) || !Number.isInteger(r.endMinute) || r.startMinute < 0 || r.startMinute >= r.endMinute || r.endMinute > 1440) {
      throw new ValidationError("Khung giờ giá không hợp lệ (giờ bắt đầu phải trước giờ kết thúc)");
    }
    if (!Number.isInteger(r.pricePerHour) || r.pricePerHour <= 0) {
      throw new ValidationError("Giá mỗi giờ phải lớn hơn 0");
    }
    return {
      tenantId,
      venueId,
      courtType: r.courtType ?? null,
      courtId: r.courtId ?? null,
      daysOfWeek: [...new Set(r.daysOfWeek)].sort(),
      startMinute: r.startMinute,
      endMinute: r.endMinute,
      pricePerHour: r.pricePerHour,
    };
  });
  await db.transaction(async (tx) => {
    await tx.delete(priceRules).where(and(eq(priceRules.tenantId, tenantId), eq(priceRules.venueId, venueId)));
    if (rows.length) await tx.insert(priceRules).values(rows);
  });
}

export async function updateBranding(
  tenantId: string,
  input: { name: string; phone: string; brandColor: string; logo?: File; cover?: File },
): Promise<void> {
  const name = text(input.name, 80);
  if (!name) throw new ValidationError("Tên sân không được để trống");
  const rawPhone = text(input.phone, 20);
  const phone = rawPhone ? normalizeVnPhone(rawPhone) : "";
  if (phone === null) throw new ValidationError("Số điện thoại không hợp lệ");
  if (!/^#[0-9a-f]{6}$/i.test(input.brandColor ?? "")) throw new ValidationError("Màu thương hiệu phải dạng #rrggbb");

  const [before] = await db.select().from(tenants).where(eq(tenants.id, tenantId));
  if (!before) throw new ValidationError("Không tìm thấy tenant");

  const saved: string[] = [];
  try {
    const logoUrl = input.logo ? await saveImage(input.logo) : undefined;
    if (logoUrl) saved.push(logoUrl);
    const coverUrl = input.cover ? await saveImage(input.cover) : undefined;
    if (coverUrl) saved.push(coverUrl);
    await db
      .update(tenants)
      .set({
        name,
        phone: phone || null,
        brandColor: input.brandColor.toLowerCase(),
        ...(logoUrl ? { logoUrl } : {}),
        ...(coverUrl ? { coverUrl } : {}),
      })
      .where(eq(tenants.id, tenantId));
    if (logoUrl) await removeUpload(before.logoUrl);
    if (coverUrl) await removeUpload(before.coverUrl);
  } catch (e) {
    for (const u of saved) await removeUpload(u);
    if (e instanceof UploadError) throw new ValidationError(e.message);
    throw e;
  }
}
