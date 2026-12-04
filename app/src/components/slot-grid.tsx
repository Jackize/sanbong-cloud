"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { bookSlot } from "@/app/site/[slug]/[venueId]/actions";
import { formatVnd } from "@/lib/money";

export type GridSlot = {
  courtId: string;
  start: string; // ISO instant
  label: string; // "19:00"
  endLabel: string;
  price: number;
  deposit: number;
};
export type GridCourt = { id: string; name: string; slots: GridSlot[] };

type Props = {
  slug: string;
  durationMin: number;
  courts: GridCourt[];
  /** Null when the tenant has not set up payOS: show a call-to-book button instead. */
  canBook: boolean;
  callPhone: string | null;
  cancellationPolicy: string | null;
  dayLabel: string;
};

const field =
  "min-h-11 w-full rounded-lg border border-input bg-background px-3 text-base outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50";

export function SlotGrid({ slug, durationMin, courts, canBook, callPhone, cancellationPolicy, dayLabel }: Props) {
  const router = useRouter();
  const [selected, setSelected] = useState<{ court: GridCourt; slot: GridSlot } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  function submit(formData: FormData) {
    if (!selected) return;
    formData.set("slug", slug);
    formData.set("courtId", selected.slot.courtId);
    formData.set("start", selected.slot.start);
    formData.set("durationMin", String(durationMin));
    setError(null);
    start(async () => {
      const res = await bookSlot(formData);
      if (res.ok) router.push(`/dat-san/${res.token}`);
      else {
        setError(res.error);
        router.refresh();
      }
    });
  }

  return (
    <div className="flex flex-col gap-5">
      {courts.map((court) => (
        <div key={court.id} role="group" aria-label={court.name}>
          <h3 className="mb-2 text-sm font-medium text-muted-foreground">{court.name}</h3>
          {court.slots.length === 0 ? (
            <p className="text-sm text-muted-foreground">Không còn giờ trống</p>
          ) : (
            <div className="grid grid-cols-3 gap-2">
              {court.slots.map((slot) => {
                const on = selected?.slot.start === slot.start && selected.slot.courtId === slot.courtId;
                return (
                  <button
                    key={slot.start}
                    type="button"
                    aria-pressed={on}
                    onClick={() => {
                      setSelected({ court, slot });
                      setError(null);
                    }}
                    className={`flex min-h-12 flex-col items-center justify-center rounded-lg border px-1 py-1 text-center outline-none focus-visible:ring-3 focus-visible:ring-ring/50 ${
                      on
                        ? "border-primary bg-primary text-primary-foreground"
                        : "border-border bg-card hover:border-primary/60"
                    }`}
                  >
                    <span className="font-medium">{slot.label}</span>
                    <span className={`text-xs ${on ? "" : "text-muted-foreground"}`}>
                      {formatVnd(slot.price)}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      ))}

      {selected ? (
        <section
          aria-label="Thông tin đặt sân"
          className="sticky bottom-0 -mx-4 max-h-[75dvh] overflow-y-auto border-t border-border bg-card px-4 py-4 shadow-[0_-8px_24px_rgba(0,0,0,0.4)]"
        >
          <p className="font-medium">
            {selected.court.name} · {dayLabel} · {selected.slot.label}–{selected.slot.endLabel}
          </p>
          <dl className="mt-2 grid grid-cols-2 gap-y-1 text-sm">
            <dt className="text-muted-foreground">Tổng tiền</dt>
            <dd className="text-right font-medium">{formatVnd(selected.slot.price)}</dd>
            <dt className="text-muted-foreground">Tiền cọc</dt>
            <dd className="text-right font-medium">{formatVnd(selected.slot.deposit)}</dd>
          </dl>
          {cancellationPolicy ? (
            <p className="mt-2 text-sm text-muted-foreground">
              <span className="font-medium text-foreground">Chính sách hủy: </span>
              {cancellationPolicy}
            </p>
          ) : (
            <p className="mt-2 text-sm text-muted-foreground">Chính sách hủy: liên hệ chủ sân.</p>
          )}

          {canBook ? (
            <form action={submit} className="mt-3 flex flex-col gap-3">
              <label className="flex flex-col gap-1 text-sm">
                Tên của bạn
                <input name="name" required maxLength={80} autoComplete="name" className={field} />
              </label>
              <label className="flex flex-col gap-1 text-sm">
                Số điện thoại
                <input
                  name="phone"
                  type="tel"
                  inputMode="tel"
                  required
                  autoComplete="tel"
                  className={field}
                />
              </label>
              {error ? (
                <p role="alert" className="text-sm text-destructive">
                  {error}
                </p>
              ) : null}
              <button
                type="submit"
                disabled={pending}
                className="min-h-12 rounded-lg bg-primary px-4 font-semibold text-primary-foreground outline-none focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-60"
              >
                {pending ? "Đang giữ chỗ..." : "Đặt sân"}
              </button>
            </form>
          ) : callPhone ? (
            <a
              href={`tel:${callPhone}`}
              className="mt-3 flex min-h-12 items-center justify-center rounded-lg bg-primary px-4 font-semibold text-primary-foreground outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
            >
              Gọi đặt sân: {callPhone}
            </a>
          ) : (
            <p className="mt-3 text-sm text-muted-foreground">Vui lòng liên hệ chủ sân để đặt.</p>
          )}
        </section>
      ) : null}
    </div>
  );
}
