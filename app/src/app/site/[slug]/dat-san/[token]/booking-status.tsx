"use client";

import { useEffect, useState } from "react";
import { formatVnd } from "@/lib/money";

type Initial = { status: string; holdExpiresAt: string | null };
type Details = {
  venue: string;
  court: string;
  day: string;
  time: string;
  totalPrice: number;
  depositAmount: number;
  customerName: string;
  customerPhone: string;
};

const btn =
  "flex min-h-12 w-full items-center justify-center rounded-lg px-4 font-semibold outline-none focus-visible:ring-3 focus-visible:ring-ring/50";

/** How long the page keeps polling after the hold expired (late transfers can still confirm). */
const LATE_WATCH_MS = 10 * 60_000;

function fmt(ms: number) {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
}

export function BookingStatus({
  token,
  venueId,
  qrSrc,
  checkoutUrl,
  callPhone,
  initial,
  details,
}: {
  token: string;
  venueId: string;
  qrSrc: string | null;
  checkoutUrl: string | null;
  callPhone: string | null;
  initial: Initial;
  details: Details;
}) {
  const [state, setState] = useState<Initial>(initial);
  const [now, setNow] = useState(() => Date.now());
  const [copied, setCopied] = useState(false);

  // Keep watching after the hold expires (until 10 minutes past the expiry or past opening this page,
  // whichever is later): a late bank transfer still confirms the booking via the webhook, and the
  // customer must see that instead of re-booking and paying twice.
  const [mountedAt] = useState(() => Date.now());
  const expiredAt = state.holdExpiresAt ? new Date(state.holdExpiresAt).getTime() : mountedAt;
  const watching =
    state.status === "HOLD" || (state.status === "EXPIRED" && now < Math.max(expiredAt, mountedAt) + LATE_WATCH_MS);

  useEffect(() => {
    if (!watching) return;
    let stop = false;
    const poll = async () => {
      try {
        const res = await fetch(`/api/public/bookings/${token}`, { cache: "no-store" });
        if (!res.ok || stop) return;
        const j = (await res.json()) as Initial;
        if (!stop) setState({ status: j.status, holdExpiresAt: j.holdExpiresAt });
      } catch {
        // transient network error: try again on the next tick
      }
    };
    const poller = setInterval(poll, 3000);
    const clock = setInterval(() => setNow(Date.now()), 1000);
    return () => {
      stop = true;
      clearInterval(poller);
      clearInterval(clock);
    };
  }, [watching, token]);

  const remaining = state.holdExpiresAt ? new Date(state.holdExpiresAt).getTime() - now : 0;
  // The countdown hit zero: treat as expired right away; the next poll confirms it.
  const status = state.status === "HOLD" && remaining <= 0 ? "EXPIRED" : state.status;

  const summary = (
    <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 rounded-xl border border-border bg-card p-4 text-sm">
      <dt className="text-muted-foreground">Cơ sở</dt>
      <dd className="text-right">{details.venue}</dd>
      <dt className="text-muted-foreground">Sân</dt>
      <dd className="text-right">{details.court}</dd>
      <dt className="text-muted-foreground">Ngày</dt>
      <dd className="text-right">{details.day}</dd>
      <dt className="text-muted-foreground">Giờ</dt>
      <dd className="text-right">{details.time}</dd>
      <dt className="text-muted-foreground">Khách</dt>
      <dd className="text-right">
        {details.customerName} · {details.customerPhone}
      </dd>
      <dt className="text-muted-foreground">Tổng tiền</dt>
      <dd className="text-right">{formatVnd(details.totalPrice)}</dd>
      <dt className="text-muted-foreground">Tiền cọc</dt>
      <dd className="text-right font-medium">{formatVnd(details.depositAmount)}</dd>
    </dl>
  );

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopied(true);
    } catch {
      window.prompt("Sao chép link:", window.location.href);
    }
  }

  const callOwner = callPhone ? (
    <a href={`tel:${callPhone}`} className={`${btn} border border-border bg-card`}>
      Gọi chủ sân: {callPhone}
    </a>
  ) : null;

  if (status === "HOLD") {
    return (
      <main className="flex flex-col gap-4">
        <h1 className="text-xl font-semibold">Thanh toán tiền cọc</h1>
        <p className="text-sm text-muted-foreground">
          Giữ chỗ còn{" "}
          <span data-testid="countdown" suppressHydrationWarning className="font-mono text-lg font-semibold text-foreground">
            {fmt(remaining)}
          </span>
          . Quét mã bằng app ngân hàng để cọc {formatVnd(details.depositAmount)}.
        </p>
        {qrSrc ? (
          <div className="mx-auto w-full max-w-72 rounded-xl bg-white p-2">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={qrSrc} alt="Mã QR thanh toán" className="aspect-square w-full" />
          </div>
        ) : null}
        {checkoutUrl ? (
          <a
            href={checkoutUrl}
            target="_blank"
            rel="noopener noreferrer"
            className={`${btn} bg-primary text-primary-foreground`}
          >
            Mở trang thanh toán
          </a>
        ) : null}
        <p className="text-center text-sm text-muted-foreground" aria-live="polite">
          Trang sẽ tự cập nhật sau khi nhận được tiền.
        </p>
        {summary}
      </main>
    );
  }

  if (status === "CONFIRMED") {
    return (
      <main className="flex flex-col gap-4">
        <h1 className="text-xl font-semibold text-primary">Đã đặt sân thành công</h1>
        <p className="text-sm text-muted-foreground">Lưu link này để xem lại đơn đặt sân của bạn.</p>
        {summary}
        <button type="button" onClick={copyLink} className={`${btn} border border-border bg-card`}>
          {copied ? "Đã sao chép link" : "Sao chép link"}
        </button>
      </main>
    );
  }

  if (status === "NEEDS_ATTENTION") {
    return (
      <main className="flex flex-col gap-4">
        <h1 className="text-xl font-semibold">Đã nhận tiền, chủ sân sẽ liên hệ bạn</h1>
        {summary}
        {callOwner}
      </main>
    );
  }

  if (status === "EXPIRED") {
    return (
      <main className="flex flex-col gap-4">
        <h1 className="text-xl font-semibold">Hết thời gian giữ chỗ</h1>
        <div className="rounded-xl border border-primary/40 bg-card p-4 text-sm">
          <p className="font-semibold text-foreground">Bạn đã chuyển khoản tiền cọc? Đừng đặt lại.</p>
          <p className="mt-1 text-muted-foreground">
            Tiền về muộn vẫn được ghi nhận: trang này sẽ tự cập nhật khi nhận được tiền. Nếu chưa thấy cập nhật,
            hãy gọi chủ sân để được xác nhận.
          </p>
        </div>
        {callOwner}
        {watching ? (
          <p className="text-center text-sm text-muted-foreground" aria-live="polite">
            Đang kiểm tra thanh toán…
          </p>
        ) : null}
        {summary}
        <p className="text-sm text-muted-foreground">
          Chưa chuyển khoản?{" "}
          <a href={`/${venueId}`} className="font-medium text-primary underline underline-offset-4">
            Chọn giờ và đặt lại
          </a>
        </p>
      </main>
    );
  }

  if (status === "COMPLETED") {
    return (
      <main className="flex flex-col gap-4">
        <h1 className="text-xl font-semibold">Đơn đã hoàn thành</h1>
        <p className="text-sm text-muted-foreground">Cảm ơn bạn đã đặt sân. Hẹn gặp lại!</p>
        {summary}
        <a href={`/${venueId}`} className={`${btn} border border-border bg-card`}>
          Đặt sân lần nữa
        </a>
      </main>
    );
  }

  if (status === "NO_SHOW") {
    return (
      <main className="flex flex-col gap-4">
        <h1 className="text-xl font-semibold">Đơn được ghi nhận là không đến</h1>
        <p className="text-sm text-muted-foreground">Nếu có nhầm lẫn, vui lòng liên hệ chủ sân.</p>
        {summary}
        {callOwner}
      </main>
    );
  }

  return (
    <main className="flex flex-col gap-4">
      <h1 className="text-xl font-semibold">Đơn đã hủy</h1>
      {summary}
      {callOwner}
      <a href={`/${venueId}`} className={`${btn} border border-border bg-card`}>
        Đặt sân khác
      </a>
    </main>
  );
}
