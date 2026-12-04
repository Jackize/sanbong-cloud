import { sweepExpiredHolds } from "@/server/bookings";

const SWEEP_INTERVAL_MS = 60_000;

/** Expires stale HOLD bookings every minute; never throws, never keeps the process alive. */
export function startHoldSweeper(): void {
  const g = globalThis as { __sanbongSweeper?: NodeJS.Timeout };
  if (g.__sanbongSweeper) return;

  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      const n = await sweepExpiredHolds();
      if (n > 0) console.log(`[sweeper] expired ${n} hold(s)`);
    } catch (err) {
      console.error("[sweeper] failed", err);
    } finally {
      running = false;
    }
  };

  g.__sanbongSweeper = setInterval(tick, SWEEP_INTERVAL_MS);
  g.__sanbongSweeper.unref();
  console.log(`[sweeper] started, every ${SWEEP_INTERVAL_MS / 1000}s`);
}
