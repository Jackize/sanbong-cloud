import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  customType,
  index,
  integer,
  jsonb,
  pgEnum,
  pgSequence,
  pgTable,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";

export type OpeningHours = Record<
  "0" | "1" | "2" | "3" | "4" | "5" | "6",
  { open: string; close: string } | null
>;

export type DayPeriod = { start: Date; end: Date };

/**
 * Postgres `tstzrange`, always half-open `[start, end)`.
 * TS side: `{ start: Date; end: Date }`. Written as `[iso,iso)`; read by parsing
 * Postgres's text form `["2026-12-02 11:00:00+00","2026-12-02 12:00:00+00")`.
 * The `[)` bounds are enforced by the `bookings_period_bounds` CHECK.
 */
export const tstzrange = customType<{ data: DayPeriod; driverData: string }>({
  dataType: () => "tstzrange",
  toDriver: (v) => `[${v.start.toISOString()},${v.end.toISOString()})`,
  fromDriver: (s) => {
    const m = /^[\[(]"?([^",]+)"?,"?([^",]+)"?[\])]$/.exec(s);
    if (!m) throw new Error(`Cannot parse tstzrange: ${s}`);
    const parse = (t: string) => new Date(/[+-]\d{2}$/.test(t) ? `${t}:00` : t);
    return { start: parse(m[1]), end: parse(m[2]) };
  },
});

export const tenantStatus = pgEnum("tenant_status", ["trial", "active", "suspended"]);
export const userRole = pgEnum("user_role", ["owner", "staff", "superadmin"]);
export const courtType = pgEnum("court_type", ["five", "seven", "eleven"]);
export const sport = pgEnum("sport", ["football"]);
export const bookingSource = pgEnum("booking_source", ["online", "phone", "walk_in", "block"]);
export const bookingStatus = pgEnum("booking_status", [
  "HOLD",
  "CONFIRMED",
  "COMPLETED",
  "NO_SHOW",
  "CANCELLED",
  "EXPIRED",
  "NEEDS_ATTENTION",
]);
export const paymentStatus = pgEnum("payment_status", ["PENDING", "PAID", "CANCELLED"]);
export const depositType = pgEnum("deposit_type", ["percent", "fixed"]);

export const paymentOrderCodeSeq = pgSequence("payment_order_code_seq", { startWith: 100000 });

const id = () => uuid("id").primaryKey().default(sql`gen_random_uuid()`);
const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();

export const tenants = pgTable("tenants", {
  id: id(),
  slug: text("slug").notNull().unique(),
  name: text("name").notNull(),
  phone: text("phone"),
  logoUrl: text("logo_url"),
  coverUrl: text("cover_url"),
  brandColor: text("brand_color").notNull().default("#34d399"),
  plan: text("plan").notNull().default("trial"),
  status: tenantStatus("status").notNull().default("trial"),
  planExpiresAt: timestamp("plan_expires_at", { withTimezone: true }),
  createdAt: createdAt(),
});

// better-auth core tables (ids are text), with tenantId + role on user.
export const user = pgTable("user", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  emailVerified: boolean("email_verified").notNull().default(false),
  image: text("image"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
  tenantId: uuid("tenant_id").references(() => tenants.id),
  role: userRole("role"),
});

export const session = pgTable("session", {
  id: text("id").primaryKey(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  token: text("token").notNull().unique(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .$onUpdate(() => new Date()),
  ipAddress: text("ip_address"),
  userAgent: text("user_agent"),
  userId: text("user_id")
    .notNull()
    .references(() => user.id, { onDelete: "cascade" }),
});

export const account = pgTable("account", {
  id: text("id").primaryKey(),
  accountId: text("account_id").notNull(),
  providerId: text("provider_id").notNull(),
  userId: text("user_id")
    .notNull()
    .references(() => user.id, { onDelete: "cascade" }),
  accessToken: text("access_token"),
  refreshToken: text("refresh_token"),
  idToken: text("id_token"),
  accessTokenExpiresAt: timestamp("access_token_expires_at", { withTimezone: true }),
  refreshTokenExpiresAt: timestamp("refresh_token_expires_at", { withTimezone: true }),
  scope: text("scope"),
  password: text("password"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .$onUpdate(() => new Date()),
});

export const verification = pgTable("verification", {
  id: text("id").primaryKey(),
  identifier: text("identifier").notNull(),
  value: text("value").notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
});

export const venues = pgTable("venues", {
  id: id(),
  tenantId: uuid("tenant_id").notNull().references(() => tenants.id),
  name: text("name").notNull(),
  address: text("address"),
  phone: text("phone"),
  cancellationPolicy: text("cancellation_policy"),
  openingHours: jsonb("opening_hours").$type<OpeningHours>().notNull(),
  allowedDurations: integer("allowed_durations")
    .array()
    .notNull()
    .default(sql`'{60,90,120}'::integer[]`),
  sortOrder: integer("sort_order").notNull().default(0),
});

export const courts = pgTable("courts", {
  id: id(),
  tenantId: uuid("tenant_id").notNull().references(() => tenants.id),
  venueId: uuid("venue_id").notNull().references(() => venues.id),
  name: text("name").notNull(),
  courtType: courtType("court_type").notNull(),
  sport: sport("sport").notNull().default("football"),
  active: boolean("active").notNull().default(true),
  sortOrder: integer("sort_order").notNull().default(0),
});

export const priceRules = pgTable("price_rules", {
  id: id(),
  tenantId: uuid("tenant_id").notNull().references(() => tenants.id),
  venueId: uuid("venue_id").notNull().references(() => venues.id),
  courtType: courtType("court_type"),
  courtId: uuid("court_id").references(() => courts.id),
  daysOfWeek: integer("days_of_week").array().notNull(), // 0=CN … 6=T7
  startMinute: integer("start_minute").notNull(),
  endMinute: integer("end_minute").notNull(),
  pricePerHour: integer("price_per_hour").notNull(),
});

export const bookings = pgTable(
  "bookings",
  {
    id: id(),
    tenantId: uuid("tenant_id").notNull().references(() => tenants.id),
    courtId: uuid("court_id").notNull().references(() => courts.id),
    period: tstzrange("period").notNull(),
    customerName: text("customer_name").notNull(),
    customerPhone: text("customer_phone").notNull(),
    totalPrice: integer("total_price").notNull(),
    depositAmount: integer("deposit_amount").notNull().default(0),
    source: bookingSource("source").notNull(),
    status: bookingStatus("status").notNull(),
    attentionReason: text("attention_reason").$type<"late_payment_slot_taken" | "amount_mismatch">(),
    holdExpiresAt: timestamp("hold_expires_at", { withTimezone: true }),
    lookupToken: text("lookup_token").notNull().unique(),
    note: text("note"),
    createdByUserId: text("created_by_user_id"),
    createdAt: createdAt(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (t) => [index("bookings_tenant_status_idx").on(t.tenantId, t.status)],
);

export const payments = pgTable("payments", {
  id: id(),
  tenantId: uuid("tenant_id").notNull().references(() => tenants.id),
  bookingId: uuid("booking_id").notNull().references(() => bookings.id),
  orderCode: bigint("order_code", { mode: "number" })
    .notNull()
    .unique()
    .default(sql`nextval('payment_order_code_seq')`),
  amount: integer("amount").notNull(),
  status: paymentStatus("status").notNull().default("PENDING"),
  checkoutUrl: text("checkout_url"),
  qrCode: text("qr_code"),
  rawWebhook: jsonb("raw_webhook"),
  paidAt: timestamp("paid_at", { withTimezone: true }),
});

export const tenantPaymentConfigs = pgTable("tenant_payment_configs", {
  tenantId: uuid("tenant_id").primaryKey().references(() => tenants.id),
  payosClientIdEnc: text("payos_client_id_enc").notNull(),
  payosApiKeyEnc: text("payos_api_key_enc").notNull(),
  payosChecksumKeyEnc: text("payos_checksum_key_enc").notNull(),
  depositType: depositType("deposit_type").notNull().default("percent"),
  depositValue: integer("deposit_value").notNull().default(30),
});

export const pushSubscriptions = pgTable("push_subscriptions", {
  id: id(),
  userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
  tenantId: uuid("tenant_id").notNull().references(() => tenants.id),
  endpoint: text("endpoint").notNull().unique(),
  p256dh: text("p256dh").notNull(),
  auth: text("auth").notNull(),
});

export type Tenant = typeof tenants.$inferSelect;
export type Venue = typeof venues.$inferSelect;
export type Court = typeof courts.$inferSelect;
export type PriceRule = typeof priceRules.$inferSelect;
export type Booking = typeof bookings.$inferSelect;
export type Payment = typeof payments.$inferSelect;
export type CourtType = (typeof courtType.enumValues)[number];
export type Role = (typeof userRole.enumValues)[number];
export type BookingStatus = (typeof bookingStatus.enumValues)[number];
