"use client";

import { useState } from "react";
import { Trash2 } from "lucide-react";
import { ActionForm } from "@/components/action-form";
import { inputCls } from "@/components/fields";
import { Button } from "@/components/ui/button";
import { savePricesAction } from "@/app/(dash)/(panel)/settings/actions";
import { cn } from "@/lib/utils";

export type EditorRule = { target: string; daysOfWeek: number[]; start: number; end: number; price: number };

const DAY_LABELS: [number, string][] = [
  [1, "T2"], [2, "T3"], [3, "T4"], [4, "T5"], [5, "T6"], [6, "T7"], [0, "CN"],
];
const hhmm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
const minutes = (s: string) => {
  const [h, m] = s.split(":").map(Number);
  return h * 60 + m;
};

export function PriceEditor({
  venueId,
  courts,
  initial,
}: {
  venueId: string;
  courts: { id: string; name: string }[];
  initial: EditorRule[];
}) {
  const [rules, setRules] = useState<EditorRule[]>(initial);
  const set = (i: number, patch: Partial<EditorRule>) =>
    setRules((rs) => rs.map((r, j) => (j === i ? { ...r, ...patch } : r)));

  const payload = JSON.stringify(
    rules.map((r) => ({
      target: r.target,
      daysOfWeek: r.daysOfWeek,
      startMinute: r.start,
      endMinute: r.end,
      pricePerHour: r.price,
    })),
  );

  return (
    <ActionForm action={savePricesAction} submitLabel="Lưu bảng giá">
      <input type="hidden" name="venueId" value={venueId} />
      <input type="hidden" name="rules" value={payload} />
      {rules.length === 0 ? <p className="text-sm text-muted-foreground">Chưa có bảng giá nào.</p> : null}
      {rules.map((r, i) => (
        <div key={i} className="space-y-3 rounded-lg border border-border p-3">
          <div className="flex gap-2">
            <select
              aria-label="Áp dụng cho"
              value={r.target}
              onChange={(e) => set(i, { target: e.target.value })}
              className={inputCls}
            >
              <option value="all">Mọi sân</option>
              <option value="type:five">Sân 5</option>
              <option value="type:seven">Sân 7</option>
              <option value="type:eleven">Sân 11</option>
              {courts.map((c) => (
                <option key={c.id} value={`court:${c.id}`}>
                  Riêng {c.name}
                </option>
              ))}
            </select>
            <button
              type="button"
              aria-label="Xóa bảng giá"
              onClick={() => setRules((rs) => rs.filter((_, j) => j !== i))}
              className="flex size-10 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:text-destructive"
            >
              <Trash2 className="size-4" />
            </button>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {DAY_LABELS.map(([d, label]) => {
              const on = r.daysOfWeek.includes(d);
              return (
                <button
                  key={d}
                  type="button"
                  aria-pressed={on}
                  onClick={() =>
                    set(i, { daysOfWeek: on ? r.daysOfWeek.filter((x) => x !== d) : [...r.daysOfWeek, d] })
                  }
                  className={cn(
                    "h-10 min-w-10 rounded-md border px-2 text-sm",
                    on ? "border-primary bg-primary text-primary-foreground" : "border-input text-muted-foreground",
                  )}
                >
                  {label}
                </button>
              );
            })}
          </div>
          <div className="grid grid-cols-3 gap-2">
            <input
              type="time"
              step={1800}
              aria-label="Từ giờ"
              value={hhmm(r.start)}
              onChange={(e) => e.target.value && set(i, { start: minutes(e.target.value) })}
              className={inputCls}
            />
            <input
              type="time"
              step={1800}
              aria-label="Đến giờ"
              value={r.end === 1440 ? "23:59" : hhmm(r.end)}
              onChange={(e) =>
                e.target.value && set(i, { end: e.target.value === "23:59" ? 1440 : minutes(e.target.value) })
              }
              className={inputCls}
            />
            <input
              type="number"
              min={1000}
              step={1000}
              inputMode="numeric"
              aria-label="Giá mỗi giờ (₫)"
              value={r.price || ""}
              onChange={(e) => set(i, { price: Number(e.target.value) })}
              className={inputCls}
            />
          </div>
          <p className="text-xs text-muted-foreground">Giờ kết thúc 23:59 nghĩa là hết ngày (24:00). Giá tính theo ₫/giờ.</p>
        </div>
      ))}
      <Button
        type="button"
        variant="outline"
        className="h-10"
        onClick={() =>
          setRules((rs) => [
            ...rs,
            { target: "all", daysOfWeek: [0, 1, 2, 3, 4, 5, 6], start: 360, end: 1440, price: 200000 },
          ])
        }
      >
        + Thêm bảng giá
      </Button>
    </ActionForm>
  );
}
