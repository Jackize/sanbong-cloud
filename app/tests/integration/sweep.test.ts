import { beforeEach, describe, expect, it } from "vitest";
import { sweepExpiredHolds } from "@/server/bookings";
import { resetDb } from "../helpers/db";

// The periodic job in instrumentation.ts calls sweepExpiredHolds every minute,
// so it must be safe to run back to back and report 0 once nothing is left.
describe("sweepExpiredHolds idempotence", () => {
  beforeEach(resetDb);

  it("runs twice in a row without error; the second run expires nothing", async () => {
    const now = new Date();
    await expect(sweepExpiredHolds(now)).resolves.toBeGreaterThanOrEqual(0);
    await expect(sweepExpiredHolds(now)).resolves.toBe(0);
  });
});
