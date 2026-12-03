import Link from "next/link";
import { listTenantsWithMonthlyCounts } from "@/server/tenants";
import { env } from "@/lib/env";
import { requireUser } from "@/server/session";
import { StatusButton } from "./status-button";
import { PlanForm } from "./plan-form";

const STATUS_LABEL = { trial: "Dùng thử", active: "Đang hoạt động", suspended: "Tạm khóa" } as const;
const dateFmt = new Intl.DateTimeFormat("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", dateStyle: "short" });
/** YYYY-MM-DD of an instant in +07:00, for a date input. */
const localIsoDate = (d: Date) => new Date(d.getTime() + 7 * 3_600_000).toISOString().slice(0, 10);

export default async function AdminPage() {
  // The layout also checks, but layouts can be skipped in partial renders: every page checks itself.
  await requireUser(["superadmin"]);
  const now = new Date();
  const month = new Date(now.getTime() + 7 * 3_600_000).toISOString().slice(0, 7);
  const tenants = await listTenantsWithMonthlyCounts(month);
  const proto = new URL(env.APP_URL).protocol;
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3">
        <h1 className="text-lg font-semibold">Chủ sân ({tenants.length})</h1>
        <Link
          href="/admin/new"
          className="inline-flex h-10 items-center rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground"
        >
          Tạo chủ sân
        </Link>
      </div>
      <div className="overflow-x-auto rounded-lg border border-border">
        <table className="w-full min-w-[720px] text-sm">
          <thead className="bg-card text-left text-muted-foreground">
            <tr>
              <th className="p-3 font-medium">Tên miền con</th>
              <th className="p-3 font-medium">Tên sân</th>
              <th className="p-3 font-medium">Gói</th>
              <th className="p-3 font-medium">Hết hạn</th>
              <th className="p-3 font-medium">Trạng thái</th>
              <th className="p-3 text-right font-medium">Đơn tháng này</th>
              <th className="p-3" />
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {tenants.length === 0 ? (
              <tr>
                <td colSpan={7} className="p-3 text-muted-foreground">Chưa có chủ sân nào.</td>
              </tr>
            ) : null}
            {tenants.map((t) => {
              const expired = t.planExpiresAt ? t.planExpiresAt < now : false;
              return (
                <tr key={t.id}>
                  <td className="p-3">
                    <a
                      href={`${proto}//${t.slug}.${env.ROOT_DOMAIN}`}
                      target="_blank"
                      rel="noreferrer"
                      className="text-primary underline-offset-4 hover:underline"
                    >
                      {t.slug}
                    </a>
                  </td>
                  <td className="p-3">{t.name}</td>
                  <td className="p-3">{t.plan}</td>
                  <td className={`p-3 ${expired ? "font-medium text-destructive" : ""}`}>
                    {t.planExpiresAt ? dateFmt.format(t.planExpiresAt) : "—"}
                    {expired ? <span className="sr-only"> (đã hết hạn)</span> : null}
                  </td>
                  <td className="p-3">{STATUS_LABEL[t.status]}</td>
                  <td className="p-3 text-right tabular-nums">{t.bookingCount}</td>
                  <td className="p-3 text-right">
                    <div className="flex flex-col items-end gap-2">
                      <StatusButton tenantId={t.id} suspended={t.status === "suspended"} />
                      <PlanForm
                        tenantId={t.id}
                        plan={t.plan}
                        expires={t.planExpiresAt ? localIsoDate(t.planExpiresAt) : null}
                      />
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
