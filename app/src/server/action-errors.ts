import { InvalidBookingError, InvalidTransitionError, SlotTakenError } from "@/server/bookings";
import { ValidationError } from "@/server/venues";
import type { ActionResult } from "@/lib/action-result";

export function pgCode(err: unknown): string | undefined {
  const e = err as { code?: string; cause?: { code?: string } };
  return e?.code ?? e?.cause?.code;
}

/** Maps a domain error to an action result. Unknown errors are logged and hidden. */
export function failure(e: unknown): ActionResult {
  if (e instanceof SlotTakenError) return { ok: false, error: "Giờ này đã có đơn" };
  if (e instanceof InvalidBookingError || e instanceof InvalidTransitionError || e instanceof ValidationError) {
    return { ok: false, error: e.message };
  }
  if (pgCode(e) === "23505") return { ok: false, error: "Dữ liệu đã tồn tại" };
  console.error(e);
  return { ok: false, error: "Đã có lỗi xảy ra, vui lòng thử lại" };
}

export const INVALID_INPUT: ActionResult = { ok: false, error: "Thông tin không hợp lệ" };
