import { Pool } from "pg";
import { setTimeout as wait } from "node:timers/promises";

// Deadlines and delivery history are durable. Each database call is one transaction.
export async function runReviewEscalations(connectionString, signal) {
  const pool = new Pool({
    connectionString,
    max: 1,
    application_name: "construction-review-escalations",
    connectionTimeoutMillis: 5000,
    statement_timeout: 20000,
  });
  pool.on("error", (error) =>
    console.error(
      "Review escalation connection closed",
      error.code ?? "connection error",
    ),
  );
  try {
    while (!signal.aborted) {
      let delay = 15000;
      try {
        const { rows } = await pool.query(
          "SELECT deliver_overdue_document_reviews(100) AS delivered",
        );
        if (rows[0].delivered > 0)
          console.info(
            "Overdue document notifications delivered",
            rows[0].delivered,
          );
        if (rows[0].delivered === 100) delay = 250;
      } catch (error) {
        console.error(
          "Review escalation pass will retry",
          error.code ?? "database unavailable",
        );
      }
      try {
        await wait(delay, undefined, { signal });
      } catch (error) {
        if (!signal.aborted) throw error;
      }
    }
  } finally {
    await pool.end();
  }
}
