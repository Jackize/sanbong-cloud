"use client";

import { useState, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import type { ActionResult } from "@/lib/action-result";

/** A form that submits FormData to a server action and reports ok / error inline. */
export function ActionForm({
  action,
  submitLabel = "Lưu",
  resetOnSuccess = false,
  children,
  className,
}: {
  action: (fd: FormData) => Promise<ActionResult>;
  submitLabel?: string;
  resetOnSuccess?: boolean;
  children: ReactNode;
  className?: string;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const fd = new FormData(form);
    setMsg(null);
    start(async () => {
      const res = await action(fd);
      if (res.ok) {
        setMsg({ ok: true, text: "Đã lưu" });
        if (resetOnSuccess) form.reset();
        router.refresh();
      } else setMsg({ ok: false, text: res.error });
    });
  }

  return (
    <form onSubmit={onSubmit} className={className ?? "space-y-3"}>
      {children}
      <div className="flex items-center gap-3">
        <Button type="submit" disabled={pending} className="h-10 px-4">
          {pending ? "Đang lưu…" : submitLabel}
        </Button>
        {msg ? (
          <p role={msg.ok ? "status" : "alert"} className={msg.ok ? "text-sm text-primary" : "text-sm text-destructive"}>
            {msg.text}
          </p>
        ) : null}
      </div>
    </form>
  );
}
