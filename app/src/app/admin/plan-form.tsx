"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { inputBase } from "@/components/fields";
import { updatePlanAction } from "./actions";

/** Inline editor for a tenant's plan name and optional expiry date (YYYY-MM-DD, end of day +07:00). */
export function PlanForm({
  tenantId,
  plan,
  expires,
}: {
  tenantId: string;
  plan: string;
  expires: string | null;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);

  if (!open) {
    return (
      <Button type="button" variant="outline" className="h-9 px-3" onClick={() => setOpen(true)}>
        Sửa gói
      </Button>
    );
  }
  return (
    <form
      className="flex flex-col items-end gap-1.5"
      onSubmit={(e) => {
        e.preventDefault();
        const fd = new FormData(e.currentTarget);
        start(async () => {
          setError(null);
          const res = await updatePlanAction(tenantId, {
            plan: String(fd.get("plan") ?? ""),
            planExpiresAt: String(fd.get("planExpiresAt") ?? "") || null,
          });
          if (res.ok) {
            setOpen(false);
            router.refresh();
          } else setError(res.error);
        });
      }}
    >
      <label className="flex items-center gap-2 text-xs text-muted-foreground">
        Gói
        <input name="plan" defaultValue={plan} required maxLength={40} className={`w-32 ${inputBase}`} />
      </label>
      <label className="flex items-center gap-2 text-xs text-muted-foreground">
        Hết hạn
        <input name="planExpiresAt" type="date" defaultValue={expires ?? ""} className={`w-40 ${inputBase}`} />
      </label>
      <span className="flex gap-2">
        <Button type="button" variant="ghost" className="h-9 px-3" onClick={() => setOpen(false)} disabled={pending}>
          Hủy
        </Button>
        <Button type="submit" className="h-9 px-3" disabled={pending}>
          {pending ? "Đang lưu…" : "Lưu"}
        </Button>
      </span>
      {error ? <span role="alert" className="text-xs text-destructive">{error}</span> : null}
    </form>
  );
}
