export type OwnerEvent = {
  type: "booking_confirmed" | "booking_needs_attention";
  bookingId: string;
};

/** Stub. Task 9 implements email + web push. */
export async function notifyOwner(tenantId: string, ev: OwnerEvent): Promise<void> {
  void tenantId;
  void ev;
}
