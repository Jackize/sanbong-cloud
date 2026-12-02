import { maskPhone } from "@/lib/phone";
import { getBookingByToken } from "@/server/bookings";

export const dynamic = "force-dynamic";

export async function GET(_req: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const b = await getBookingByToken(token);
  if (!b) return Response.json({ error: "not_found" }, { status: 404 });
  // A hold past its deadline is already dead for the customer, even before the sweeper flips it.
  const status =
    b.status === "HOLD" && b.holdExpiresAt && b.holdExpiresAt.getTime() <= Date.now()
      ? "EXPIRED"
      : b.status;
  return Response.json(
    {
      status,
      holdExpiresAt: b.holdExpiresAt?.toISOString() ?? null,
      court: b.court.name,
      start: b.period.start.toISOString(),
      end: b.period.end.toISOString(),
      totalPrice: b.totalPrice,
      depositAmount: b.depositAmount,
      customerPhone: maskPhone(b.customerPhone),
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
