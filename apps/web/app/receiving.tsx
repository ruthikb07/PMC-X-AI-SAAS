"use client";
import { useTaskChoice } from "./components/task-choice";
import { useState, useEffect, useRef, type FormEvent } from "react";
import type { Request } from "./rfqs";
import type { ReceivingRegister as Register } from "../../../packages/contracts/views";
const today = () => new Date().toISOString().slice(0, 10);
export default function Receiving({
  project,
  request,
  onSchedule,
}: {
  project: string;
  request: Request;
  onSchedule: () => void;
}) {
  const base = "/v1/projects/" + project + "/receiving";
  const [data, setData] = useState<Register | null>(null),
    [order, setOrder] = useState(""),
    [warehouse, setWarehouse] = useState(""),
    [edit, setEdit] = useState(""),
    [rows, setRows] = useState<number[]>([0]),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [notice, setNotice] = useState(""),
    [formKey, setFormKey] = useState(0);
  const seq = useRef(0),
    last = useRef<{ key: string; operation: string } | null>(null);
  useEffect(() => {
    let alive = true;
    request<Register>(base)
      .then((r) => {
        if (alive) setData(r);
      })
      .catch((e) => {
        if (alive) setError(e.message);
      });
    return () => {
      alive = false;
    };
  }, [base, request]);
  async function run(write?: () => Promise<string>) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const msg = await write?.();
      setData(await request<Register>(base));
      setOrder("");
      setWarehouse("");
      setEdit("");
      setRows([0]);
      setFormKey((k) => k + 1);
      last.current = null;
      setNotice(msg ?? "Receiving register refreshed.");
    } catch (e) {
      if ([401, 403, 404].includes((e as { status?: number }).status ?? 0))
        setData(null);
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  function operation(route: string, payload: unknown) {
    const key = JSON.stringify([route, payload]);
    if (last.current?.key !== key)
      last.current = { key, operation: crypto.randomUUID() };
    return last.current.operation;
  }
  const old = data?.warehouses.find((w) => w.code === edit),
    selected = data?.orders.find((o) => o.id === order),
    wh = data?.warehouses.find((w) => w.code === warehouse);
  function saveWarehouse(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const f = new FormData(event.currentTarget),
      body = {
        code: f.get("code"),
        name: f.get("name"),
        location: f.get("location"),
        active: f.get("active") === "yes",
        expectedRevision: old?.revision ?? 0,
      };
    void run(async () => {
      const r = await request<{ code: string; revision: number }>(
        base + "/warehouses",
        { ...body, operation: operation("warehouse", body) },
      );
      return "Warehouse " + r.code + " revision " + r.revision + " saved.";
    });
  }
  function receive(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!wh || !selected) return;
    const f = new FormData(event.currentTarget);
    const lines = rows.map((row) => ({
      material: String(f.get("item" + row)),
      batch: String(f.get("batch" + row) ?? ""),
      accepted: String(f.get("accepted" + row) || "0"),
      rejected: String(f.get("rejected" + row) || "0"),
      reason: String(f.get("reason" + row) ?? ""),
    }));
    const body = {
      order,
      warehouse,
      warehouseRevision: wh.revision,
      reference: f.get("reference"),
      deliveryOn: f.get("date"),
      lines,
    };
    void run(async () => {
      const r = await request<{ number: number }>(base, {
        ...body,
        operation: operation("receipt", body),
      });
      return "Posted GRN-" + r.number + ".";
    });
  }
  const mode = useTaskChoice("arrival");
  return (
    <section className="panel boq">
      <h2>Warehouse receiving</h2>
      <button type="button" onClick={onSchedule}>
        View scheduled deliveries
      </button>
      <button disabled={busy} onClick={() => void run()}>
        Refresh receiving
      </button>
      {error && <p role="alert">{error}</p>}
      {notice && <p role="status">{notice}</p>}
      {!data && !error && <p role="status">Loading receiving register…</p>}
      {data && (
        <>
          {mode.picker({
            arrival: [
              "Record delivery",
              "Choose the order and store. Keep accepted and rejected quantities separate.",
            ],
            balance: [
              "Stock and orders",
              "Compare available stock with what remains to be delivered.",
            ],
            history: [
              "Received goods",
              "Find earlier receipts and check the supplier, batch and quantities.",
            ],
          })}
          <div hidden={!mode.show("arrival")}>
            {data.manager && (
              <details>
                <summary>Manage warehouses</summary>
                <label>
                  Warehouse to edit
                  <select
                    aria-label="Warehouse to edit"
                    value={edit}
                    onChange={(e) => setEdit(e.target.value)}
                  >
                    <option value="">New warehouse</option>
                    {data.warehouses.map((w) => (
                      <option key={w.code} value={w.code}>
                        {w.code} · {w.name}
                      </option>
                    ))}
                  </select>
                </label>
                <form key={formKey + edit} onSubmit={saveWarehouse}>
                  <label>
                    Warehouse code
                    <input
                      name="code"
                      defaultValue={old?.code}
                      readOnly={!!old}
                      required
                      maxLength={40}
                    />
                  </label>
                  <label>
                    Warehouse name
                    <input
                      name="name"
                      defaultValue={old?.name}
                      required
                      maxLength={140}
                    />
                  </label>
                  <label>
                    Physical location
                    <input
                      name="location"
                      defaultValue={old?.location}
                      required
                      maxLength={300}
                    />
                  </label>
                  <label>
                    Warehouse status
                    <select
                      name="active"
                      aria-label="Warehouse status"
                      defaultValue={old?.active === false ? "no" : "yes"}
                    >
                      <option value="yes">Active</option>
                      <option value="no">Inactive</option>
                    </select>
                  </label>
                  <button disabled={busy}>Save warehouse</button>
                </form>
              </details>
            )}
            <h3>Record a delivery</h3>
            {data.warehouses.some((w) => w.active) &&
            data.orders.some((o) =>
              o.lines.some((l) => /[1-9]/.test(l.remaining)),
            ) ? (
              <form key={"receipt" + formKey} onSubmit={receive}>
                <label>
                  Issued order
                  <select
                    aria-label="Issued order"
                    value={order}
                    required
                    onChange={(e) => {
                      setOrder(e.target.value);
                      setRows([++seq.current]);
                    }}
                  >
                    <option value="" disabled>
                      Select purchase order
                    </option>
                    {data.orders
                      .filter((o) =>
                        o.lines.some((l) => /[1-9]/.test(l.remaining)),
                      )
                      .map((o) => (
                        <option key={o.id} value={o.id}>
                          PO-{o.number} · {o.supplier}
                        </option>
                      ))}
                  </select>
                </label>
                {selected && (
                  <>
                    <p>
                      {selected.destination} · Due {selected.delivery_on}
                    </p>
                    <label>
                      Receiving warehouse
                      <select
                        aria-label="Receiving warehouse"
                        value={warehouse}
                        onChange={(e) => setWarehouse(e.target.value)}
                        required
                      >
                        <option value="" disabled>
                          Select warehouse
                        </option>
                        {data.warehouses
                          .filter((w) => w.active)
                          .map((w) => (
                            <option key={w.code} value={w.code}>
                              {w.code} · {w.name}
                            </option>
                          ))}
                      </select>
                    </label>
                    <label>
                      Delivery note reference
                      <input name="reference" required maxLength={140} />
                    </label>
                    <label>
                      Receipt date (UTC)
                      <input
                        type="date"
                        name="date"
                        min={selected.issued_on}
                        max={today()}
                        defaultValue={today()}
                        required
                      />
                    </label>
                    {rows.map((row, k) => (
                      <fieldset key={row}>
                        <legend>Delivery line {k + 1}</legend>
                        <label>
                          Material
                          <select
                            aria-label={"Material for delivery line " + (k + 1)}
                            name={"item" + row}
                            required
                            defaultValue=""
                          >
                            <option value="" disabled>
                              Select material
                            </option>
                            {selected.lines
                              .filter((l) => /[1-9]/.test(l.remaining))
                              .map((l) => (
                                <option key={l.material} value={l.material}>
                                  {l.code} · {l.name} · {l.remaining} {l.unit}{" "}
                                  outstanding
                                </option>
                              ))}
                          </select>
                        </label>
                        <label>
                          Batch or lot
                          <input name={"batch" + row} maxLength={100} />
                        </label>
                        <label>
                          Accepted quantity
                          <input
                            name={"accepted" + row}
                            inputMode="decimal"
                            defaultValue="0"
                          />
                        </label>
                        <label>
                          Rejected quantity
                          <input
                            name={"rejected" + row}
                            inputMode="decimal"
                            defaultValue="0"
                          />
                        </label>
                        <label>
                          Rejection reason
                          <input name={"reason" + row} maxLength={600} />
                        </label>
                        {rows.length > 1 && (
                          <button
                            type="button"
                            onClick={() =>
                              setRows(rows.filter((r) => r !== row))
                            }
                          >
                            Remove line {k + 1}
                          </button>
                        )}
                      </fieldset>
                    ))}
                    <button
                      type="button"
                      disabled={rows.length >= 200 || busy}
                      onClick={() => setRows([...rows, ++seq.current])}
                    >
                      Add another batch or material
                    </button>
                    <button disabled={busy}>Post goods receipt</button>
                  </>
                )}
              </form>
            ) : (
              <p>
                An active warehouse and an issued purchase order with
                outstanding quantities are required.
              </p>
            )}
          </div>
          <div hidden={!mode.show("balance")}>
            <h3>Warehouse stock</h3>
            {!data.stock.length ? (
              <p>No accepted stock recorded.</p>
            ) : (
              <div className="boq-ledger">
                <table aria-label="Warehouse stock">
                  <thead>
                    <tr>
                      <th>Warehouse</th>
                      <th>Material</th>
                      <th>Batch</th>
                      <th>Balance</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.stock.map((s) => (
                      <tr
                        key={JSON.stringify([
                          s.warehouse_code,
                          s.code,
                          s.batch,
                        ])}
                      >
                        <td>{s.warehouse_code}</td>
                        <td>{s.code}</td>
                        <td>{s.batch || "Unspecified"}</td>
                        <td>
                          {s.balance} {s.unit}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <h3>Order fulfilment</h3>
            {data.orders.map((o) => (
              <div key={o.id}>
                <p>
                  PO-{o.number} · {o.supplier}
                </p>
                {o.lines.map((l) => (
                  <p key={l.material}>
                    {l.code} · {l.accepted} {l.unit} accepted · {l.rejected}{" "}
                    rejected · {l.remaining} outstanding
                  </p>
                ))}
              </div>
            ))}
          </div>
          <div hidden={!mode.show("history")}>
            <h3>Goods receipt history</h3>
            {!data.receipts.length && <p>No deliveries recorded.</p>}
            {data.receipts.map((r) => (
              <article key={r.id}>
                <h4>
                  GRN-{r.number} · {r.reference}
                </h4>
                <p>
                  PO-{r.order_number} · {r.warehouse_name} · {r.delivery_on} ·{" "}
                  {r.receiver}
                </p>
                {r.lines.map((l) => (
                  <p key={JSON.stringify([l.code, l.batch])}>
                    {l.code} · {l.batch || "Unspecified batch"} · {l.accepted}{" "}
                    {l.unit} accepted · {l.rejected} rejected
                    {l.reason && " · " + l.reason}
                  </p>
                ))}
              </article>
            ))}
          </div>
        </>
      )}
    </section>
  );
}
