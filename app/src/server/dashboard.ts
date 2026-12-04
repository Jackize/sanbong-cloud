import { and, asc, eq } from "drizzle-orm";
import { db } from "@/server/db/client";
import {
  bookings,
  courts,
  tenants,
  user,
  venues,
  type Booking,
  type Tenant,
} from "@/server/db/schema";

export type AttentionItem = Booking & { courtName: string; venueName: string };

/** Every NEEDS_ATTENTION booking of the tenant, oldest first. */
export async function listNeedsAttention(tenantId: string): Promise<AttentionItem[]> {
  const rows = await db
    .select({ booking: bookings, courtName: courts.name, venueName: venues.name })
    .from(bookings)
    .innerJoin(courts, eq(courts.id, bookings.courtId))
    .innerJoin(venues, eq(venues.id, courts.venueId))
    .where(and(eq(bookings.tenantId, tenantId), eq(bookings.status, "NEEDS_ATTENTION")))
    .orderBy(asc(bookings.createdAt));
  return rows.map((r) => ({ ...r.booking, courtName: r.courtName, venueName: r.venueName }));
}

export async function getTenant(tenantId: string): Promise<Tenant | null> {
  const [t] = await db.select().from(tenants).where(eq(tenants.id, tenantId));
  return t ?? null;
}

export async function listStaff(tenantId: string) {
  return db
    .select({ id: user.id, name: user.name, email: user.email })
    .from(user)
    .where(and(eq(user.tenantId, tenantId), eq(user.role, "staff")))
    .orderBy(asc(user.createdAt));
}
