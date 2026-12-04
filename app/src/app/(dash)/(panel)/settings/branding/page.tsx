import { requireUser } from "@/server/session";
import { getTenant } from "@/server/dashboard";
import { ActionForm } from "@/components/action-form";
import { Field, inputCls } from "@/components/fields";
import { saveBrandingAction } from "../actions";

export default async function BrandingSettings() {
  const s = await requireUser(["owner", "staff"]);
  const t = (await getTenant(s.tenantId!))!;
  return (
    <ActionForm action={saveBrandingAction}>
      <Field label="Tên sân">
        <input name="name" required maxLength={80} defaultValue={t.name} className={inputCls} />
      </Field>
      <Field label="Số điện thoại liên hệ">
        <input name="phone" inputMode="tel" defaultValue={t.phone ?? ""} className={inputCls} />
      </Field>
      <Field label="Màu thương hiệu">
        <input name="brandColor" type="color" defaultValue={t.brandColor} className="h-10 w-20 rounded-md border border-input bg-transparent" />
      </Field>
      <Field label="Logo (JPG, PNG, WebP, tối đa 2 MB)">
        <input name="logo" type="file" accept="image/jpeg,image/png,image/webp" className={inputCls} />
      </Field>
      {t.logoUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={t.logoUrl} alt="Logo hiện tại" className="size-16 rounded-lg object-cover" />
      ) : null}
      <Field label="Ảnh bìa (JPG, PNG, WebP, tối đa 2 MB)">
        <input name="cover" type="file" accept="image/jpeg,image/png,image/webp" className={inputCls} />
      </Field>
      {t.coverUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={t.coverUrl} alt="Ảnh bìa hiện tại" className="h-24 w-full rounded-lg object-cover" />
      ) : null}
    </ActionForm>
  );
}
