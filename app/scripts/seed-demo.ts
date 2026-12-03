import { eq } from "drizzle-orm";
import { encryptSecret } from "@/lib/crypto";
import { db, pool } from "@/server/db/client";
import {
  bookings,
  courts,
  payments,
  priceRules,
  pushSubscriptions,
  tenantPaymentConfigs,
  tenants,
  venues,
  type OpeningHours,
} from "@/server/db/schema";

const DAYS = [0, 1, 2, 3, 4, 5, 6];
const allDay = { open: "06:00", close: "23:00" };

/** Resets and recreates the `demo` tenant (no users). Safe to run repeatedly. */
export async function seedDemo(): Promise<{ tenantId: string; venueId: string }> {
  const values = {
    name: "Sân bóng Demo",
    phone: "0901234567",
    status: "active" as const,
    brandColor: "#34d399",
  };
  const [existing] = await db.select().from(tenants).where(eq(tenants.slug, "demo"));
  let tenantId: string;
  if (existing) {
    tenantId = existing.id;
    await db.update(tenants).set(values).where(eq(tenants.id, tenantId));
    await db.delete(payments).where(eq(payments.tenantId, tenantId));
    await db.delete(bookings).where(eq(bookings.tenantId, tenantId));
    await db.delete(priceRules).where(eq(priceRules.tenantId, tenantId));
    await db.delete(courts).where(eq(courts.tenantId, tenantId));
    await db.delete(venues).where(eq(venues.tenantId, tenantId));
    await db.delete(tenantPaymentConfigs).where(eq(tenantPaymentConfigs.tenantId, tenantId));
    await db.delete(pushSubscriptions).where(eq(pushSubscriptions.tenantId, tenantId));
  } else {
    [{ id: tenantId }] = await db
      .insert(tenants)
      .values({ slug: "demo", ...values })
      .returning({ id: tenants.id });
  }

  const openingHours = Object.fromEntries(DAYS.map((d) => [String(d), allDay])) as OpeningHours;
  const [venue] = await db
    .insert(venues)
    .values({
      tenantId,
      name: "Cơ sở Demo",
      address: "123 Đường Demo, Quận 1, TP.HCM",
      phone: "0901234567",
      cancellationPolicy: "Hủy trước 24 giờ được hoàn cọc. Hủy muộn hơn sẽ mất tiền cọc.",
      openingHours,
      allowedDurations: [60, 90],
    })
    .returning({ id: venues.id });

  await db.insert(courts).values([
    { tenantId, venueId: venue.id, name: "Sân 5 A", courtType: "five", sortOrder: 1 },
    { tenantId, venueId: venue.id, name: "Sân 5 B", courtType: "five", sortOrder: 2 },
    { tenantId, venueId: venue.id, name: "Sân 7", courtType: "seven", sortOrder: 3 },
  ]);

  const rule = (courtType: "five" | "seven", start: number, end: number, price: number) => ({
    tenantId,
    venueId: venue.id,
    courtType,
    daysOfWeek: DAYS,
    startMinute: start,
    endMinute: end,
    pricePerHour: price,
  });
  await db.insert(priceRules).values([
    rule("five", 360, 1020, 200000),
    rule("five", 1020, 1380, 300000),
    rule("seven", 360, 1020, 350000),
    rule("seven", 1020, 1380, 500000),
  ]);

  await db.insert(tenantPaymentConfigs).values({
    tenantId,
    payosClientIdEnc: encryptSecret("demo-client-id"),
    payosApiKeyEnc: encryptSecret("demo-api-key"),
    payosChecksumKeyEnc: encryptSecret("demo-checksum-key"),
    depositType: "percent",
    depositValue: 30,
  });
  return { tenantId, venueId: venue.id };
}

if (/seed-demo\.(ts|js)$/.test(process.argv[1] ?? "")) {
  seedDemo()
    .then(({ tenantId }) => console.log(`Seeded demo tenant ${tenantId}`))
    .catch((e) => {
      console.error(e);
      process.exitCode = 1;
    })
    .finally(() => pool.end());
}
