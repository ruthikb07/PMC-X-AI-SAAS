"use client";
import { useTaskChoice } from "./components/task-choice";
import { useEffect, useRef, useState, type FormEvent } from "react";
import type { Request } from "./rfqs";
import MaterialUse from "./material-use";
import StockCounts from "./stock-counts";
import BatchHistory from "./batch-history";

type Register = {
  stores: { code: string; name: string; revision: number }[];
  packages: { id: string; name: string }[];
  lots: {
    warehouse_code: string;
    material_id: string;
    code: string;
    unit: string;
    batch: string;
    balance: string;
  }[];
  postings: {
    number: number;
    kind: "issue" | "transfer";
    source_code: string;
    destination_code: string | null;
    package_name: string | null;
    code: string;
    unit: string;
    batch: string;
    quantity: string;
    reference: string;
    actor: string;
    posted_at: string;
  }[];
};
export default function StockDispatches({
  project,
  request,
}: {
  project: string;
  request: Request;
}) {
  const url = "/v1/projects/" + project + "/stock-dispatches";
  const [showCounts, setShowCounts] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [data, setData] = useState<Register | null>(null),
    [busy, setBusy] = useState(true),
    [error, setError] = useState(""),
    [notice, setNotice] = useState(""),
    [kind, setKind] = useState("issue"),
    [lotIndex, setLotIndex] = useState("");
  const last = useRef<{ fingerprint: string; operation: string } | null>(null),
    active = useRef(false);
  async function refresh() {
    const result = await request<Register>(url);
    if (active.current) {
      setData(result);
      setLotIndex("");
    }
  }
  async function run(fn: () => Promise<void>) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await fn();
    } catch (e) {
      if (active.current) {
        if ([401, 403, 404].includes((e as { status: number }).status))
          setData(null);
        setError((e as Error).message);
      }
    } finally {
      if (active.current) setBusy(false);
    }
  }
  useEffect(() => {
    active.current = true;
    void run(refresh);
    return () => {
      active.current = false;
    };
  }, [url, request]);
  const store = (code: string) => data?.stores.find((s) => s.code === code);
  const available =
    data?.lots.filter(
      (l) => store(l.warehouse_code) && Number(l.balance) > 0,
    ) ?? [];
  const selected = lotIndex !== "" ? available[Number(lotIndex)] : undefined;
  function post(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!selected || busy) return;
    const form = e.currentTarget,
      f = new FormData(form),
      src = store(selected.warehouse_code)!;
    const destination = store(String(f.get("destination")));
    const body = {
      kind,
      source: { code: src.code, revision: src.revision },
      material: selected.material_id,
      batch: selected.batch,
      quantity: String(f.get("quantity")),
      reference: String(f.get("reference")),
      ...(kind === "issue"
        ? { package: f.get("package") }
        : {
            destination: {
              code: destination?.code,
              revision: destination?.revision,
            },
          }),
    };
    const fingerprint = JSON.stringify(body);
    if (last.current?.fingerprint !== fingerprint)
      last.current = { fingerprint, operation: crypto.randomUUID() };
    const operation = last.current.operation;
    void run(async () => {
      const saved = await request<{ number: number }>(url, {
        ...body,
        operation,
      });
      await refresh();
      if (active.current) {
        form.reset();
        last.current = null;
        setNotice("Stock movement " + saved.number + " posted.");
      }
    });
  }
  const mode = useTaskChoice("lots");
  return (
    <>
      <section className="panel boq">
        <h2>Warehouse stock</h2>
        {mode.picker({
          lots: [
            "Available stock",
            "Check the quantity available in each warehouse and batch.",
          ],
          movement: [
            "Move stock",
            "Choose a batch and the receiving warehouse or work package.",
          ],
          use: [
            "Material use",
            "Record material used on a work package or return the balance.",
          ],
          history: [
            "Stock history",
            "Check previous issues and transfers, including who recorded each one.",
          ],
          check: [
            "Verify stock",
            "Trace a batch or compare a physical count with the recorded quantity.",
          ],
        })}
        <div hidden={!mode.show("check")}>
          <button
            aria-expanded={showHistory}
            onClick={() => setShowHistory((v) => !v)}
          >
            {showHistory ? "Close batch history" : "Open batch history"}
          </button>
          {showHistory && data && (
            <BatchHistory project={project} request={request} />
          )}
          <button
            aria-expanded={showCounts}
            onClick={() => setShowCounts((v) => !v)}
          >
            {showCounts ? "Close physical counts" : "Open physical counts"}
          </button>
          {showCounts && data && (
            <StockCounts
              project={project}
              request={request}
              onStockChange={refresh}
            />
          )}
        </div>
        <button disabled={busy} onClick={() => void run(refresh)}>
          Refresh stock
        </button>
        {error && <p role="alert">{error}</p>}
        {notice && <p role="status">{notice}</p>}
        {busy && !data && <p>Loading stock…</p>}
        {data && (
          <>
            <div hidden={!mode.show("lots")}>
              <h3>Available lots</h3>
              {data.lots.length ? (
                <table aria-label="Warehouse lot balances">
                  <thead>
                    <tr>
                      {["Warehouse", "Material", "Batch", "On hand"].map(
                        (h) => (
                          <th key={h}>{h}</th>
                        ),
                      )}
                    </tr>
                  </thead>
                  <tbody>
                    {data.lots.map((l) => (
                      <tr
                        key={JSON.stringify([
                          l.warehouse_code,
                          l.material_id,
                          l.batch,
                        ])}
                      >
                        <td>{l.warehouse_code}</td>
                        <td>{l.code}</td>
                        <td>{l.batch || "Unspecified"}</td>
                        <td>
                          {l.balance} {l.unit}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : (
                <p>Receive a delivery to open a stock lot.</p>
              )}
            </div>
            <div hidden={!mode.show("movement")}>
              {!available.length && (
                <p>Receive stock before making a transfer or issue.</p>
              )}
              {available.length > 0 && (
                <form onSubmit={post}>
                  <h3>Post stock movement</h3>
                  <label>
                    Movement type
                    <select
                      aria-label="Movement type"
                      value={kind}
                      onChange={(e) => setKind(e.target.value)}
                    >
                      <option value="issue">Issue to work package</option>
                      <option value="transfer">Transfer to warehouse</option>
                    </select>
                  </label>
                  <label>
                    Source lot
                    <select
                      aria-label="Source lot"
                      required
                      value={lotIndex}
                      onChange={(e) => setLotIndex(e.target.value)}
                    >
                      <option value="">Select warehouse and batch</option>
                      {available.map((l, i) => (
                        <option value={i} key={i}>
                          {l.warehouse_code} · {l.code} ·{" "}
                          {l.batch || "Unspecified"} · {l.balance} {l.unit}
                        </option>
                      ))}
                    </select>
                  </label>
                  {kind === "issue" ? (
                    <label>
                      Receiving work package
                      <select
                        aria-label="Receiving work package"
                        name="package"
                        required
                        defaultValue=""
                      >
                        <option value="">Select work package</option>
                        {data.packages.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name}
                          </option>
                        ))}
                      </select>
                    </label>
                  ) : (
                    <label>
                      Destination warehouse
                      <select
                        aria-label="Destination warehouse"
                        name="destination"
                        required
                        defaultValue=""
                        key={selected?.warehouse_code}
                      >
                        <option value="">Select warehouse</option>
                        {data.stores
                          .filter((s) => s.code !== selected?.warehouse_code)
                          .map((s) => (
                            <option key={s.code} value={s.code}>
                              {s.code} · {s.name}
                            </option>
                          ))}
                      </select>
                    </label>
                  )}
                  <label>
                    Dispatch quantity
                    <input
                      name="quantity"
                      type="number"
                      min="0.001"
                      max={selected?.balance}
                      step="0.001"
                      required
                    />
                  </label>
                  <label>
                    Dispatch reference
                    <input name="reference" required maxLength={140} />
                  </label>
                  <button disabled={!selected || busy}>Post movement</button>
                </form>
              )}
            </div>
            <div hidden={!mode.show("history")}>
              <h3>Movement history</h3>
              {!data.postings.length && (
                <p>No stock issues or transfers posted.</p>
              )}
              {data.postings.map((p) => (
                <article key={p.number}>
                  <h4>{p.reference}</h4>
                  <p>
                    {p.kind === "issue" ? "Issue" : "Transfer"} {p.number} ·{" "}
                    {p.source_code} → {p.package_name ?? p.destination_code}
                  </p>
                  <p>
                    {p.code} · {p.batch || "Unspecified"} · {p.quantity}{" "}
                    {p.unit}
                  </p>
                  <small>
                    {p.actor} · {new Date(p.posted_at).toLocaleString()}
                  </small>
                </article>
              ))}
            </div>{" "}
          </>
        )}
      </section>
      <div hidden={!mode.show("use")}>
        {data && (
          <MaterialUse
            key={JSON.stringify([project, data.postings.length])}
            stores={data.stores}
            onStockChange={refresh}
            project={project}
            request={request}
          />
        )}
      </div>
    </>
  );
}
