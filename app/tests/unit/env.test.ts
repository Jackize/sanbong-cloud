import { describe, expect, it } from "vitest";
import { parseEnv } from "@/lib/env";

const base = {
  DATABASE_URL: "postgres://u:p@db:5432/x",
  ROOT_DOMAIN: "sanbong.cloud",
  APP_URL: "https://app.sanbong.cloud",
  BETTER_AUTH_SECRET: "x".repeat(32),
};
const key = Buffer.alloc(32, 1).toString("base64");

describe("parseEnv", () => {
  it("requires PAYOS_CONFIG_KEY in production", () => {
    expect(() => parseEnv({ ...base, NODE_ENV: "production" })).toThrow(/PAYOS_CONFIG_KEY/);
    expect(() => parseEnv({ ...base, NODE_ENV: "production", PAYOS_CONFIG_KEY: "" })).toThrow(/PAYOS_CONFIG_KEY/);
    expect(parseEnv({ ...base, NODE_ENV: "production", PAYOS_CONFIG_KEY: key }).PAYOS_CONFIG_KEY).toBe(key);
  });

  it("keeps it optional in development, tests and during next build", () => {
    expect(parseEnv({ ...base, NODE_ENV: "development" }).PAYOS_CONFIG_KEY).toBeUndefined();
    expect(parseEnv({ ...base, NODE_ENV: "test" }).PAYOS_CONFIG_KEY).toBeUndefined();
    expect(
      parseEnv({ ...base, NODE_ENV: "production", NEXT_PHASE: "phase-production-build" }).PAYOS_CONFIG_KEY,
    ).toBeUndefined();
  });

  it("still rejects a key that is not 32 bytes", () => {
    expect(() => parseEnv({ ...base, NODE_ENV: "development", PAYOS_CONFIG_KEY: "c2hvcnQ=" })).toThrow();
  });
});
