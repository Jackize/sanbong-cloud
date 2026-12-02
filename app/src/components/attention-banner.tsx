"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { transitionBookingAction } from "@/app/(dash)/(panel)/actions";
import { formatLocalDay, formatLocalTime } from "@/lib/time";
import { formatVnd } from "@/lib/money";

export type AttentionRow = {
  id: string;
  name: string;
  phone: string;
  courtName: string;
  venueName: string;
  startMs: number;
  endMs: number;
  deposit: number;
  reason: "late_payment_slot_taken" | "amount_mismatch" | null;
};

const REASON = {
  late_payment_slot_taken: "Khách đã chuyển tiền nhưng giờ đã có người khác đặt",
  amount_mismatch: "Khách chuyển thiếu tiền cọc",
} as const;

export function AttentionBanner({ items }: { items: AttentionRow[] }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [errors, setErrors] = useState<Record<string, string>>({});

  if (items.length === 0) return null;

  function act(id: string, to: "CONFIRMED" | "CANCELLED") {
    const fd = new FormData();
    fd.set("bookingId", id);
    fd.set("to", to);
    setErrors((e) => ({ ...e, [id]: "" }));
    start(async () => {
      const res = await transitionBookingAction(fd);
      if (res.ok) router.refresh();
      else setErrors((e) => ({ ...e, [id]: res.error }));
    });
  }

  return (
    <section
      role="alert"
      aria-label="Đơn cần xử lý"
      className="mb-3 space-y-2 rounded-lg border border-red-400/60 bg-red-500/15 p-3"
    >
      <h2 className="text-sm font-semibold text-red-200">Cần xử lý ({items.length})</h2>
      <ul className="space-y-2">
        {items.map((i) => (
          <li key={i.id} className="rounded-md bg-background/60 p-3 text-sm">
            <p className="font-medium text-red-200">
              {i.reason ? REASON[i.reason] : "Đơn cần kiểm tra"}
            </p>
            <p className="mt-1">
              {i.name} ·{" "}
              <a href={`tel:${i.phone}`} className="text-primary underline">
                {i.phone}
              </a>
            </p>
            <p className="text-muted-foreground">
              {i.venueName} · {i.courtName} · {formatLocalDay(new Date(i.startMs), false)}{" "}
              {formatLocalTime(new Date(i.startMs))}–{formatLocalTime(new Date(i.endMs))}
              {i.deposit > 0 ? ` · cọc ${formatVnd(i.deposit)}` : ""}
            </p>
            {errors[i.id] ? (
              <p className="mt-1 text-destructive" role="alert">
                {errors[i.id]}
              </p>
            ) : null}
            <div className="mt-2 grid grid-cols-1 gap-2 min-[420px]:grid-cols-2">
              <Button disabled={pending} className="h-10" onClick={() => act(i.id, "CONFIRMED")}>
                Xác nhận giữ đơn
              </Button>
              <Button disabled={pending} variant="outline" className="h-10" onClick={() => act(i.id, "CANCELLED")}>
                Đã hoàn tiền, hủy đơn
              </Button>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
