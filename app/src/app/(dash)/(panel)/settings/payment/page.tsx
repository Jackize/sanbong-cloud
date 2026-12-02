import { env } from "@/lib/env";
import { requireUser } from "@/server/session";
import { getPaymentConfigSummary } from "@/server/payments/service";
import { formatVnd } from "@/lib/money";
import { ActionForm } from "@/components/action-form";
import { Field, inputCls } from "@/components/fields";
import { savePaymentAction } from "../actions";

export default async function PaymentSettings() {
  const s = await requireUser(["owner"]);
  const summary = await getPaymentConfigSummary(s.tenantId!);
  const webhook = `${env.APP_URL}/api/payos/webhook/${s.tenantId}`;
  return (
    <div className="space-y-4">
      <div className="rounded-lg border border-border p-3 text-sm">
        <p>
          Trạng thái:{" "}
          <strong className={summary.configured ? "text-primary" : "text-destructive"}>
            {summary.configured ? "Đã cấu hình payOS" : "Chưa cấu hình, khách chưa thể đặt online"}
          </strong>
        </p>
        <p className="text-muted-foreground">
          Tiền cọc hiện tại: {summary.depositType === "percent" ? `${summary.depositValue}%` : formatVnd(summary.depositValue)}
        </p>
        <p className="mt-2 text-muted-foreground">Webhook URL (SanBong tự đăng ký khi bạn lưu khóa):</p>
        <code className="block break-all rounded bg-background p-2 text-xs">{webhook}</code>
      </div>
      <ActionForm action={savePaymentAction} resetOnSuccess>
        <p className="text-sm text-muted-foreground">
          Khóa được lưu mã hóa và không bao giờ hiển thị lại. Mỗi lần lưu cần nhập đủ cả ba khóa.
        </p>
        <Field label="Client ID">
          <input name="clientId" required autoComplete="off" className={inputCls} />
        </Field>
        <Field label="API Key">
          <input name="apiKey" type="password" required autoComplete="new-password" className={inputCls} />
        </Field>
        <Field label="Checksum Key">
          <input name="checksumKey" type="password" required autoComplete="new-password" className={inputCls} />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Kiểu cọc">
            <select name="depositType" defaultValue={summary.depositType} className={inputCls}>
              <option value="percent">Phần trăm (%)</option>
              <option value="fixed">Số tiền cố định (₫)</option>
            </select>
          </Field>
          <Field label="Mức cọc">
            <input
              name="depositValue"
              type="number"
              min={1}
              required
              defaultValue={summary.depositValue}
              className={inputCls}
            />
          </Field>
        </div>
      </ActionForm>
    </div>
  );
}
