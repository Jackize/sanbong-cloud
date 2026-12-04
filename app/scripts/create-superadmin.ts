import { createSuperadmin } from "@/server/tenants";
import { pool } from "@/server/db/client";

async function main() {
  const [email, password] = process.argv.slice(2);
  if (!email || !password) {
    console.error("Usage: npm run create-superadmin -- <email> <password>");
    process.exitCode = 1;
    return;
  }
  try {
    const id = await createSuperadmin(email, password);
    console.log(`Created superadmin ${email} (${id})`);
  } catch (e) {
    console.error("Failed:", e instanceof Error ? e.message : e);
    process.exitCode = 1;
  } finally {
    await pool.end();
  }
}
void main();
