import { setTimeout as wait } from "node:timers/promises";
import { pool } from "../apps/api/src/config.ts";
import { processPendingRecoveryDeliveries } from "../apps/api/src/security-ops.ts";

const stop = new AbortController();
process.once("SIGINT", () => stop.abort());
process.once("SIGTERM", () => stop.abort());
try {
  do {
    let delay = 5000;
    try {
      const batch = await processPendingRecoveryDeliveries();
      if (batch.attempted === 25) delay = 250;
      if (batch.failed)
        console.error("Recovery deliveries awaiting retry:", batch.failed);
    } catch {
      console.error("Recovery delivery worker could not process its queue.");
      if (process.argv.includes("--once")) process.exitCode = 1;
    }
    if (process.argv.includes("--once") || stop.signal.aborted) break;
    await wait(delay, undefined, { signal: stop.signal }).catch((error) => {
      if (!stop.signal.aborted) throw error;
    });
  } while (!stop.signal.aborted);
} finally {
  await pool.end();
}
