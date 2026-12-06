"use client";
import { useEffect, useRef, useState } from "react";
import type { Request } from "./rfqs";
type Batch = { material_id: string; code: string; unit: string; batch: string };
type Event = {
  event_id: string;
  kind: string;
  occurred_at: string;
  actor: string;
  reference: string;
  source_ref: string;
  origin: string | null;
  destination: string | null;
  details: Record<string, string>;
};
type Trace = {
  material: { code: string; unit: string };
  batch: string;
  positions: { warehouse_code: string; balance: string }[];
  packages: {
    package_name: string;
    number: number;
    reference: string;
    issued: string;
    installed: string;
    wasted: string;
    returned: string;
    remaining: string;
  }[];
  events: Event[];
  next: string | null;
};
const names: Record<string, string> = {
  receipt: "Goods receipt",
  issue: "Work-package issue",
  transfer: "Warehouse transfer",
  use: "Material use",
  use_reversal: "Material-use reversal",
  return: "Unused material return",
  count: "Physical count",
  count_review: "Count decision",
};
const labels: Record<string, string> = {
  purchaseOrder: "Purchase order",
  deliveryDate: "Delivery date",
  accepted: "Accepted",
  rejected: "Rejected",
  reason: "Reason",
  quantity: "Quantity",
  installed: "Installed",
  wasted: "Wasted",
  workDate: "Work date",
  notes: "Notes",
  installedRestored: "Installed quantity restored",
  wasteRestored: "Waste quantity restored",
  issue: "Original issue",
  expected: "Book balance",
  observed: "Observed",
  variance: "Variance",
  decision: "Decision",
  adjustment: "Stock adjustment",
};
export default function BatchHistory({
  project,
  request,
}: {
  project: string;
  request: Request;
}) {
  const url = "/v1/projects/" + project + "/batch-history",
    [batches, setBatches] = useState<Batch[]>([]),
    [selected, setSelected] = useState(""),
    [trace, setTrace] = useState<Trace | null>(null),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(true);
  const sequence = useRef(0);
  async function load() {
    const current = ++sequence.current;
    setBusy(true);
    setError("");
    setBatches([]);
    setTrace(null);
    setSelected("");
    try {
      const result = await request<Batch[]>(url);
      if (current === sequence.current) setBatches(result);
    } catch (e) {
      if (current === sequence.current) setError((e as Error).message);
    } finally {
      if (current === sequence.current) setBusy(false);
    }
  }
  useEffect(() => {
    void load();
    return () => {
      sequence.current++;
    };
  }, [url, request]);
  async function read(key: string, after?: string) {
    const current = ++sequence.current;
    setSelected(key);
    setError("");
    if (!after) setTrace(null);
    if (!key) {
      setBusy(false);
      return;
    }
    setBusy(true);
    const lot = batches[Number(key)],
      params = new URLSearchParams({ batch: lot.batch });
    if (after) params.set("after", after);
    try {
      const result = await request<Trace>(
        url + "/" + lot.material_id + "?" + params,
      );
      if (current === sequence.current)
        setTrace((previous) => ({
          ...result,
          events:
            after && previous
              ? [...previous.events, ...result.events]
              : result.events,
        }));
    } catch (e) {
      if (current === sequence.current) {
        if ([401, 403, 404].includes((e as { status: number }).status)) {
          setBatches([]);
          setTrace(null);
          setSelected("");
        }
        setError((e as Error).message);
      }
    } finally {
      if (current === sequence.current) setBusy(false);
    }
  }
  return (
    <section className="panel boq">
      <h3>Material batch history</h3>
      <button disabled={busy} onClick={() => void load()}>
        Refresh batch list
      </button>
      {error && <p role="alert">{error}</p>}
      {busy && <p role="status">Loading batch records…</p>}
      {!!batches.length && (
        <label>
          Material and batch
          <select
            aria-label="Material and batch"
            value={selected}
            onChange={(e) => void read(e.target.value)}
          >
            <option value="">Select batch</option>
            {batches.map((b, i) => (
              <option value={i} key={JSON.stringify([b.material_id, b.batch])}>
                {b.code} · {b.batch || "Unspecified batch"}
              </option>
            ))}
          </select>
        </label>
      )}
      {!busy && !error && !batches.length && (
        <p>No recorded batches in this project.</p>
      )}
      {trace && (
        <>
          <h4>
            {trace.material.code} · {trace.batch || "Unspecified batch"}
          </h4>
          {!trace.batch && (
            <p>
              These records have no batch identifier. Their physical source
              cannot be distinguished.
            </p>
          )}
          <h4>Warehouse balances</h4>
          {trace.positions.length ? (
            trace.positions.map((p) => (
              <p key={p.warehouse_code}>
                {p.warehouse_code} · {p.balance} {trace.material.unit}
              </p>
            ))
          ) : (
            <p>No warehouse stock movements for this batch.</p>
          )}
          {trace.packages.length > 0 && (
            <>
              <h4>Work-package balances</h4>
              {trace.packages.map((p) => (
                <article key={p.number}>
                  <strong>
                    {p.package_name} · Issue {p.number}
                  </strong>
                  <p>
                    {p.issued} issued · {p.installed} installed · {p.wasted}{" "}
                    wasted · {p.returned} returned · {p.remaining}{" "}
                    {trace.material.unit} remaining
                  </p>
                </article>
              ))}
            </>
          )}
          <h4>Recorded history</h4>
          {trace.events.map((e) => (
            <article key={e.kind + e.event_id}>
              <h4>
                {names[e.kind]} · {e.reference}
              </h4>
              <p>
                {e.source_ref}
                {e.origin ? " · From " + e.origin : ""}
                {e.destination ? " · To " + e.destination : ""}
              </p>
              <p>
                {Object.entries(e.details)
                  .filter(([, v]) => v !== "")
                  .map(([k, v]) => (labels[k] ?? k) + " " + v)
                  .join(" · ")}
              </p>
              <small>
                {e.actor} · {new Date(e.occurred_at).toLocaleString()}
              </small>
            </article>
          ))}
          {trace.next && (
            <button
              disabled={busy}
              onClick={() => void read(selected, trace.next!)}
            >
              Load older events
            </button>
          )}
        </>
      )}
    </section>
  );
}
