import Link from "next/link";
import { requireUser } from "@/server/session";
import { listBookingsForDay, listOffWindowBookings } from "@/server/bookings";
import { listCourts, listPriceRules, listVenues } from "@/server/venues";
import { listNeedsAttention } from "@/server/dashboard";
import { currentOperatingDate, operatingWindow, formatLocalDay } from "@/lib/time";
import { AutoRefresh } from "@/components/auto-refresh";
import { AttentionBanner } from "@/components/attention-banner";
import { CalendarToolbar } from "@/components/calendar-toolbar";
import { DayCalendar, type CalBooking } from "@/components/day-calendar";
import { OffWindowList } from "@/components/off-window-list";

const isDate = (s: string | undefined): s is string =>
  !!s && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`)) && new Date(`${s}T00:00:00Z`).toISOString().startsWith(s);

export default async function CalendarPage({
  searchParams,
}: {
  searchParams: Promise<{ venue?: string; date?: string }>;
}) {
  const s = await requireUser(["owner", "staff"]);
  const tenantId = s.tenantId!;
  const sp = await searchParams;
  const [venues, attention] = await Promise.all([listVenues(tenantId), listNeedsAttention(tenantId)]);

  const banner = (
    <AttentionBanner
      items={attention.map((a) => ({
        id: a.id,
        name: a.customerName,
        phone: a.customerPhone,
        courtName: a.courtName,
        venueName: a.venueName,
        startMs: a.period.start.getTime(),
        endMs: a.period.end.getTime(),
        deposit: a.depositAmount,
        reason: a.attentionReason,
      }))}
    />
  );

  if (venues.length === 0) {
    return (
      <>
        {banner}
        <div className="rounded-lg border border-border p-4 text-sm">
          <p>Bạn chưa tạo cơ sở nào.</p>
          <Link href="/settings/venue?venue=new" className="mt-2 inline-block text-primary underline">
            Thêm cơ sở đầu tiên
          </Link>
        </div>
      </>
    );
  }

  const venue = venues.find((v) => v.id === sp.venue) ?? venues[0];
  const today = currentOperatingDate(venue.openingHours);
  const date = isDate(sp.date) ? sp.date : today;
  const win = operatingWindow(venue.openingHours, date);

  const [courts, rules, rows, offWindow] = await Promise.all([
    listCourts(tenantId, venue.id),
    listPriceRules(tenantId, venue.id),
    listBookingsForDay(tenantId, venue.id, date),
    listOffWindowBookings(tenantId, venue.id, date),
  ]);

  const bookings: CalBooking[] = rows
    .filter((b) => ["HOLD", "CONFIRMED", "COMPLETED", "NO_SHOW"].includes(b.status))
    .map((b) => ({
      id: b.id,
      courtId: b.courtId,
      startMs: b.period.start.getTime(),
      endMs: b.period.end.getTime(),
      status: b.status as CalBooking["status"],
      source: b.source,
      name: b.customerName,
      phone: b.customerPhone,
      total: b.totalPrice,
      deposit: b.depositAmount,
      note: b.note ?? "",
    }));

  return (
    <>
      <AutoRefresh />
      {banner}
      <CalendarToolbar
        venues={venues.map((v) => ({ id: v.id, name: v.name }))}
        venueId={venue.id}
        date={date}
        today={today}
      />
      <h1 className="mb-2 text-sm text-muted-foreground">
        {venue.name} · {formatLocalDay(new Date(`${date}T12:00:00+07:00`))}
      </h1>
      <OffWindowList
        items={offWindow.map((b) => ({
          id: b.id,
          courtName: b.court.name,
          courtActive: b.court.active,
          startMs: b.period.start.getTime(),
          endMs: b.period.end.getTime(),
          status: b.status as "HOLD" | "CONFIRMED" | "NEEDS_ATTENTION",
          block: b.source === "block",
          name: b.customerName,
          phone: b.customerPhone,
          note: b.note ?? "",
        }))}
      />
      {win ? (
        <DayCalendar
          courts={courts.filter((c) => c.active).map((c) => ({ id: c.id, name: c.name, courtType: c.courtType }))}
          bookings={bookings}
          windowStartMs={win.start.getTime()}
          windowEndMs={win.end.getTime()}
          allowedDurations={venue.allowedDurations}
          rules={rules}
        />
      ) : (
        <p className="rounded-lg border border-border p-4 text-sm text-muted-foreground">Hôm đó cơ sở nghỉ.</p>
      )}
    </>
  );
}
