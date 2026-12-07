"use client";
import { useEffect, useState } from "react";
import type { Request } from "./rfqs";

const labels = {
  overdue_supply: "Outstanding supply is overdue",
  no_open_order: "No outstanding supply on issued orders",
  scheduled_supply: "Outstanding supply is scheduled",
};
type Brief = {
  rule: string;
  scope: string;
  limitation: string;
  measured_at: string;
  evaluated_policies: number;
  findings: {
    material_id: string;
    code: string;
    unit: string;
    signal: keyof typeof labels;
    warehouses: {
      warehouse_code: string;
      warehouse: string;
      level_revision: number;
      on_hand: string;
      minimum: string;
      target: string;
    }[];
    deliveries: {
      order_id: string;
      number: number;
      supplier: string;
      revision: number;
      due: string;
      status: string;
      outstanding: string;
      destination: string;
    }[];
  }[];
};

export default function MaterialRisk({
  project,
  request,
  open,
}: {
  project: string;
  request: Request;
  open: (register: "Reorder levels" | "Delivery schedule") => void;
}) {
  const [brief, setBrief] = useState<Brief | null>(null);
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    let current = true;
    setBrief(null);
    setError("");
    request<Brief>("/v1/projects/" + project + "/material-risk")
      .then((result) => {
        if (current) setBrief(result);
      })
      .catch((e) => {
        if (current) setError(e.message);
      });
    return () => {
      current = false;
    };
  }, [project, request, revision]);
  return (
    <section className="panel">
      <div className="section-head">
        <h2>Warehouse stock and incoming deliveries</h2>
        <button className="quiet" onClick={() => setRevision((n) => n + 1)}>
          Refresh brief
        </button>
      </div>
      {error && <p role="alert">{error}</p>}
      {!brief && !error && (
        <p role="status">Checking stock levels and issued orders…</p>
      )}
      {brief && (
        <>
          <p>
            Warehouse reorder policies evaluated · {brief.evaluated_policies} ·{" "}
            {new Date(brief.measured_at).toLocaleString()}
          </p>
          {!brief.evaluated_policies ? (
            <p>
              Configure a warehouse reorder level to evaluate material supply.
            </p>
          ) : (
            !brief.findings.length && (
              <p>Stock is above every configured reorder point.</p>
            )
          )}
          {brief.findings.map((f) => (
            <article className="task" key={f.material_id} aria-label={f.code}>
              <h3>
                {f.code} · {labels[f.signal]}
              </h3>
              <ul>
                {f.warehouses.map((w) => (
                  <li key={w.warehouse_code}>
                    {w.warehouse_code} · {w.warehouse} · {w.on_hand} {f.unit} on
                    hand · Reorder point {w.minimum} · Target {w.target} ·
                    Policy revision {w.level_revision}
                  </li>
                ))}
              </ul>
              {f.deliveries.length > 0 && (
                <>
                  <h4>Outstanding project deliveries</h4>
                  <ul>
                    {f.deliveries.map((d) => (
                      <li key={d.order_id + d.due}>
                        PO-{d.number} · {d.supplier} · {d.outstanding} {f.unit}{" "}
                        outstanding · {d.due} UTC · {d.status} · {d.destination}{" "}
                        ·{" "}
                        {d.revision
                          ? "Schedule revision " + d.revision
                          : "Issued order date"}
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </article>
          ))}
          <div className="split">
            <button className="quiet" onClick={() => open("Reorder levels")}>
              Inspect reorder levels
            </button>
            <button className="quiet" onClick={() => open("Delivery schedule")}>
              Inspect issued deliveries
            </button>
          </div>
          <details>
            <summary>Rule and limitations</summary>
            <p>
              {brief.rule} · {brief.scope}.
            </p>
            <p>
              A material appears when warehouse stock is at or below its reorder
              point. An outstanding delivery is overdue after its recorded UTC
              due date.
            </p>
            <p>{brief.limitation}</p>
          </details>
        </>
      )}
    </section>
  );
}
