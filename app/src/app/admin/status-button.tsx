"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { setTenantStatusAction } from "./actions";

export function StatusButton({ tenantId, suspended }: { tenantId: string; suspended: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <span className="inline-flex flex-col items-end gap-1">
      <Button
        type="button"
        variant={suspended ? "default" : "outline"}
        disabled={pending}
        className="h-9 px-3"
        onClick={() =>
          start(async () => {
            setError(null);
            const res = await setTenantStatusAction(tenantId, suspended ? "active" : "suspended");
            if (res.ok) router.refresh();
            else setError(res.error);
          })
        }
      >
        {suspended ? "Mở lại" : "Tạm khóa"}
      </Button>
      {error ? <span role="alert" className="text-xs text-destructive">{error}</span> : null}
    </span>
  );
}
