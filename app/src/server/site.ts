import { cache } from "react";
import { and, asc, eq } from "drizzle-orm";
import { db } from "@/server/db/client";
import { courts, payments, venues } from "@/server/db/schema";
import { getTenantBySlug } from "@/server/tenants";

/** Per-request memoized tenant lookup (layout and page share it). */
export const getSiteTenant = cache(getTenantBySlug);

export async function listSiteVenues(tenantId: string) {
  return db
    .select()
    .from(venues)
    .where(eq(venues.tenantId, tenantId))
    .orderBy(asc(venues.sortOrder), asc(venues.name));
}

export async function getSiteVenue(tenantId: string, venueId: string) {
  const [row] = await db
    .select()
    .from(venues)
    .where(and(eq(venues.id, venueId), eq(venues.tenantId, tenantId)));
  return row ?? null;
}

export async function listActiveCourts(tenantId: string, venueId: string) {
  return db
    .select()
    .from(courts)
    .where(and(eq(courts.venueId, venueId), eq(courts.tenantId, tenantId), eq(courts.active, true)))
    .orderBy(asc(courts.sortOrder), asc(courts.name));
}

export async function getPaymentLink(bookingId: string) {
  const [row] = await db
    .select({ checkoutUrl: payments.checkoutUrl, qrCode: payments.qrCode })
    .from(payments)
    .where(eq(payments.bookingId, bookingId))
    .orderBy(asc(payments.orderCode))
    .limit(1);
  return row ?? { checkoutUrl: null, qrCode: null };
}

