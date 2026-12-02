import { WebhookSignatureError } from "./errors";
import type { PaymentGateway } from "./gateway";

type CreateLinkInput = Parameters<PaymentGateway["createLink"]>[0];

/**
 * In-memory gateway for tests and (non-production) e2e runs.
 * `verifyWebhook` accepts a body with `signature === 'valid'` and reads
 * `{ data: { orderCode, amount, code } }`.
 */
export class FakeGateway implements PaymentGateway {
  createLinkCalls: CreateLinkInput[] = [];
  confirmedUrls: string[] = [];
  failCreateLink = false;
  rejectConfirm = false;

  /** Without a key, `signature === 'valid'` is accepted; with one, the signature must equal it. */
  constructor(private readonly checksumKey?: string) {}

  async createLink(i: CreateLinkInput) {
    this.createLinkCalls.push(i);
    if (this.failCreateLink) throw new Error("fake createLink failure");
    return {
      checkoutUrl: `https://pay.test/checkout/${i.orderCode}`,
      qrCode: `fake-qr-${i.orderCode}`,
    };
  }

  async verifyWebhook(body: unknown) {
    const b = body as { signature?: unknown; data?: { orderCode?: unknown; amount?: unknown; code?: unknown } };
    if (!b || b.signature !== (this.checksumKey ?? "valid") || !b.data) throw new WebhookSignatureError();
    return {
      orderCode: Number(b.data.orderCode),
      amount: Number(b.data.amount),
      code: String(b.data.code ?? "00"),
    };
  }

  async confirmWebhookUrl(url: string) {
    if (this.rejectConfirm) throw new Error("payOS rejected the webhook url");
    this.confirmedUrls.push(url);
  }
}
