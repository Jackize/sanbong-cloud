"use server";

import { z } from "zod";
import {
  HoldLimitError,
  InvalidBookingError,
  SlotTakenError,
} from "@/server/bookings";
import { startOnlineBooking } from "@/server/payments/service";
import { getSiteTenant } from "@/server/site";

export type BookSlotResult = { ok: true; token: string } | { ok: false; error: string };

const input = z.object({
  slug: z.string().min(1),
  courtId: z.string().uuid(),
  start: z.string().datetime(),
  durationMin: z.coerce.number().int().positive(),
  name: z.string(),
  phone: z.string(),
});

export async function bookSlot(formData: FormData): Promise<BookSlotResult> {
  const parsed = input.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { ok: false, error: "Thông tin đặt sân không hợp lệ" };
  const v = parsed.data;

  const tenant = await getSiteTenant(v.slug);
  if (!tenant || tenant.status === "suspended") {
    return { ok: false, error: "Sân này tạm ngưng nhận đặt online" };
  }
  try {
    const { lookupToken } = await startOnlineBooking(tenant.id, {
      courtId: v.courtId,
      start: new Date(v.start),
      durationMin: v.durationMin,
      customerName: v.name,
      customerPhone: v.phone,
    });
    return { ok: true, token: lookupToken };
  } catch (err) {
    if (err instanceof SlotTakenError) {
      return { ok: false, error: "Giờ này vừa có người đặt, vui lòng chọn giờ khác" };
    }
    if (err instanceof HoldLimitError) {
      return { ok: false, error: "Số điện thoại này đang giữ 2 giờ chưa thanh toán" };
    }
    if (err instanceof InvalidBookingError) return { ok: false, error: err.message };
    console.error("bookSlot failed", err);
    return { ok: false, error: "Có lỗi xảy ra, vui lòng thử lại" };
  }
}
