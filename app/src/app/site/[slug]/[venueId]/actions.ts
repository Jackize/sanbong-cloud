"use server";

import { headers } from "next/headers";
import { z } from "zod";
import {
  HoldLimitError,
  InvalidBookingError,
  SlotTakenError,
} from "@/server/bookings";
import { startOnlineBooking } from "@/server/payments/service";
import { getSiteTenant } from "@/server/site";
import { clientIp, createRateLimiter } from "@/server/rate-limit";

export type BookSlotResult = { ok: true; token: string } | { ok: false; error: string };

const input = z.object({
  slug: z.string().min(1),
  courtId: z.string().uuid(),
  start: z.string().datetime(),
  durationMin: z.coerce.number().int().positive(),
  name: z.string(),
  phone: z.string(),
});

// Each attempt can create a HOLD and a payOS link: at most 5 attempts per IP per 10 minutes.
const holdLimiter = createRateLimiter({ limit: 5, windowMs: 10 * 60_000 });

export async function bookSlot(formData: FormData): Promise<BookSlotResult> {
  const parsed = input.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { ok: false, error: "Thông tin đặt sân không hợp lệ" };
  const v = parsed.data;

  if (!holdLimiter.hit(clientIp(await headers()))) {
    return { ok: false, error: "Bạn đã thử đặt quá nhiều lần. Vui lòng đợi khoảng 10 phút rồi thử lại, hoặc gọi chủ sân." };
  }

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
