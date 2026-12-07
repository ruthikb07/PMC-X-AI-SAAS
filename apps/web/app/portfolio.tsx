"use client";
import { useEffect, useState } from "react";
import type { Request } from "./rfqs";
import type { DeliveryFilter } from "./delivery-schedules";

type Signal = {
  id: string;
  name: string;
  overdue: number;
  pending: number;
  shortages: number;
  overdue_lines: number;
  completed_late_lines: number;
  contractor_valuations: {
    contractor_id: string;
    code: string;
    currency: string;
    accepted_count: number;
    accepted_gross: string;
    reversed_count: number;
    reversed_gross: string;
    orders: {
      id: string;
      reference: string;
      contractor: string;
      revision: number;
    }[];
  }[];
  measured_at: string;
  baseline_version: number | null;
  baseline_finish: string | null;
  forecast_finish: string | null;
  finish_variance_days: number | null;
};
type Destination =
  "Overview" | "Reports" | "Reorder levels" | "Schedule" | "Delivery schedule";
function varianceLabel(days: number | null) {
  if (days === null) return "Finish variance unavailable";
  if (days === 0) return "On baseline";
  const magnitude = Math.abs(days);
  return (
    magnitude +
    " calendar " +
    (magnitude === 1 ? "day" : "days") +
    (days > 0 ? " later" : " earlier")
  );
}
const indicators = [
  ["overdue", "Overdue tasks", "Overview", undefined],
  ["pending", "Reports awaiting review", "Reports", undefined],
  ["shortages", "Low-stock alerts", "Reorder levels", undefined],
  ["overdue_lines", "Overdue purchase lines", "Delivery schedule", "overdue"],
  [
    "completed_late_lines",
    "Completed lines with late receipts",
    "Delivery schedule",
    "completed_late",
  ],
] as const;
export default function Portfolio({
  project,
  request,
  open,
  openOrder,
}: {
  project: string;
  request: Request;
  open: (project: string, tab: Destination, filter?: DeliveryFilter) => void;
  openOrder: (
    project: string,
    tab: "Work orders" | "Contractor bills",
    order: string,
  ) => void;
}) {
  const [rows, setRows] = useState<Signal[] | null>(null);
  const [error, setError] = useState("");
  const [refresh, setRefresh] = useState(0);
  useEffect(() => {
    let current = true;
    let sequence = 0;
    async function load() {
      const version = ++sequence;
      try {
        const result = await request<Signal[]>(
          "/v1/projects/" + project + "/portfolio",
        );
        if (current && version === sequence) {
          setRows(result);
          setError("");
        }
      } catch (e) {
        if (current && version === sequence) {
          setRows(null);
          setError((e as Error).message);
        }
      }
    }
    void load();
    const timer = setInterval(load, 30000);
    window.addEventListener("focus", load);
    return () => {
      current = false;
      clearInterval(timer);
      window.removeEventListener("focus", load);
    };
  }, [project, request, refresh]);
  return (
    <section className="panel">
      <div className="section-head">
        <h2>Projects under management</h2>
        <button className="quiet" onClick={() => setRefresh((n) => n + 1)}>
          Refresh portfolio
        </button>
      </div>
      {error && <p role="alert">{error}</p>}
      {!error && !rows && <p role="status">Loading project indicators…</p>}
      {rows && rows.length === 0 && <p>No managed projects in this company.</p>}
      {rows && rows.length > 0 && (
        <>
          <p>
            Updated {new Date(rows[0].measured_at).toLocaleString()}. Open an
            indicator to inspect its project records.
          </p>
          {rows.map((row) => (
            <article key={row.id} aria-label={row.name} className="task">
              <h3>{row.name}</h3>
              <div className="portfolio-indicators">
                {indicators.map(([key, label, destination, filter]) => (
                  <button
                    key={key}
                    aria-label={label + " · " + row[key]}
                    data-active={row[key] > 0}
                    onClick={() => open(row.id, destination, filter)}
                  >
                    <span>{label}</span>
                    <strong>{row[key]}</strong>
                  </button>
                ))}
              </div>
              <div className="split">
                <p>
                  {row.baseline_version
                    ? "Baseline " +
                      row.baseline_version +
                      " · " +
                      row.baseline_finish
                    : "No approved baseline"}
                  <br />
                  {row.forecast_finish
                    ? "Scheduled finish · " + row.forecast_finish
                    : "No scheduled activities"}
                </p>
                <button
                  className="quiet"
                  onClick={() => open(row.id, "Schedule")}
                >
                  {varianceLabel(row.finish_variance_days)} · Open schedule
                </button>
              </div>
              <details>
                <summary>Contractor valuations</summary>
                {!row.contractor_valuations.length && (
                  <p>No reviewed and accepted bills in this project.</p>
                )}
                {row.contractor_valuations.map((group) => (
                  <section key={group.contractor_id + group.currency}>
                    <h4>
                      {group.code} · {group.currency}
                    </h4>
                    <p>
                      Effective accepted bills · {group.accepted_count} ·{" "}
                      {group.currency} {group.accepted_gross} gross
                    </p>
                    <p>
                      Reversed bills · {group.reversed_count} · {group.currency}{" "}
                      {group.reversed_gross} gross removed
                    </p>
                    <ul>
                      {group.orders.map((order) => (
                        <li key={order.id}>
                          <p>
                            {order.contractor} · Contractor revision{" "}
                            {order.revision}
                          </p>
                          <div className="valuation-actions">
                            <button
                              className="quiet"
                              onClick={() =>
                                openOrder(row.id, "Work orders", order.id)
                              }
                            >
                              Open work order {order.reference}
                            </button>
                            <button
                              className="quiet"
                              onClick={() =>
                                openOrder(row.id, "Contractor bills", order.id)
                              }
                            >
                              Bill decisions for {order.reference}
                            </button>
                          </div>
                        </li>
                      ))}
                    </ul>
                  </section>
                ))}
              </details>
            </article>
          ))}
        </>
      )}
    </section>
  );
}
