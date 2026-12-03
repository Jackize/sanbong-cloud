import { z } from "zod";

const schema = z.object({
  DATABASE_URL: z.string().min(1),
  ROOT_DOMAIN: z.string().min(1),
  APP_URL: z.string().url(),
  BETTER_AUTH_SECRET: z.string().min(16),
  // 32 bytes, base64. Optional in dev/tests; required at runtime in production (see parseEnv).
  PAYOS_CONFIG_KEY: z
    .string()
    .optional()
    .refine((v) => !v || Buffer.from(v, "base64").length === 32, {
      message: "PAYOS_CONFIG_KEY must be 32 bytes, base64-encoded",
    }),
  RESEND_API_KEY: z.string().optional(),
  MAIL_FROM: z.string().default("SanBong <no-reply@localhost>"),
  VAPID_PUBLIC_KEY: z.string().optional(),
  VAPID_PRIVATE_KEY: z.string().optional(),
  UPLOAD_DIR: z.string().default("./uploads"),
  VAPID_SUBJECT: z.string().default("mailto:admin@localhost"),
});

export type Env = z.infer<typeof schema>;

function clean(raw: NodeJS.ProcessEnv) {
  // Treat empty strings (e.g. blank lines in .env) as unset.
  return Object.fromEntries(Object.entries(raw).filter(([, v]) => v !== ""));
}

/**
 * Validates the environment. In production PAYOS_CONFIG_KEY is required (payOS credentials are
 * encrypted with it), except while `next build` collects page data, which never reads it.
 */
export function parseEnv(raw: NodeJS.ProcessEnv): Env {
  const e = schema.parse(clean(raw));
  const production = raw.NODE_ENV === "production" && raw.NEXT_PHASE !== "phase-production-build";
  if (production && !e.PAYOS_CONFIG_KEY) {
    throw new Error("PAYOS_CONFIG_KEY is required in production (openssl rand -base64 32)");
  }
  return e;
}

export const env: Env = parseEnv(process.env);
