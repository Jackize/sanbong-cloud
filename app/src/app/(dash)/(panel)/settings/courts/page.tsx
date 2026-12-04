import { requireUser } from "@/server/session";
import { pickVenue } from "@/server/venue-pick";
import { listCourts } from "@/server/venues";
import { ActionForm } from "@/components/action-form";
import { Field, inputCls } from "@/components/fields";
import { VenueSelect } from "@/components/venue-select";
import { saveCourtAction } from "../actions";

function CourtFields({
  venueId,
  court,
}: {
  venueId: string;
  court?: { id: string; name: string; courtType: string; active: boolean; sortOrder: number };
}) {
  return (
    <>
      <input type="hidden" name="venueId" value={venueId} />
      <input type="hidden" name="courtId" value={court?.id ?? ""} />
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-[1fr_8rem_6rem]">
        <div className="col-span-2 sm:col-span-1">
          <Field label="Tên sân">
            <input name="name" required maxLength={60} defaultValue={court?.name ?? ""} className={inputCls} />
          </Field>
        </div>
        <Field label="Loại">
          <select name="courtType" defaultValue={court?.courtType ?? "five"} className={inputCls}>
            <option value="five">Sân 5</option>
            <option value="seven">Sân 7</option>
            <option value="eleven">Sân 11</option>
          </select>
        </Field>
        <Field label="Thứ tự">
          <input
            name="sortOrder"
            type="number"
            defaultValue={court?.sortOrder ?? 0}
            className={inputCls}
          />
        </Field>
      </div>
      <label className="flex h-10 items-center gap-2 text-sm">
        <input type="checkbox" name="active" defaultChecked={court?.active ?? true} className="size-4 accent-primary" />
        Đang hoạt động
      </label>
    </>
  );
}

export default async function CourtSettings({ searchParams }: { searchParams: Promise<{ venue?: string }> }) {
  const s = await requireUser(["owner", "staff"]);
  const { venues, venue } = await pickVenue(s.tenantId!, (await searchParams).venue);
  if (!venue) return <p className="text-sm text-muted-foreground">Hãy tạo cơ sở trước ở mục “Cơ sở”.</p>;
  const courts = await listCourts(s.tenantId!, venue.id);
  return (
    <div className="space-y-4">
      <VenueSelect venues={venues} value={venue.id} />
      {courts.map((c) => (
        <section key={c.id} className="rounded-lg border border-border p-3">
          <ActionForm action={saveCourtAction}>
            <CourtFields venueId={venue.id} court={c} />
          </ActionForm>
        </section>
      ))}
      <section className="rounded-lg border border-dashed border-border p-3">
        <h2 className="mb-2 text-sm font-medium">Thêm sân</h2>
        <ActionForm action={saveCourtAction} submitLabel="Thêm sân" resetOnSuccess>
          <CourtFields venueId={venue.id} />
        </ActionForm>
      </section>
    </div>
  );
}
