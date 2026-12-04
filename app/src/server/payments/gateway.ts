import { PayOS } from "@payos/node";
import { eq } from "drizzle-orm";
import { decryptSecret } from "@/lib/crypto";
import { db } from "@/server/db/client";
import { tenantPaymentConfigs } from "@/server/db/schema";
import { WebhookSignatureError } from "./errors";
import { FakeGateway } from "./fake-gateway";

export interface PaymentGateway {
  createLink(i: {
    orderCode: number;
    amount: number;
    description: string;
    returnUrl: string;
    cancelUrl: string;
    expiredAt: number; // unix seconds
  }): Promise<{ checkoutUrl: string; qrCode: string }>;
  /** Throws when the signature is invalid. */
  verifyWebhook(body: unknown): Promise<{ orderCode: number; amount: number; code: string }>;
  confirmWebhookUrl(url: string): Promise<void>;
}

export type PayosCredentials = { clientId: string; apiKey: string; checksumKey: string };

/** Wraps @payos/node v2 (`paymentRequests.create`, `webhooks.verify`, `webhooks.confirm`). */
export class PayOSGateway implements PaymentGateway {
  private client: PayOS;
  constructor(creds: PayosCredentials) {
    this.client = new PayOS({
      clientId: creds.clientId,
      apiKey: creds.apiKey,
      checksumKey: creds.checksumKey,
    });
  }

  async createLink(i: Parameters<PaymentGateway["createLink"]>[0]) {
    const res = await this.client.paymentRequests.create({
      orderCode: i.orderCode,
      amount: i.amount,
      description: i.description.slice(0, 9),
      returnUrl: i.returnUrl,
      cancelUrl: i.cancelUrl,
      expiredAt: i.expiredAt,
    });
    return { checkoutUrl: res.checkoutUrl, qrCode: res.qrCode };
  }

  async verifyWebhook(body: unknown) {
    // verify() checks the HMAC signature and throws on mismatch / malformed data.
    let data;
    try {
      data = await this.client.webhooks.verify(body as Parameters<PayOS["webhooks"]["verify"]>[0]);
    } catch (err) {
      throw new WebhookSignatureError(err instanceof Error ? err.message : undefined);
    }
    return { orderCode: data.orderCode, amount: data.amount, code: data.code };
  }

  async confirmWebhookUrl(url: string) {
    await this.client.webhooks.confirm(url);
  }
}

type GatewayFactory = (tenantId: string, creds?: PayosCredentials) => Promise<PaymentGateway | null>;
let factoryOverride: GatewayFactory | null = null;

export function setGatewayFactoryForTests(factory: GatewayFactory | null) {
  factoryOverride = factory;
}

let fake: FakeGateway | null = null;
function fakeEnabled() {
  return process.env.PAYMENT_GATEWAY === "fake" && process.env.NODE_ENV !== "production";
}

/**
 * Gateway for a tenant. With `creds` (config not yet saved) it is built from them;
 * otherwise from the tenant's stored config. Null when the tenant has none.
 */
export async function gatewayForTenant(
  tenantId: string,
  creds?: PayosCredentials,
): Promise<PaymentGateway | null> {
  if (factoryOverride) return factoryOverride(tenantId, creds);
  if (!creds) {
    const [cfg] = await db
      .select()
      .from(tenantPaymentConfigs)
      .where(eq(tenantPaymentConfigs.tenantId, tenantId));
    if (!cfg) return null;
    if (fakeEnabled()) return (fake ??= new FakeGateway());
    return new PayOSGateway({
      clientId: decryptSecret(cfg.payosClientIdEnc),
      apiKey: decryptSecret(cfg.payosApiKeyEnc),
      checksumKey: decryptSecret(cfg.payosChecksumKeyEnc),
    });
  }
  if (fakeEnabled()) return (fake ??= new FakeGateway());
  return new PayOSGateway(creds);
}
