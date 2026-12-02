import { requireUser } from "@/server/session";
import { pickVenue } from "@/server/venue-pick";
import { listCourts, listPriceRules } from "@/server/venues";
import { VenueSelect } from "@/components/venue-select";
import { PriceEditor, type EditorRule } from "@/components/price-editor";

export default async function PriceSettings({ searchParams }: { searchParams: Promise<{ venue?: string }> }) {
  const s = await requireUser(["owner", "staff"]);
  const { venues, venue } = await pickVenue(s.tenantId!, (await searchParams).venue);
  if (!venue) return <p className="text-sm text-muted-foreground">Hãy tạo cơ sở trước ở mục “Cơ sở”.</p>;
  const [courts, rules] = await Promise.all([listCourts(s.tenantId!, venue.id), listPriceRules(s.tenantId!, venue.id)]);
  const initial: EditorRule[] = rules.map((r) => ({
    target: r.courtId ? `court:${r.courtId}` : r.courtType ? `type:${r.courtType}` : "all",
    daysOfWeek: r.daysOfWeek,
    start: r.startMinute,
    end: r.endMinute,
    price: r.pricePerHour,
  }));
  return (
    <div className="space-y-4">
      <VenueSelect venues={venues} value={venue.id} />
      <p className="text-sm text-muted-foreground">
        Ưu tiên: giá theo từng sân &gt; theo loại sân &gt; chung. Nếu nhiều bảng giá cùng cấp trùng giờ, lấy giá cao hơn.
        Giờ nào chưa có giá thì khách không đặt được.
      </p>
      <PriceEditor
        key={venue.id + JSON.stringify(initial)}
        venueId={venue.id}
        courts={courts.map((c) => ({ id: c.id, name: c.name }))}
        initial={initial}
      />
    </div>
  );
}
