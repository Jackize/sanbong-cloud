"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Sheet } from "@/components/sheet";
import { inputCls, Field } from "@/components/fields";
import { formatLocalTime } from "@/lib/time";
import { formatVnd } from "@/lib/money";
import { quotePrice } from "@/server/pricing";
import {
  blockTimeAction,
  createBookingAction,
  transitionBookingAction,
  updateBookingAction,
} from "@/app/(dash)/(panel)/actions";
import type { PriceRule } from "@/server/db/schema";
import type { ActionResult } from "@/lib/action-result";
import { cn } from "@/lib/utils";

export type CalBooking = {
  id: string;
  courtId: string;
  startMs: number;
  endMs: number;
  status: "HOLD" | "CONFIRMED" | "COMPLETED" | "NO_SHOW";
  source: "online" | "phone" | "walk_in" | "block";
  name: string;
  phone: string;
  total: number;
  deposit: number;
  note: string;
};
export type CalCourt = { id: string; name: string; courtType: "five" | "seven" | "eleven" };

const STEP = 30 * 60_000;
const ROW = 40; // px per 30 minutes

const STATUS_LABEL: Record<CalBooking["status"], string> = {
  HOLD: "Đang giữ chỗ (chờ cọc)",
  CONFIRMED: "Đã xác nhận",
  COMPLETED: "Hoàn thành",
  NO_SHOW: "Khách không đến",
};
const SOURCE_LABEL: Record<CalBooking["source"], string> = {
  online: "Đặt online",
  phone: "Qua điện thoại",
  walk_in: "Khách tới sân",
  block: "Chặn giờ",
};
const TYPE_LABEL = { five: "Sân 5", seven: "Sân 7", eleven: "Sân 11" } as const;

const BLOCK_STYLE = {
  backgroundImage:
    "repeating-linear-gradient(135deg, rgba(143,163,184,0.28) 0 6px, rgba(143,163,184,0.08) 6px 12px)",
} as const;

function blockClass(b: CalBooking) {
  if (b.source === "block") return "border border-muted-foreground/40 text-muted-foreground";
  switch (b.status) {
    case "HOLD":
      return "border border-amber-300/60 bg-amber-300/20 text-amber-100";
    case "CONFIRMED":
      return "border border-primary bg-primary text-primary-foreground";
    case "COMPLETED":
      return "border border-muted-foreground/30 bg-muted-foreground/20 text-muted-foreground";
    case "NO_SHOW":
      return "border border-red-400/60 bg-red-400/20 text-red-200";
  }
}

const range = (s: number, e: number) => `${formatLocalTime(new Date(s))}–${formatLocalTime(new Date(e))}`;

type Props = {
  courts: CalCourt[];
  bookings: CalBooking[];
  windowStartMs: number;
  windowEndMs: number;
  allowedDurations: number[];
  rules: PriceRule[];
};

type Sheet =
  | { kind: "new"; courtId: string; startMs: number }
  | { kind: "view"; id: string }
  | null;

export function DayCalendar(props: Props) {
  const { courts, bookings, windowStartMs, windowEndMs } = props;
  const [sheet, setSheet] = useState<Sheet>(null);
  const rows = Math.round((windowEndMs - windowStartMs) / STEP);
  const slots = useMemo(() => Array.from({ length: rows }, (_, i) => windowStartMs + i * STEP), [rows, windowStartMs]);
  const byCourt = useMemo(() => {
    const m = new Map<string, CalBooking[]>();
    for (const b of bookings) m.set(b.courtId, [...(m.get(b.courtId) ?? []), b]);
    return m;
  }, [bookings]);
  const selected = sheet?.kind === "view" ? bookings.find((b) => b.id === sheet.id) : undefined;
  const close = () => setSheet(null);

  if (courts.length === 0) {
    return <p className="rounded-lg border border-border p-4 text-sm text-muted-foreground">Cơ sở này chưa có sân đang hoạt động.</p>;
  }

  return (
    <>
      <div
        data-testid="day-calendar"
        className="relative max-h-[calc(100dvh-13rem)] overflow-auto rounded-lg border border-border bg-card"
      >
        <div
          className="grid min-w-max"
          style={{ gridTemplateColumns: `3.5rem repeat(${courts.length}, minmax(7.5rem, 1fr))` }}
        >
          <div className="sticky left-0 top-0 z-30 border-b border-r border-border bg-card" />
          {courts.map((c) => (
            <div
              key={c.id}
              className="sticky top-0 z-20 border-b border-r border-border bg-card px-2 py-2 text-center text-sm font-medium last:border-r-0"
            >
              <div className="truncate">{c.name}</div>
              <div className="text-xs font-normal text-muted-foreground">{TYPE_LABEL[c.courtType]}</div>
            </div>
          ))}

          <div className="sticky left-0 z-10 border-r border-border bg-card">
            {slots.map((s, i) => (
              <div
                key={s}
                style={{ height: ROW }}
                className={cn(
                  "px-1 pt-0.5 text-right text-[11px] tabular-nums text-muted-foreground",
                  i % 2 === 0 ? "border-t border-border" : "border-t border-border/40 text-muted-foreground/60",
                )}
              >
                {formatLocalTime(new Date(s))}
              </div>
            ))}
          </div>

          {courts.map((c) => (
            <div key={c.id} className="relative border-r border-border last:border-r-0">
              {slots.map((s, i) => (
                <button
                  key={s}
                  type="button"
                  style={{ height: ROW }}
                  aria-label={`${c.name} ${formatLocalTime(new Date(s))}`}
                  onClick={() => setSheet({ kind: "new", courtId: c.id, startMs: s })}
                  className={cn(
                    "block w-full hover:bg-primary/10 focus-visible:bg-primary/10 focus-visible:outline-none",
                    i % 2 === 0 ? "border-t border-border" : "border-t border-border/40",
                  )}
                />
              ))}
              {(byCourt.get(c.id) ?? []).map((b) => {
                const from = Math.max(b.startMs, windowStartMs);
                const to = Math.min(b.endMs, windowEndMs);
                const top = ((from - windowStartMs) / STEP) * ROW;
                const height = ((to - from) / STEP) * ROW - 2;
                const isBlock = b.source === "block";
                const active = b.status === "HOLD" || b.status === "CONFIRMED";
                return (
                  <button
                    key={b.id}
                    type="button"
                    data-status={b.status}
                    data-source={b.source}
                    onClick={() => setSheet({ kind: "view", id: b.id })}
                    style={{ top: top + 1, height, ...(isBlock ? BLOCK_STYLE : null) }}
                    className={cn(
                      "absolute inset-x-0.5 overflow-hidden rounded-md px-1.5 py-1 text-left text-xs leading-tight",
                      active ? "z-[5]" : "z-[4]",
                      blockClass(b),
                    )}
                  >
                    <span className="block truncate font-semibold">
                      {isBlock ? "Chặn giờ" : b.name}
                    </span>
                    <span className="block truncate opacity-80">
                      {isBlock ? b.note || range(b.startMs, b.endMs) : range(b.startMs, b.endMs)}
                    </span>
                    {!isBlock && height >= 78 ? <span className="block truncate opacity-80">{b.phone}</span> : null}
                  </button>
                );
              })}
            </div>
          ))}
        </div>
      </div>

      {sheet?.kind === "new" ? (
        <NewSheet
          key={`${sheet.courtId}-${sheet.startMs}`}
          court={courts.find((c) => c.id === sheet.courtId)!}
          startMs={sheet.startMs}
          props={props}
          onClose={close}
        />
      ) : null}
      {selected ? <DetailSheet key={selected.id} booking={selected} props={props} onClose={close} /> : null}
    </>
  );
}

/** Runs an action, refreshes the server data on success. */
function useRunner(onDone: () => void) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  function run(fn: () => Promise<ActionResult>) {
    setError(null);
    start(async () => {
      const res = await fn();
      if (res.ok) {
        router.refresh();
        onDone();
      } else setError(res.error);
    });
  }
  return { run, pending, error };
}

function NewSheet({
  court,
  startMs,
  props,
  onClose,
}: {
  court: CalCourt;
  startMs: number;
  props: Props;
  onClose: () => void;
}) {
  const { allowedDurations, rules, windowEndMs } = props;
  const fitting = allowedDurations.filter((d) => startMs + d * 60_000 <= windowEndMs);
  const durations = fitting.length ? fitting : allowedDurations;
  const [mode, setMode] = useState<"booking" | "block">("booking");
  const [dur, setDur] = useState(durations[0]);
  const [price, setPrice] = useState<string | null>(null); // null = follow the suggestion
  const { run, pending, error } = useRunner(onClose);

  const suggested = useMemo(
    () => quotePrice(rules, court, new Date(startMs), new Date(startMs + dur * 60_000)),
    [rules, court, startMs, dur],
  );

  function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const fd = new FormData();
    fd.set("courtId", court.id);
    fd.set("start", new Date(startMs).toISOString());
    fd.set("durationMin", String(dur));
    fd.set("note", String(f.get("note") ?? ""));
    if (mode === "block") return run(() => blockTimeAction(fd));
    fd.set("name", String(f.get("name") ?? ""));
    fd.set("phone", String(f.get("phone") ?? ""));
    fd.set("source", String(f.get("source")));
    fd.set("totalPrice", price ?? (suggested !== null ? String(suggested) : "0"));
    run(() => createBookingAction(fd));
  }

  return (
    <Sheet title={`${court.name} · ${formatLocalTime(new Date(startMs))}`} onClose={onClose}>
      <div role="tablist" className="mb-3 grid grid-cols-2 gap-1 rounded-lg bg-background p-1 text-sm">
        {(
          [
            ["booking", "Tạo đơn"],
            ["block", "Chặn giờ"],
          ] as const
        ).map(([k, label]) => (
          <button
            key={k}
            role="tab"
            type="button"
            aria-selected={mode === k}
            onClick={() => setMode(k)}
            className={cn("h-10 rounded-md", mode === k ? "bg-primary text-primary-foreground" : "text-muted-foreground")}
          >
            {label}
          </button>
        ))}
      </div>
      <form onSubmit={submit} className="space-y-3">
        {mode === "booking" ? (
          <>
            <Field label="Tên khách">
              <input name="name" required maxLength={80} autoComplete="off" className={inputCls} />
            </Field>
            <Field label="Số điện thoại">
              <input name="phone" required inputMode="tel" autoComplete="off" className={inputCls} />
            </Field>
          </>
        ) : null}
        <Field label="Thời lượng">
          <select value={dur} onChange={(e) => setDur(Number(e.target.value))} className={inputCls}>
            {durations.map((d) => (
              <option key={d} value={d}>
                {d} phút ({range(startMs, startMs + d * 60_000)})
              </option>
            ))}
          </select>
        </Field>
        {mode === "booking" ? (
          <>
            <Field label="Nguồn">
              <select name="source" defaultValue="phone" className={inputCls}>
                <option value="phone">Qua điện thoại</option>
                <option value="walk_in">Khách tới sân</option>
              </select>
            </Field>
            <Field
              label="Giá (₫)"
              hint={suggested === null ? "Khung giờ này chưa có bảng giá, hãy nhập giá" : `Gợi ý: ${formatVnd(suggested)}`}
            >
              <input
                type="number"
                min={0}
                step={1000}
                inputMode="numeric"
                value={price ?? (suggested ?? "")}
                onChange={(e) => setPrice(e.target.value)}
                className={inputCls}
              />
            </Field>
          </>
        ) : null}
        <Field label={mode === "block" ? "Lý do (không bắt buộc)" : "Ghi chú (không bắt buộc)"}>
          <input name="note" maxLength={200} className={inputCls} />
        </Field>
        {error ? (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        ) : null}
        <Button type="submit" disabled={pending} className="h-11 w-full">
          {pending ? "Đang lưu…" : mode === "block" ? "Chặn giờ" : "Tạo đơn"}
        </Button>
      </form>
    </Sheet>
  );
}

function DetailSheet({ booking: b, props, onClose }: { booking: CalBooking; props: Props; onClose: () => void }) {
  const { courts, allowedDurations, windowStartMs, windowEndMs } = props;
  const court = courts.find((c) => c.id === b.courtId);
  const isBlock = b.source === "block";
  const active = b.status === "HOLD" || b.status === "CONFIRMED";
  const [edit, setEdit] = useState(false);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const { run, pending, error } = useRunner(onClose);
  const durMin = Math.round((b.endMs - b.startMs) / 60_000);

  const transition = (to: "CANCELLED" | "COMPLETED" | "NO_SHOW") => {
    const fd = new FormData();
    fd.set("bookingId", b.id);
    fd.set("to", to);
    run(() => transitionBookingAction(fd));
  };

  function save(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const fd = new FormData();
    fd.set("bookingId", b.id);
    fd.set("courtId", String(f.get("courtId")));
    fd.set("start", new Date(Number(f.get("startMs"))).toISOString());
    fd.set("durationMin", String(f.get("durationMin")));
    fd.set("name", String(f.get("name") ?? ""));
    fd.set("phone", String(f.get("phone") ?? ""));
    fd.set("totalPrice", String(f.get("totalPrice") || "0"));
    fd.set("note", String(f.get("note") ?? ""));
    run(() => updateBookingAction(fd));
  }

  const starts: number[] = [];
  for (let t = windowStartMs; t < windowEndMs; t += STEP) starts.push(t);
  if (!starts.includes(b.startMs)) starts.push(b.startMs);

  return (
    <Sheet title={isBlock ? "Giờ bị chặn" : b.name} onClose={onClose}>
      {!edit ? (
        <dl className="space-y-1.5 text-sm">
          <Row k="Sân" v={court?.name ?? "—"} />
          <Row k="Giờ" v={`${range(b.startMs, b.endMs)} (${durMin} phút)`} />
          <Row k="Trạng thái" v={isBlock ? "Chặn giờ" : STATUS_LABEL[b.status]} />
          {!isBlock ? (
            <>
              <Row k="Điện thoại" v={<a className="text-primary underline" href={`tel:${b.phone}`}>{b.phone}</a>} />
              <Row k="Nguồn" v={SOURCE_LABEL[b.source]} />
              <Row k="Giá" v={formatVnd(b.total)} />
              {b.deposit > 0 ? <Row k="Tiền cọc" v={formatVnd(b.deposit)} /> : null}
            </>
          ) : null}
          {b.note ? <Row k="Ghi chú" v={b.note} /> : null}
        </dl>
      ) : (
        <form onSubmit={save} className="space-y-3">
          {!isBlock ? (
            <>
              <Field label="Tên khách">
                <input name="name" required defaultValue={b.name} maxLength={80} className={inputCls} />
              </Field>
              <Field label="Số điện thoại">
                <input name="phone" required defaultValue={b.phone} inputMode="tel" className={inputCls} />
              </Field>
            </>
          ) : null}
          <Field label="Sân">
            <select name="courtId" defaultValue={b.courtId} className={inputCls}>
              {courts.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Giờ bắt đầu">
              <select name="startMs" defaultValue={b.startMs} className={inputCls}>
                {starts.sort((x, y) => x - y).map((t) => (
                  <option key={t} value={t}>
                    {formatLocalTime(new Date(t))}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Thời lượng">
              <select name="durationMin" defaultValue={durMin} className={inputCls}>
                {[...new Set([...allowedDurations, durMin])].sort((x, y) => x - y).map((d) => (
                  <option key={d} value={d}>
                    {d} phút
                  </option>
                ))}
              </select>
            </Field>
          </div>
          {!isBlock ? (
            <Field label="Giá (₫)">
              <input name="totalPrice" type="number" min={0} step={1000} defaultValue={b.total} className={inputCls} />
            </Field>
          ) : null}
          <Field label="Ghi chú">
            <input name="note" defaultValue={b.note} maxLength={200} className={inputCls} />
          </Field>
          <div className="flex gap-2">
            <Button type="submit" disabled={pending} className="h-11 flex-1">
              {pending ? "Đang lưu…" : "Lưu"}
            </Button>
            <Button type="button" variant="outline" className="h-11" onClick={() => setEdit(false)}>
              Thôi
            </Button>
          </div>
        </form>
      )}

      {error ? (
        <p role="alert" className="mt-3 text-sm text-destructive">
          {error}
        </p>
      ) : null}

      {!edit && active ? (
        <div className="mt-4 grid grid-cols-2 gap-2">
          {b.status === "CONFIRMED" && !isBlock ? (
            <>
              <Button disabled={pending} className="h-11" onClick={() => transition("COMPLETED")}>
                Hoàn thành
              </Button>
              <Button disabled={pending} variant="outline" className="h-11" onClick={() => transition("NO_SHOW")}>
                Khách không đến
              </Button>
            </>
          ) : null}
          <Button disabled={pending} variant="outline" className="h-11" onClick={() => setEdit(true)}>
            Sửa
          </Button>
          {confirmCancel ? (
            <Button disabled={pending} variant="destructive" className="h-11" onClick={() => transition("CANCELLED")}>
              {isBlock ? "Chắc chắn bỏ chặn" : "Chắc chắn hủy"}
            </Button>
          ) : (
            <Button variant="destructive" className="h-11" onClick={() => setConfirmCancel(true)}>
              {isBlock ? "Bỏ chặn" : "Hủy đơn"}
            </Button>
          )}
        </div>
      ) : null}
    </Sheet>
  );
}

function Row({ k, v }: { k: string; v: React.ReactNode }) {
  return (
    <div className="flex justify-between gap-4">
      <dt className="text-muted-foreground">{k}</dt>
      <dd className="text-right">{v}</dd>
    </div>
  );
}
