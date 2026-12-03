import { requireUser } from "@/server/session";
import { listStaff } from "@/server/dashboard";
import { ActionForm } from "@/components/action-form";
import { Field, inputCls } from "@/components/fields";
import { RemoveStaffButton } from "@/components/remove-staff-button";
import { createStaffAction } from "../actions";

export default async function StaffSettings() {
  const s = await requireUser(["owner"]);
  const staff = await listStaff(s.tenantId!);
  return (
    <div className="space-y-4">
      <ul className="divide-y divide-border rounded-lg border border-border text-sm">
        {staff.length === 0 ? <li className="p-3 text-muted-foreground">Chưa có nhân viên.</li> : null}
        {staff.map((u) => (
          <li key={u.id} className="flex items-center gap-3 p-3">
            <div className="min-w-0 flex-1">
              <span className="block truncate font-medium">{u.name}</span>
              <span className="block truncate text-muted-foreground">{u.email}</span>
            </div>
            <RemoveStaffButton userId={u.id} name={u.name} />
          </li>
        ))}
      </ul>
      <ActionForm action={createStaffAction} submitLabel="Thêm nhân viên" resetOnSuccess>
        <Field label="Tên nhân viên">
          <input name="name" required maxLength={80} autoComplete="off" className={inputCls} />
        </Field>
        <Field label="Email đăng nhập">
          <input name="email" type="email" required autoComplete="off" className={inputCls} />
        </Field>
        <Field label="Mật khẩu (8–128 ký tự)">
          <input name="password" type="password" required minLength={8} maxLength={128} autoComplete="new-password" className={inputCls} />
        </Field>
      </ActionForm>
    </div>
  );
}
