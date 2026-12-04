"use server";

import { z } from "zod";
import {
  createManualBooking,
  transitionBooking,
  updateBooking,
} from "@/server/bookings";
import { requireUser } from "@/server/session";
import { INVALID_INPUT, failure } from "@/server/action-errors";
import type { ActionResult } from "@/lib/action-result";

// tenantId always comes from the session; any tenantId in the form data is ignored.

const optionalText = z.string().optional().transform((v) => v ?? undefined);
const money = z.coerce.number().int().min(0).max(100_000_000);
const slot = {
  courtId: z.string().uuid(),
  start: z.string().datetime(),
  durationMin: z.coerce.number().int().positive(),
};

const createSchema = z.object({
  ...slot,
  name: z.string(),
  phone: z.string(),
  source: z.enum(["phone", "walk_in"]),
  totalPrice: z.preprocess((v) => (v === "" ? undefined : v), money.optional()),
  note: optionalText,
});

const blockSchema = z.object({ ...slot, note: optionalText });

const updateSchema = z.object({
  bookingId: z.string().uuid(),
  courtId: z.string().uuid().optional(),
  start: z.string().datetime().optional(),
  durationMin: z.coerce.number().int().positive().optional(),
  name: z.string().optional(),
  phone: z.string().optional(),
  totalPrice: money.optional(),
  note: z.string().optional(),
});

const transitionSchema = z.object({
  bookingId: z.string().uuid(),
  to: z.enum(["CANCELLED", "COMPLETED", "NO_SHOW", "CONFIRMED"]),
});

/** Drops absent form fields so optional zod keys stay undefined. */
function fields(fd: FormData): Record<string, string> {
  const o: Record<string, string> = {};
  for (const [k, v] of fd.entries()) if (typeof v === "string") o[k] = v;
  return o;
}

export async function createBookingAction(fd: FormData): Promise<ActionResult> {
  const s = await requireUser(["owner", "staff"]);
  const p = createSchema.safeParse(fields(fd));
  if (!p.success) return INVALID_INPUT;
  try {
    await createManualBooking(s.tenantId!, s.userId, {
      courtId: p.data.courtId,
      start: new Date(p.data.start),
      durationMin: p.data.durationMin,
      customerName: p.data.name,
      customerPhone: p.data.phone,
      source: p.data.source,
      totalPrice: p.data.totalPrice,
      note: p.data.note?.trim() || undefined,
    });
    return { ok: true };
  } catch (e) {
    return failure(e);
  }
}

export async function blockTimeAction(fd: FormData): Promise<ActionResult> {
  const s = await requireUser(["owner", "staff"]);
  const p = blockSchema.safeParse(fields(fd));
  if (!p.success) return INVALID_INPUT;
  try {
    await createManualBooking(s.tenantId!, s.userId, {
      courtId: p.data.courtId,
      start: new Date(p.data.start),
      durationMin: p.data.durationMin,
      source: "block",
      note: p.data.note?.trim() || undefined,
    });
    return { ok: true };
  } catch (e) {
    return failure(e);
  }
}

export async function updateBookingAction(fd: FormData): Promise<ActionResult> {
  const s = await requireUser(["owner", "staff"]);
  const p = updateSchema.safeParse(fields(fd));
  if (!p.success) return INVALID_INPUT;
  try {
    await updateBooking(s.tenantId!, p.data.bookingId, {
      courtId: p.data.courtId,
      start: p.data.start ? new Date(p.data.start) : undefined,
      durationMin: p.data.durationMin,
      customerName: p.data.name,
      customerPhone: p.data.phone,
      totalPrice: p.data.totalPrice,
      note: p.data.note,
    });
    return { ok: true };
  } catch (e) {
    return failure(e);
  }
}

export async function transitionBookingAction(fd: FormData): Promise<ActionResult> {
  const s = await requireUser(["owner", "staff"]);
  const p = transitionSchema.safeParse(fields(fd));
  if (!p.success) return INVALID_INPUT;
  try {
    await transitionBooking(s.tenantId!, p.data.bookingId, p.data.to);
    return { ok: true };
  } catch (e) {
    return failure(e);
  }
}
