"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { removeStaffAction } from "@/app/(dash)/(panel)/settings/actions";

export function RemoveStaffButton({ userId, name }: { userId: string; name: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <span className="inline-flex shrink-0 flex-col items-end gap-1">
      <Button
        type="button"
        variant="outline"
        disabled={pending}
        className="h-10 px-3"
        aria-label={`Xóa nhân viên ${name}`}
        onClick={() => {
          if (!window.confirm(`Xóa nhân viên ${name}? Tài khoản này sẽ bị đăng xuất và không đăng nhập được nữa.`)) return;
          start(async () => {
            setError(null);
            const fd = new FormData();
            fd.set("userId", userId);
            const res = await removeStaffAction(fd);
            if (res.ok) router.refresh();
            else setError(res.error);
          });
        }}
      >
        {pending ? "Đang xóa…" : "Xóa"}
      </Button>
      {error ? <span role="alert" className="text-xs text-destructive">{error}</span> : null}
    </span>
  );
}
