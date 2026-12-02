import { z } from "zod";

const schema = z.object({
  DATABASE_URL: z.string().min(1),
  ROOT_DOMAIN: z.string().min(1),
  APP_URL: z.string().url(),
  BETTER_AUTH_SECRET: z.string().min(16),
  // 32 bytes, base64. Optional so dev/tests run without payment setup.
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

export const env: Env = schema.parse(clean(process.env));
