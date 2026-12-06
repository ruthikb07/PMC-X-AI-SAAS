"use client";
import { useEffect, useRef, useState, type FormEvent } from "react";
import type { Request } from "./rfqs";
type Count = {
  id: string;
  number: number;
  warehouse_code: string;
  reference: string;
  batch: string;
  code: string;
  unit: string;
  expected: string;
  observed: string;
  variance: string;
  notes: string;
  counted_at: string;
  counter: string;
  decision: "approved" | "rejected" | null;
  reason: string | null;
  reviewed_at: string | null;
  reviewer: string | null;
  eligible_reviewer: boolean;
  stale: boolean;
};
type Register = {
  manager: boolean;
  stores: { code: string; name: string; revision: number }[];
  materials: {
    id: string;
    code: string;
    name: string;
    unit: string;
    active: boolean;
  }[];
  lots: {
    warehouse_code: string;
    material_id: string;
    batch: string;
    balance: string;
    movements: string;
  }[];
  counts: Count[];
};
export default function StockCounts({
  project,
  request,
  onStockChange,
}: {
  project: string;
  request: Request;
  onStockChange: () => Promise<void>;
}) {
  const url = "/v1/projects/" + project + "/stock-counts";
  const [data, setData] = useState<Register | null>(null),
    [warehouse, setWarehouse] = useState(""),
    [material, setMaterial] = useState(""),
    [batch, setBatch] = useState(""),
    [busy, setBusy] = useState(true),
    [error, setError] = useState(""),
    [notice, setNotice] = useState(""),
    [version, setVersion] = useState(0);
  const alive = useRef(false),
    last = useRef<{ key: string; operation: string } | null>(null);
  async function run(write?: () => Promise<string>) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const message = await write?.(),
        next = await request<Register>(url);
      if (alive.current) {
        setData(next);
        setNotice(message ?? "");
        setVersion((v) => v + 1);
        last.current = null;
        setWarehouse("");
        setMaterial("");
        setBatch("");
      }
    } catch (e) {
      if (alive.current) {
        if ([401, 403, 404].includes((e as { status: number }).status))
          setData(null);
        setError((e as Error).message);
      }
    } finally {
      if (alive.current) setBusy(false);
    }
  }
  useEffect(() => {
    alive.current = true;
    void run();
    return () => {
      alive.current = false;
    };
  }, [url, request]);
  const store = data?.stores.find((w) => w.code === warehouse),
    item = data?.materials.find((m) => m.id === material),
    lots =
      data?.lots.filter(
        (l) => l.warehouse_code === warehouse && l.material_id === material,
      ) ?? [],
    lot = lots.find((l) => l.batch === batch.trim().toUpperCase());
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!store || !item || busy) return;
    const f = new FormData(e.currentTarget),
      body = {
        warehouse,
        warehouseRevision: store.revision,
        material,
        batch: batch.trim().toUpperCase(),
        expectedMovements: lot?.movements ?? "0",
        reference: f.get("reference"),
        observed: f.get("observed"),
        notes: f.get("notes"),
      };
    const key = JSON.stringify(body);
    if (last.current?.key !== key)
      last.current = { key, operation: crypto.randomUUID() };
    const operation = last.current.operation;
    void run(async () => {
      const saved = await request<{ number: number }>(url, {
        ...body,
        operation,
      });
      return "Count " + saved.number + " awaits independent review.";
    });
  }
  function review(e: FormEvent<HTMLFormElement>, c: Count) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    void run(async () => {
      await request(url + "/" + c.id + "/review", {
        decision: f.get("decision"),
        reason: f.get("reason"),
      });
      await onStockChange();
      return "Decision recorded for count " + c.number + ".";
    });
  }
  return (
    <section className="panel boq">
      <h3>Physical stock counts</h3>
      <button disabled={busy} onClick={() => void run()}>
        Refresh count register
      </button>
      {error && <p role="alert">{error}</p>}
      {notice && <p role="status">{notice}</p>}
      {!data && busy && <p>Loading count register…</p>}
      {data && (
        <>
          {data.stores.length && data.materials.length ? (
            <form key={version} onSubmit={submit}>
              <label>
                Count warehouse
                <select
                  aria-label="Count warehouse"
                  required
                  value={warehouse}
                  onChange={(e) => {
                    setWarehouse(e.target.value);
                    setBatch("");
                  }}
                >
                  <option value="">Select warehouse</option>
                  {data.stores.map((w) => (
                    <option key={w.code} value={w.code}>
                      {w.code} · {w.name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Count material
                <select
                  aria-label="Count material"
                  required
                  value={material}
                  onChange={(e) => {
                    setMaterial(e.target.value);
                    setBatch("");
                  }}
                >
                  <option value="">Select material</option>
                  {data.materials.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.code} · {m.name}
                      {m.active ? "" : " (inactive)"}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Count batch
                <input
                  list="stock-count-batches"
                  value={batch}
                  maxLength={100}
                  onChange={(e) => setBatch(e.target.value)}
                />
              </label>
              <datalist id="stock-count-batches">
                {lots
                  .filter((l) => l.batch)
                  .map((l) => (
                    <option key={l.batch} value={l.batch} />
                  ))}
              </datalist>
              {store && item && (
                <p>
                  Book balance · {lot?.balance ?? "0.000"} {item.unit}
                  {lot ? "" : " · No recorded movements for this lot"}
                </p>
              )}
              <label>
                Count sheet reference
                <input name="reference" required maxLength={140} />
              </label>
              <label>
                Observed quantity
                <input
                  name="observed"
                  type="number"
                  min="0"
                  step="0.001"
                  required
                />
              </label>
              <label>
                Count notes
                <input name="notes" required maxLength={600} />
              </label>
              <button disabled={busy || !store || !item}>
                Submit physical count
              </button>
            </form>
          ) : (
            <p>Register a warehouse and material to begin counting.</p>
          )}
          {!data.counts.length && <p>No physical counts recorded.</p>}
          {data.counts.map((c) => (
            <article key={c.id}>
              <h4>
                Count {c.number} · {c.reference}
              </h4>
              <p>
                {c.warehouse_code} · {c.code} · {c.batch || "Unspecified batch"}
              </p>
              <p>
                Book {c.expected} · Counted {c.observed} · Variance {c.variance}{" "}
                {c.unit}
              </p>
              <p>{c.notes}</p>
              <small>
                {c.counter} · {new Date(c.counted_at).toLocaleString()}
              </small>
              {c.decision ? (
                <p>
                  {c.decision === "approved" ? "Approved" : "Rejected"} ·{" "}
                  {c.reason} · {c.reviewer} ·{" "}
                  {new Date(c.reviewed_at!).toLocaleString()}
                </p>
              ) : (
                <>
                  <p>
                    {c.stale
                      ? "Stock changed since count. A recount is required."
                      : "Awaiting independent review."}
                  </p>
                  {data.manager && c.eligible_reviewer && (
                    <form onSubmit={(e) => review(e, c)}>
                      <label>
                        Count decision
                        <select
                          aria-label={"Decision for count " + c.number}
                          name="decision"
                          required
                          defaultValue=""
                        >
                          <option value="">Select decision</option>
                          <option value="approved" disabled={c.stale}>
                            Approve count
                          </option>
                          <option value="rejected">Reject count</option>
                        </select>
                      </label>
                      <label>
                        Review reason
                        <input
                          aria-label={"Reason for count " + c.number}
                          name="reason"
                          required
                          maxLength={600}
                        />
                      </label>
                      <button disabled={busy}>Review count {c.number}</button>
                    </form>
                  )}
                </>
              )}
            </article>
          ))}
        </>
      )}
    </section>
  );
}
