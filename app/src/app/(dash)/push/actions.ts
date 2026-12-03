"use server";

import { eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/server/db/client";
import { pushSubscriptions } from "@/server/db/schema";
import { requireUser } from "@/server/session";

const subSchema = z.object({
  endpoint: z.string().url(),
  keys: z.object({ p256dh: z.string().min(1), auth: z.string().min(1) }),
});

export async function subscribePush(sub: unknown): Promise<{ ok: boolean }> {
  const s = await requireUser(["owner", "staff"]);
  const parsed = subSchema.safeParse(sub);
  if (!parsed.success) return { ok: false };
  const { endpoint, keys } = parsed.data;
  const row = { userId: s.userId, tenantId: s.tenantId!, endpoint, p256dh: keys.p256dh, auth: keys.auth };
  await db
    .insert(pushSubscriptions)
    .values(row)
    .onConflictDoUpdate({ target: pushSubscriptions.endpoint, set: row });
  return { ok: true };
}

export async function unsubscribePush(endpoint: string): Promise<{ ok: boolean }> {
  const s = await requireUser(["owner", "staff"]);
  const [r] = await db.select().from(pushSubscriptions).where(eq(pushSubscriptions.endpoint, endpoint));
  if (r && r.userId === s.userId) {
    await db.delete(pushSubscriptions).where(eq(pushSubscriptions.id, r.id));
  }
  return { ok: true };
}
