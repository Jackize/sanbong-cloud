import { defineConfig, devices } from "@playwright/test";

export const E2E_DATABASE_URL =
  process.env.E2E_DATABASE_URL ?? "postgres://postgres:postgres@localhost:5433/sanbong_e2e";

// 3000 by default; set E2E_PORT when something else already holds it.
export const E2E_PORT = Number(process.env.E2E_PORT ?? 3000);

const env = {
  DATABASE_URL: E2E_DATABASE_URL,
  ROOT_DOMAIN: `localhost:${E2E_PORT}`,
  APP_URL: `http://app.localhost:${E2E_PORT}`,
  BETTER_AUTH_SECRET: "e2e-secret-e2e-secret-e2e-secret-00",
  PAYOS_CONFIG_KEY: Buffer.alloc(32, 9).toString("base64"),
  PAYMENT_GATEWAY: "fake",
};
// globalSetup runs in this process and imports server modules that read process.env.
Object.assign(process.env, env);

export default defineConfig({
  testDir: "./tests/e2e",
  globalSetup: "./tests/e2e/global-setup.ts",
  fullyParallel: false,
  workers: 1,
  timeout: 90_000,
  expect: { timeout: 15_000 },
  reporter: "list",
  use: { baseURL: `http://demo.localhost:${E2E_PORT}` },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    command: `npx next dev -p ${E2E_PORT}`,
    url: `http://app.localhost:${E2E_PORT}/login`,
    reuseExistingServer: false,
    timeout: 120_000,
    env,
  },
});
