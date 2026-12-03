import { formatLocalDay, formatLocalTime } from "@/lib/time";

export type OffWindowRow = {
  id: string;
  courtName: string;
  courtActive: boolean;
  startMs: number;
  endMs: number;
  status: "HOLD" | "CONFIRMED" | "NEEDS_ATTENTION";
  block: boolean;
  name: string;
  phone: string;
  note: string;
};

const STATUS = { HOLD: "Đang giữ chỗ", CONFIRMED: "Đã xác nhận", NEEDS_ATTENTION: "Cần xử lý" } as const;

/** Active bookings the day grid cannot show (outside today's opening hours, or on a court turned off). */
export function OffWindowList({ items }: { items: OffWindowRow[] }) {
  if (items.length === 0) return null;
  return (
    <section
      aria-label="Đơn ngoài giờ mở cửa hoặc sân đã tắt"
      className="mb-3 space-y-2 rounded-lg border border-amber-400/50 bg-amber-500/10 p-3"
    >
      <h2 className="text-sm font-semibold text-amber-200">
        Đơn ngoài giờ mở cửa / sân đã tắt ({items.length})
      </h2>
      <p className="text-xs text-muted-foreground">
        Các đơn này không hiện trên lịch vì giờ mở cửa đã đổi hoặc sân đã tắt. Hãy liên hệ khách để xử lý.
      </p>
      <ul className="space-y-2">
        {items.map((i) => (
          <li key={i.id} className="rounded-md bg-background/60 p-3 text-sm">
            <p className="font-medium">
              {formatLocalTime(new Date(i.startMs))}–{formatLocalTime(new Date(i.endMs))}{" "}
              {formatLocalDay(new Date(i.startMs), false)} · {i.courtName}
              {i.courtActive ? "" : " (đã tắt)"}
            </p>
            <p className="mt-1 text-muted-foreground">
              {i.block ? `Khóa giờ${i.note ? `: ${i.note}` : ""}` : STATUS[i.status]}
              {i.name ? ` · ${i.name}` : ""}
              {i.phone ? (
                <>
                  {" · "}
                  <a href={`tel:${i.phone}`} className="text-primary underline-offset-4 hover:underline">
                    {i.phone}
                  </a>
                </>
              ) : null}
            </p>
          </li>
        ))}
      </ul>
    </section>
  );
}
