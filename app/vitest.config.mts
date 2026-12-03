import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const TEST_DB_URL =
  process.env.TEST_DATABASE_URL ??
  "postgres://postgres:postgres@localhost:5432/sanbong_test";

export default defineConfig({
  // tsconfig keeps jsx "preserve" for Next; tests that import pages need it compiled.
  oxc: { jsx: { runtime: "automatic" } },
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts"],
    fileParallelism: false,
    globalSetup: ["./tests/global-setup.ts"],
    env: {
      DATABASE_URL: TEST_DB_URL,
      ROOT_DOMAIN: "localhost:3000",
      APP_URL: "http://app.localhost:3000",
      BETTER_AUTH_SECRET: "test-secret-test-secret-test-secret",
      // 32 zero bytes, base64 — test-only key
      UPLOAD_DIR: mkdtempSync(path.join(tmpdir(), "sanbong-uploads-")),
      VAPID_PUBLIC_KEY: "test-public",
      VAPID_PRIVATE_KEY: "test-private",
      RESEND_API_KEY: "re_test",
      PAYOS_CONFIG_KEY: Buffer.alloc(32, 7).toString("base64"),
    },
  },
});
