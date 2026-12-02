import { notFound } from "next/navigation";
import QRCode from "qrcode";
import { maskPhone } from "@/lib/phone";
import { formatLocalDay, formatLocalTime } from "@/lib/time";
import { getBookingByToken } from "@/server/bookings";
import { getPaymentLink, getSiteTenant } from "@/server/site";
import { BookingStatus } from "./booking-status";

export const dynamic = "force-dynamic";

export default async function BookingPage({
  params,
}: {
  params: Promise<{ slug: string; token: string }>;
}) {
  const { slug, token } = await params;
  const tenant = await getSiteTenant(slug);
  if (!tenant) notFound();
  if (tenant.status === "suspended") return null; // the layout shows the notice
  const b = await getBookingByToken(token);
  if (!b || b.tenantId !== tenant.id) notFound();

  const link = await getPaymentLink(b.id);
  let qrSrc: string | null = null;
  if (link.qrCode) {
    // payOS returns the VietQR payload string, not an image.
    const svg = await QRCode.toString(link.qrCode, {
      type: "svg",
      margin: 2,
      errorCorrectionLevel: "M",
    });
    qrSrc = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  }

  return (
    <BookingStatus
      token={token}
      venueId={b.venue.id}
      qrSrc={qrSrc}
      checkoutUrl={link.checkoutUrl}
      callPhone={b.venue.phone ?? tenant.phone}
      initial={{
        status: b.status,
        holdExpiresAt: b.holdExpiresAt?.toISOString() ?? null,
      }}
      details={{
        venue: b.venue.name,
        court: b.court.name,
        day: formatLocalDay(b.period.start),
        time: `${formatLocalTime(b.period.start)}–${formatLocalTime(b.period.end)}`,
        totalPrice: b.totalPrice,
        depositAmount: b.depositAmount,
        customerName: b.customerName,
        customerPhone: maskPhone(b.customerPhone),
      }}
    />
  );
}
