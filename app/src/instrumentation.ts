export async function register() {
  // Node server runtime only (the literal comparison lets Next drop this from
  // the edge bundle), and never while `next build` collects page data.
  if (
    process.env.NEXT_RUNTIME === "nodejs" &&
    process.env.NEXT_PHASE !== "phase-production-build"
  ) {
    const { startHoldSweeper } = await import("./instrumentation-node");
    startHoldSweeper();
  }
}
