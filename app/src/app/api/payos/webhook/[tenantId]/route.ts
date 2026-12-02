import { WebhookSignatureError } from "@/server/payments/errors";
import { handlePayosWebhook } from "@/server/payments/service";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ok = () => Response.json({ success: true });

export async function POST(
  req: Request,
  { params }: { params: Promise<{ tenantId: string }> },
) {
  const { tenantId } = await params;
  // Nothing to verify against: acknowledge so payOS (and its URL check) is satisfied.
  if (!UUID.test(tenantId)) return ok();

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return Response.json({ success: false }, { status: 400 });
  }

  try {
    await handlePayosWebhook(tenantId, body);
  } catch (err) {
    if (err instanceof WebhookSignatureError) return Response.json({ success: false }, { status: 400 });
    throw err; // unexpected: 500 so payOS retries
  }
  return ok();
}
