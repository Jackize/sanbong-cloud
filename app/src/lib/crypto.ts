import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { env } from "@/lib/env";

function key(): Buffer {
  if (!env.PAYOS_CONFIG_KEY) throw new Error("PAYOS_CONFIG_KEY is not configured");
  return Buffer.from(env.PAYOS_CONFIG_KEY, "base64");
}

/** AES-256-GCM. Output: `iv.tag.cipher`, each base64url. */
export function encryptSecret(plain: string): string {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", key(), iv);
  const enc = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return [iv, c.getAuthTag(), enc].map((b) => b.toString("base64url")).join(".");
}

export function decryptSecret(enc: string): string {
  const parts = enc.split(".");
  if (parts.length !== 3) throw new Error("Invalid encrypted value");
  const [iv, tag, data] = parts.map((p) => Buffer.from(p, "base64url"));
  if (iv.length !== 12 || tag.length !== 16) throw new Error("Invalid encrypted value");
  const d = createDecipheriv("aes-256-gcm", key(), iv);
  d.setAuthTag(tag);
  return Buffer.concat([d.update(data), d.final()]).toString("utf8");
}
