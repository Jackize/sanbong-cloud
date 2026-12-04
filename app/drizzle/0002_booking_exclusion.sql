-- Hand-written: Drizzle cannot express EXCLUDE constraints.
-- (payment_order_code_seq is created in 0001_schema.sql, before the payments table that uses it.)
ALTER TABLE bookings ADD CONSTRAINT bookings_no_overlap
  EXCLUDE USING gist (court_id WITH =, period WITH &&)
  WHERE (status IN ('HOLD','CONFIRMED'));--> statement-breakpoint
ALTER TABLE bookings ADD CONSTRAINT bookings_period_bounds
  CHECK (lower_inc(period) AND NOT upper_inc(period));--> statement-breakpoint
ALTER TABLE price_rules ADD CONSTRAINT price_rules_minutes_valid
  CHECK (start_minute >= 0 AND end_minute <= 1440 AND end_minute > start_minute);--> statement-breakpoint
ALTER TABLE price_rules ADD CONSTRAINT price_rules_price_positive CHECK (price_per_hour > 0);
