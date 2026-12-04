import { randomUUID } from "node:crypto";
import { db } from "@/server/db/client";
import {
  bookings,
  courts,
  tenants,
  venues,
  type Booking,
  type Court,
  type Tenant,
  type Venue,
} from "@/server/db/schema";

const allDay = { open: "06:00", close: "23:00" };

export async function makeTenant(
  overrides: Partial<typeof tenants.$inferInsert> = {},
): Promise<Tenant> {
  const id = randomUUID().slice(0, 8);
  const [row] = await db
    .insert(tenants)
    .values({ slug: `san-${id}`, name: `San ${id}`, ...overrides })
    .returning();
  return row;
}

export async function makeVenue(
  tenantId: string,
  overrides: Partial<typeof venues.$inferInsert> = {},
): Promise<Venue> {
  const [row] = await db
    .insert(venues)
    .values({
      tenantId,
      name: "Cơ sở 1",
      openingHours: {
        "0": allDay, "1": allDay, "2": allDay, "3": allDay,
        "4": allDay, "5": allDay, "6": allDay,
      },
      ...overrides,
    })
    .returning();
  return row;
}

export async function makeCourt(
  tenantId: string,
  venueId: string,
  overrides: Partial<typeof courts.$inferInsert> = {},
): Promise<Court> {
  const [row] = await db
    .insert(courts)
    .values({ tenantId, venueId, name: "Sân 1", courtType: "five", ...overrides })
    .returning();
  return row;
}

/** Inserts a booking; `period` is a `{ start, end }` pair of Dates. Errors from Postgres propagate. */
export async function insertBooking(
  partial: Pick<typeof bookings.$inferInsert, "tenantId" | "courtId" | "period"> &
    Partial<typeof bookings.$inferInsert>,
): Promise<Booking> {
  const [row] = await db
    .insert(bookings)
    .values({
      customerName: "Khách",
      customerPhone: "0900000000",
      totalPrice: 200000,
      source: "phone",
      status: "CONFIRMED",
      lookupToken: randomUUID(),
      ...partial,
    })
    .returning();
  return row;
}
