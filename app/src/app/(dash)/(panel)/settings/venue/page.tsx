import { requireUser } from "@/server/session";
import { pickVenue } from "@/server/venue-pick";
import { ActionForm } from "@/components/action-form";
import { Field, inputCls } from "@/components/fields";
import { VenueSelect } from "@/components/venue-select";
import { saveVenueAction } from "../actions";

const DAYS = [
  ["1", "Thứ hai"],
  ["2", "Thứ ba"],
  ["3", "Thứ tư"],
  ["4", "Thứ năm"],
  ["5", "Thứ sáu"],
  ["6", "Thứ bảy"],
  ["0", "Chủ nhật"],
] as const;
const defaultDay = { open: "06:00", close: "23:00" };

export default async function VenueSettings({ searchParams }: { searchParams: Promise<{ venue?: string }> }) {
  const s = await requireUser(["owner", "staff"]);
  const { venues, venue } = await pickVenue(s.tenantId!, (await searchParams).venue);
  return (
    <div className="space-y-4">
      <VenueSelect venues={venues} value={venue?.id ?? "new"} allowNew />
      <ActionForm key={venue?.id ?? "new"} action={saveVenueAction} resetOnSuccess={!venue}>
        <input type="hidden" name="venueId" value={venue?.id ?? ""} />
        <Field label="Tên cơ sở">
          <input name="name" required maxLength={80} defaultValue={venue?.name ?? ""} className={inputCls} />
        </Field>
        <Field label="Địa chỉ">
          <input name="address" maxLength={200} defaultValue={venue?.address ?? ""} className={inputCls} />
        </Field>
        <Field label="Số điện thoại">
          <input name="phone" inputMode="tel" defaultValue={venue?.phone ?? ""} className={inputCls} />
        </Field>
        <Field label="Chính sách hủy">
          <textarea
            name="cancellationPolicy"
            rows={3}
            maxLength={1000}
            defaultValue={venue?.cancellationPolicy ?? ""}
            className={inputCls}
          />
        </Field>
        <fieldset className="space-y-2">
          <legend className="mb-1 text-sm text-muted-foreground">
            Giờ mở cửa (đóng cửa sau nửa đêm: chọn giờ đóng nhỏ hơn giờ mở, ví dụ 06:00 → 01:00)
          </legend>
          {DAYS.map(([d, label]) => {
            const h = venue ? venue.openingHours[d as keyof typeof venue.openingHours] : defaultDay;
            return (
              <div key={d} className="grid grid-cols-[5.5rem_1fr_1fr_auto] items-center gap-2 text-sm">
                <span>{label}</span>
                <input
                  type="time"
                  step={1800}
                  name={`open_${d}`}
                  aria-label={`${label} mở cửa`}
                  defaultValue={h?.open ?? defaultDay.open}
                  className={inputCls}
                />
                <input
                  type="time"
                  step={1800}
                  name={`close_${d}`}
                  aria-label={`${label} đóng cửa`}
                  defaultValue={h?.close ?? defaultDay.close}
                  className={inputCls}
                />
                <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
                  <input type="checkbox" name={`closed_${d}`} defaultChecked={!h} className="size-4 accent-primary" />
                  Nghỉ
                </label>
              </div>
            );
          })}
        </fieldset>
        <fieldset>
          <legend className="mb-1 text-sm text-muted-foreground">Thời lượng cho khách chọn</legend>
          <div className="flex gap-4">
            {[60, 90, 120].map((d) => (
              <label key={d} className="flex h-10 items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  name="duration"
                  value={d}
                  defaultChecked={venue ? venue.allowedDurations.includes(d) : d !== 120}
                  className="size-4 accent-primary"
                />
                {d} phút
              </label>
            ))}
          </div>
        </fieldset>
      </ActionForm>
    </div>
  );
}
