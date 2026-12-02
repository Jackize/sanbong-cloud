import { execFileSync } from "node:child_process";
import { Pool } from "pg";

async function ensureDatabase(url: string) {
  const u = new URL(url);
  const name = u.pathname.slice(1);
  u.pathname = "/postgres";
  const admin = new Pool({ connectionString: u.toString() });
  try {
    const { rowCount } = await admin.query("select 1 from pg_database where datname = $1", [name]);
    if (!rowCount) await admin.query(`create database "${name.replace(/"/g, "")}"`);
  } finally {
    await admin.end();
  }
}

export default async function globalSetup() {
  await ensureDatabase(process.env.DATABASE_URL!);
  // Child processes inherit the env set by playwright.config (DATABASE_URL, PAYOS_CONFIG_KEY, ...).
  const run = (...args: string[]) => execFileSync("npx", ["tsx", ...args], { stdio: "inherit" });
  run("src/server/db/migrate.ts");
  run("--tsconfig", "tsconfig.json", "scripts/seed-demo.ts");
}
