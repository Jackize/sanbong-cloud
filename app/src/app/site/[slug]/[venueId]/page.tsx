import Link from "next/link";
import { notFound } from "next/navigation";
import {
  addOpDays,
  currentOperatingDate,
  formatLocalDay,
  formatLocalTime,
  type OpDate,
} from "@/lib/time";
import { listSlots } from "@/server/availability";
import { getPaymentConfigSummary } from "@/server/payments/service";
import { computeDeposit } from "@/server/pricing";
import { getSiteTenant, getSiteVenue, listActiveCourts } from "@/server/site";
import type { CourtType } from "@/server/db/schema";
import { SlotGrid, type GridCourt } from "@/components/slot-grid";

export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TYPE_LABEL: Record<CourtType, string> = { five: "Sân 5", seven: "Sân 7", eleven: "Sân 11" };
const TYPE_ORDER: CourtType[] = ["five", "seven", "eleven"];
const DAYS_AHEAD = 14;

const chip = (on: boolean) =>
  `flex min-h-11 shrink-0 items-center justify-center rounded-lg border px-3 text-sm font-medium outline-none focus-visible:ring-3 focus-visible:ring-ring/50 ${
    on
      ? "border-primary bg-primary text-primary-foreground"
      : "border-border bg-card text-foreground hover:border-primary/60"
  }`;

export default async function VenuePage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string; venueId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { slug, venueId } = await params;
  const sp = await searchParams;
  const tenant = await getSiteTenant(slug);
  if (!tenant) notFound();
  if (tenant.status === "suspended") return null; // the layout shows the notice
  if (!UUID.test(venueId)) notFound();
  const venue = await getSiteVenue(tenant.id, venueId);
  if (!venue) notFound();

  const now = new Date();
  const first = currentOperatingDate(venue.openingHours, now);
  const dates: OpDate[] = Array.from({ length: DAYS_AHEAD }, (_, i) => addOpDays(first, i));
  const pick = (v: string | string[] | undefined) => (typeof v === "string" ? v : undefined);
  const date = dates.find((d) => d === pick(sp.date)) ?? first;

  const courts = await listActiveCourts(tenant.id, venue.id);
  const types = TYPE_ORDER.filter((t) => courts.some((c) => c.courtType === t));
  const type = types.find((t) => t === pick(sp.type)) ?? types[0];
  const durations = [...venue.allowedDurations].sort((a, b) => a - b);
  const wantedDur = Number(pick(sp.dur));
  const duration = durations.includes(wantedDur) ? wantedDur : durations.includes(60) ? 60 : durations[0];

  const href = (over: { date?: string; type?: string; dur?: number }) => {
    const q = new URLSearchParams({
      date: over.date ?? date,
      type: over.type ?? type ?? "",
      dur: String(over.dur ?? duration),
    });
    return `/${venue.id}?${q}`;
  };

  const pay = await getPaymentConfigSummary(tenant.id);
  const typed = courts.filter((c) => c.courtType === type);
  const slots = type && duration ? await listSlots(tenant.id, venue.id, date, duration, now) : [];
  const gridCourts: GridCourt[] = typed.map((c) => ({
    id: c.id,
    name: c.name,
    slots: slots
      .filter((s) => s.courtId === c.id)
      .map((s) => ({
        courtId: s.courtId,
        start: s.start.toISOString(),
        label: formatLocalTime(s.start),
        endLabel: formatLocalTime(s.end),
        price: s.price,
        deposit: computeDeposit(s.price, pay),
      })),
  }));
  const dayLabel = formatLocalDay(new Date(`${date}T12:00:00+07:00`), false);
  const callPhone = venue.phone ?? tenant.phone;

  return (
    <main className="flex flex-col gap-5">
      <div>
        <h1 className="text-xl font-semibold">{venue.name}</h1>
        {venue.address ? <p className="text-sm text-muted-foreground">{venue.address}</p> : null}
      </div>

      {!pay.configured ? (
        <p className="rounded-lg border border-border bg-card px-3 py-2 text-sm">
          Sân chưa nhận đặt online.{" "}
          {callPhone ? (
            <a href={`tel:${callPhone}`} className="font-medium text-primary underline">
              Gọi đặt sân: {callPhone}
            </a>
          ) : null}
        </p>
      ) : null}

      <nav aria-label="Chọn ngày">
        <h2 className="mb-2 text-sm font-medium text-muted-foreground">Ngày</h2>
        <ul className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1">
          {dates.map((d) => {
            const label = formatLocalDay(new Date(`${d}T12:00:00+07:00`), false);
            return (
              <li key={d} className="shrink-0">
                <Link
                  href={href({ date: d })}
                  aria-current={d === date ? "date" : undefined}
                  className={`${chip(d === date)} w-[4.5rem] flex-col leading-tight`}
                >
                  <span>{label.split(" ")[0]}</span>
                  <span className="text-xs font-normal">{label.split(" ")[1]}</span>
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>

      <div className="flex flex-wrap gap-x-6 gap-y-4">
        <nav aria-label="Loại sân">
          <h2 className="mb-2 text-sm font-medium text-muted-foreground">Loại sân</h2>
          <ul className="flex gap-2">
            {types.map((t) => (
              <li key={t}>
                <Link href={href({ type: t })} aria-current={t === type ? "true" : undefined} className={chip(t === type)}>
                  {TYPE_LABEL[t]}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
        <nav aria-label="Độ dài">
          <h2 className="mb-2 text-sm font-medium text-muted-foreground">Thời lượng</h2>
          <ul className="flex gap-2">
            {durations.map((m) => (
              <li key={m}>
                <Link href={href({ dur: m })} aria-current={m === duration ? "true" : undefined} className={chip(m === duration)}>
                  {m} phút
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      </div>

      <section aria-label="Giờ trống">
        <h2 className="mb-3 text-sm font-medium text-muted-foreground">
          Giờ trống · {dayLabel}
        </h2>
        {gridCourts.length === 0 ? (
          <p className="text-muted-foreground">Cơ sở chưa có sân nhận đặt.</p>
        ) : (
          <SlotGrid
            // reset selection whenever the filter changes
            key={`${date}|${type}|${duration}`}
            slug={slug}
            durationMin={duration}
            courts={gridCourts}
            canBook={pay.configured}
            callPhone={callPhone}
            cancellationPolicy={venue.cancellationPolicy}
            dayLabel={dayLabel}
          />
        )}
      </section>
    </main>
  );
}
