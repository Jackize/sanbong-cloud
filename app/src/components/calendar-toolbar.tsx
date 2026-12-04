"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { inputBase } from "@/components/fields";
import { addOpDays } from "@/lib/time";

export function CalendarToolbar({
  venues,
  venueId,
  date,
  today,
}: {
  venues: { id: string; name: string }[];
  venueId: string;
  date: string;
  today: string;
}) {
  const router = useRouter();
  const go = (v: string, d: string) => router.push(`/?venue=${v}&date=${d}`);
  const nav = "flex size-10 items-center justify-center rounded-md border border-input hover:bg-muted";
  return (
    <div className="mb-3 flex flex-wrap items-center gap-2">
      {venues.length > 1 ? (
        <select aria-label="Cơ sở" value={venueId} onChange={(e) => go(e.target.value, date)} className={inputBase}>
          {venues.map((v) => (
            <option key={v.id} value={v.id}>
              {v.name}
            </option>
          ))}
        </select>
      ) : null}
      <Link aria-label="Hôm trước" href={`/?venue=${venueId}&date=${addOpDays(date, -1)}`} className={nav}>
        <ChevronLeft className="size-4" />
      </Link>
      <input
        type="date"
        aria-label="Ngày"
        value={date}
        onChange={(e) => e.target.value && go(venueId, e.target.value)}
        className={inputBase}
      />
      <Link aria-label="Hôm sau" href={`/?venue=${venueId}&date=${addOpDays(date, 1)}`} className={nav}>
        <ChevronRight className="size-4" />
      </Link>
      {date !== today ? (
        <Link href={`/?venue=${venueId}`} className="flex h-10 items-center rounded-md px-3 text-sm text-primary">
          Hôm nay
        </Link>
      ) : null}
    </div>
  );
}
