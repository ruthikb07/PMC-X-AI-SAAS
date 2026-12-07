"use client";
import { useEffect, useRef, useState, type FormEvent } from "react";
import type { Request } from "./rfqs";
import type { ScheduledDelivery as Delivery } from "../../../packages/contracts/views";
type Tranche = { due: string; quantity: string };
type Register = {
  manager: boolean;
  rows: Delivery[];
  receipts: {
    id: string;
    number: number;
    order_id: string;
    material_id: string;
    reference: string;
    delivery_on: string;
    warehouse_code: string;
    batch: string;
    accepted: string;
    rejected: string;
    reason: string;
  }[];
  revisions: {
    order_id: string;
    number: number;
    material_id: string;
    code: string;
    revision: number;
    tranches: Tranche[];
    reason: string;
    author: string;
  }[];
};
const itemKey = (d: Pick<Delivery, "order_id" | "material_id">) =>
  d.order_id + "/" + d.material_id;
export type DeliveryFilter = "all" | "overdue" | "completed_late";
export default function DeliverySchedules({
  project,
  request,
  initialFilter = "all",
}: {
  project: string;
  request: Request;
  initialFilter?: DeliveryFilter;
}) {
  const [filter, setFilter] = useState<DeliveryFilter>(initialFilter);
  const url = "/v1/projects/" + project + "/delivery-schedules";
  const [data, setData] = useState<Register | null>(null),
    [key, setKey] = useState(""),
    [draft, setDraft] = useState<(Tranche & { key: number })[]>([]),
    [busy, setBusy] = useState(true),
    [error, setError] = useState(""),
    [notice, setNotice] = useState("");
  const alive = useRef(false),
    seq = useRef(0),
    pending = useRef<{ signature: string; operation: string } | null>(null);
  async function run(write?: () => Promise<string>) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const note = await write?.(),
        snapshot = await request<Register>(url + "?includeReceipts=true");
      if (alive.current) {
        setData(snapshot);
        setKey("");
        setDraft([]);
        setNotice(note ?? "");
        pending.current = null;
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
  const selected = data?.rows.find((r) => itemKey(r) === key);
  const visibleRows =
    data?.rows.filter(
      (r) => filter === "all" || r.line_performance === filter,
    ) ?? [];
  const visibleLines = new Map(visibleRows.map((row) => [itemKey(row), row]));
  const receiptsByLine = new Map<string, Register["receipts"]>();
  for (const receipt of data?.receipts ?? []) {
    const id = itemKey(receipt);
    const group = receiptsByLine.get(id);
    if (group) group.push(receipt);
    else receiptsByLine.set(id, [receipt]);
  }
  function select(value: string) {
    setKey(value);
    setDraft(
      (data?.rows ?? [])
        .filter((r) => itemKey(r) === value)
        .map((r) => ({ key: ++seq.current, due: r.due, quantity: r.quantity })),
    );
    setError("");
  }
  function edit(id: number, field: keyof Tranche, value: string) {
    setDraft((rows) =>
      rows.map((r) => (r.key === id ? { ...r, [field]: value } : r)),
    );
  }
  function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!selected || busy) return;
    const body = {
        order: selected.order_id,
        material: selected.material_id,
        expectedRevision: selected.revision,
        reason: String(new FormData(e.currentTarget).get("reason")),
        tranches: draft.map(({ due, quantity }) => ({ due, quantity })),
      },
      signature = JSON.stringify(body);
    if (pending.current?.signature !== signature)
      pending.current = { signature, operation: crypto.randomUUID() };
    const operation = pending.current.operation;
    void run(async () => {
      const s = await request<{ revision: number }>(url, {
        ...body,
        operation,
      });
      return "Delivery schedule revision " + s.revision + " saved.";
    });
  }
  return (
    <section className="panel boq">
      <h2>Purchase delivery schedule</h2>
      <button disabled={busy} onClick={() => void run()}>
        Refresh delivery schedule
      </button>
      {error && <p role="alert">{error}</p>}
      {notice && <p role="status">{notice}</p>}
      {busy && !data && <p>Loading delivery dates…</p>}
      {data && (
        <>
          <label>
            <span id="delivery-performance-label">Delivery performance</span>
            <select
              aria-labelledby="delivery-performance-label"
              value={filter}
              onChange={(e) => setFilter(e.target.value as DeliveryFilter)}
            >
              <option value="all">All issued lines</option>
              <option value="overdue">Overdue open lines</option>
              <option value="completed_late">
                Completed lines with late receipts
              </option>
            </select>
          </label>
          {!data.rows.length ? (
            <p>No issued purchase order lines to schedule.</p>
          ) : (
            <>
              {!visibleRows.length && <p>No issued lines match this filter.</p>}
              <div className="boq-ledger">
                <table aria-label="Dated deliveries">
                  <thead>
                    <tr>
                      {[
                        "Due (UTC)",
                        "Order and material",
                        "Destination",
                        "Scheduled",
                        "Accepted",
                        "Outstanding",
                        "Accepted late",
                        "Status",
                      ].map((s) => (
                        <th key={s}>{s}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {visibleRows.map((r) => (
                      <tr key={itemKey(r) + r.due}>
                        <td>{r.due}</td>
                        <th scope="row">
                          PO-{r.number} · {r.code} · {r.unit}
                        </th>
                        <td>{r.destination}</td>
                        <td>{r.quantity}</td>
                        <td>{r.fulfilled}</td>
                        <td>{r.outstanding}</td>
                        <td>{r.late_accepted}</td>
                        <td>{r.status}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p>
                Accepted receipts fill the earliest scheduled quantity first.
                Rejected quantities remain due.
              </p>
              {visibleLines.size > 0 && (
                <details>
                  <summary>Order line and receipt evidence</summary>
                  {[...visibleLines].map(([id, line]) => {
                    const receipts = receiptsByLine.get(id) ?? [];
                    return (
                      <article key={id}>
                        <h3>
                          PO-{line.number} · {line.code} · {line.supplier}
                        </h3>
                        <p>
                          Original delivery date {line.original_due} ·{" "}
                          {line.revision
                            ? "Schedule revision " + line.revision
                            : "Original order schedule"}
                        </p>
                        {receipts.length > 0 ? (
                          <ul>
                            {receipts.map((r) => (
                              <li key={r.id + r.batch}>
                                GRN-{r.number} · {r.reference} · {r.delivery_on}{" "}
                                · {r.warehouse_code} · Batch {r.batch} ·{" "}
                                {r.accepted} {line.unit} accepted · {r.rejected}{" "}
                                rejected{r.reason && " · " + r.reason}
                              </li>
                            ))}
                          </ul>
                        ) : (
                          <p>No goods receipt recorded for this line.</p>
                        )}
                      </article>
                    );
                  })}
                </details>
              )}
              {data.manager && (
                <details>
                  <summary>Revise delivery dates</summary>
                  <label>
                    Order line
                    <select
                      aria-label="Delivery order line"
                      disabled={busy}
                      value={key}
                      onChange={(e) => select(e.target.value)}
                    >
                      <option value="">Select an issued line</option>
                      {Array.from(
                        new Map(data.rows.map((r) => [itemKey(r), r])).values(),
                      ).map((r) => (
                        <option key={itemKey(r)} value={itemKey(r)}>
                          PO-{r.number} · {r.code} · {r.supplier}
                        </option>
                      ))}
                    </select>
                  </label>
                  {selected && (
                    <form key={key} onSubmit={save}>
                      <fieldset disabled={busy}>
                        <legend>
                          PO-{selected.number} · {selected.code} ·{" "}
                          {selected.unit}
                        </legend>
                        <p>
                          Original order date for delivery{" "}
                          {selected.original_due} · Current schedule revision{" "}
                          {selected.revision}
                        </p>
                        {draft.map((d, index) => (
                          <div key={d.key}>
                            <label>
                              Delivery date {index + 1}
                              <input
                                type="date"
                                value={d.due}
                                required
                                onChange={(e) =>
                                  edit(d.key, "due", e.target.value)
                                }
                              />
                            </label>
                            <label>
                              Scheduled quantity {index + 1}
                              <input
                                inputMode="decimal"
                                value={d.quantity}
                                required
                                onChange={(e) =>
                                  edit(d.key, "quantity", e.target.value)
                                }
                              />
                            </label>
                            <button
                              type="button"
                              disabled={draft.length === 1}
                              onClick={() =>
                                setDraft((rows) =>
                                  rows.filter((r) => r.key !== d.key),
                                )
                              }
                            >
                              Remove delivery {index + 1}
                            </button>
                          </div>
                        ))}
                        <button
                          type="button"
                          disabled={draft.length >= 120}
                          onClick={() =>
                            setDraft([
                              ...draft,
                              { key: ++seq.current, due: "", quantity: "" },
                            ])
                          }
                        >
                          Add delivery date
                        </button>
                        <label>
                          Schedule change reason
                          <input name="reason" required maxLength={600} />
                        </label>
                        <button>Save delivery schedule</button>
                      </fieldset>
                    </form>
                  )}
                </details>
              )}
            </>
          )}
          {!!data.revisions.length && (
            <details>
              <summary>Delivery schedule history</summary>
              {data.revisions.map((r) => (
                <article key={r.order_id + r.material_id + r.revision}>
                  <h3>
                    PO-{r.number} · {r.code} · Revision {r.revision}
                  </h3>
                  <p>
                    {r.author} · {r.reason}
                  </p>
                  {r.tranches.map((t) => (
                    <p key={t.due}>
                      {t.due} · {t.quantity}
                    </p>
                  ))}
                </article>
              ))}
            </details>
          )}
        </>
      )}
    </section>
  );
}
