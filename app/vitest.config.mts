import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const TEST_DB_URL =
  process.env.TEST_DATABASE_URL ??
  "postgres://postgres:postgres@localhost:5432/sanbong_test";

export default defineConfig({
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
    },
  },
});
