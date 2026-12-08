"use client";
import { useEffect, useRef, useState, type FormEvent } from "react";
import type { Named } from "../../../packages/contracts/views";

type Request = <T>(url: string, body?: unknown) => Promise<T>;
type Item = {
  code: string;
  description: string;
  unit: string;
  rate: string;
  remaining: string;
  currency: string;
  revision: number;
};
type ContractOption = {
  id: string;
  reference: string;
  title: string;
  contractor: string;
  package: string;
  currency: string;
  effective_value: string;
};
type Order = {
  id: string;
  reference: string;
  contractor: string;
  contractor_revision: number;
  package: string;
  contract_id?: string | null;
  contract_reference?: string | null;
  scope: string;
  retention_percent: string | null;
  retention_cap: string | null;
  deduction_percent: string | null;
  deduction_basis: string | null;
  status: "issued" | "draft" | "withdrawn";
  reason: string | null;
  boq_revision: number;
  total: string;
  effective_total?: string;
  variation_version?: number;
  currency: string;
  lines: {
    code: string;
    description: string;
    unit: string;
    rate: string;
    quantity: string;
    amount: string;
    effectiveQuantity?: string;
    effectiveRate?: string;
    effectiveAmount?: string;
  }[];
};
type Ledger = {
  items: Item[];
  contractors: (Named & { revision: number })[];
  contracts?: ContractOption[];
  orders: Order[];
  totals: { currency: string; amount: string }[];
};
const emptyLine = () => ({ code: "", quantity: "", rate: "" });
export default function WorkOrders({
  project,
  valuationOrder = "",
  packages,
  request,
}: {
  project: string;
  valuationOrder?: string;
  packages: Named[];
  request: Request;
}) {
  const url = "/v1/projects/" + project + "/work-orders";
  const [ledger, setLedger] = useState<Ledger | null>(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [notice, setNotice] = useState("");
  const [lines, setLines] = useState([emptyLine()]),
    [editor, setEditor] = useState(false);
  const [withholding, setWithholding] = useState(false);
  const pending = useRef<{ signature: string; operation: string } | null>(null);
  useEffect(() => {
    let live = true;
    request<Ledger>(url)
      .then((v) => {
        if (live) setLedger(v);
      })
      .catch((e) => {
        if (live) setError(e.message);
      });
    return () => {
      live = false;
    };
  }, [url, request]);
  async function run(action: () => Promise<string>) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const message = await action();
      setLedger(await request<Ledger>(url));
      setEditor(false);
      setWithholding(false);
      setLines([emptyLine()]);
      pending.current = null;
      setNotice(message);
    } catch (e) {
      if ([401, 403, 404].includes((e as { status?: number }).status ?? 0)) {
        setLedger(null);
        setEditor(false);
      }
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  function record(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!ledger?.items.length) return;
    const { retention, cap, deduction, basis, contractId, ...fields } =
      Object.fromEntries(new FormData(event.currentTarget));
    const contractor = ledger.contractors.find(
      (c) => c.id === fields.contractor,
    );
    if (!contractor) return;
    const data = {
      ...fields,
      ...(contractId ? { contractId } : {}),
      contractorRevision: contractor.revision,
      revision: ledger.items[0].revision,
      lines,
      ...(withholding && {
        withholding: {
          retentionPercent: retention,
          ...(cap && { retentionCap: cap }),
          deductionPercent: deduction,
          basis,
        },
      }),
    };
    const signature = JSON.stringify(data);
    if (pending.current?.signature !== signature)
      pending.current = { signature, operation: crypto.randomUUID() };
    const operation = pending.current.operation;
    void run(async () => {
      await request(url, { operation, ...data });
      return "Work order draft saved.";
    });
  }
  function change(
    index: number,
    values: Partial<ReturnType<typeof emptyLine>>,
  ) {
    setLines((rows) =>
      rows.map((r, i) => (i === index ? { ...r, ...values } : r)),
    );
  }
  const canDraft = !!(
    ledger?.items.length &&
    ledger.contractors.length &&
    packages.length
  );
  const visibleOrders =
    ledger?.orders.filter((o) => !valuationOrder || o.id === valuationOrder) ??
    [];
  return (
    <section className="panel boq">
      <h2>Contractor work orders</h2>
      {error && <p role="alert">{error}</p>}
      {notice && <p role="status">{notice}</p>}
      <button
        disabled={busy}
        onClick={() =>
          void run(async () => "Directory and commitments refreshed.")
        }
      >
        Refresh work orders
      </button>
      {!ledger && !error && <p role="status">Loading work orders…</p>}
      {ledger && (
        <>
          {!valuationOrder && (
            <>
              <h3>Issued commitments</h3>
              {ledger.totals.length ? (
                ledger.totals.map((t) => (
                  <p key={t.currency}>
                    {t.currency} {t.amount} committed
                  </p>
                ))
              ) : (
                <p>No commitments issued.</p>
              )}
              {!canDraft && (
                <p>
                  Create a work package, register an active contractor and
                  approve a BOQ to draft an order.
                </p>
              )}
              {canDraft && !editor && (
                <button disabled={busy} onClick={() => setEditor(true)}>
                  Draft work order
                </button>
              )}
            </>
          )}
          {!valuationOrder && editor && (
            <form onSubmit={record}>
              <fieldset disabled={busy}>
                <legend>
                  New work order · BOQ revision {ledger.items[0].revision}
                </legend>
                <label>
                  Order reference
                  <input name="reference" required maxLength={64} />
                </label>
                <label>
                  Contractor
                  <select
                    aria-label="Contractor"
                    name="contractor"
                    required
                    defaultValue=""
                  >
                    <option disabled value="">
                      Choose contractor
                    </option>
                    {ledger.contractors.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Contract work package
                  <select
                    aria-label="Contract work package"
                    name="package"
                    required
                    defaultValue=""
                  >
                    <option disabled value="">
                      Choose package
                    </option>
                    {packages.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </label>
                {!!ledger.contracts?.length && (
                  <label>
                    Contract agreement (optional)
                    <select
                      aria-label="Contract agreement (optional)"
                      name="contractId"
                      defaultValue=""
                    >
                      <option value="">Standalone work order</option>
                      {ledger.contracts.map((ct) => (
                        <option key={ct.id} value={ct.id}>
                          {ct.reference} · {ct.title} ({ct.currency}{" "}
                          {ct.effective_value})
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                <label>
                  Scope of work
                  <textarea name="scope" required maxLength={2000} />
                </label>
                <label>
                  <input
                    type="checkbox"
                    checked={withholding}
                    onChange={(e) => setWithholding(e.target.checked)}
                  />
                  Record contract withholding terms
                </label>
                {withholding && (
                  <fieldset>
                    <legend>Contract withholding terms</legend>
                    <label>
                      Retention on gross (%)
                      <input
                        type="number"
                        name="retention"
                        min="0"
                        max="100"
                        step="0.001"
                        required
                      />
                    </label>
                    <label>
                      Maximum retained ({ledger.items[0].currency}, optional)
                      <input type="number" name="cap" min="0" step="0.01" />
                    </label>
                    <label>
                      Agreed deduction after retention (%)
                      <input
                        type="number"
                        name="deduction"
                        min="0"
                        max="100"
                        step="0.001"
                        required
                      />
                    </label>
                    <label>
                      Contract clause and deduction purpose
                      <input name="basis" maxLength={1000} required />
                    </label>
                  </fieldset>
                )}
                {lines.map((line, i) => (
                  <fieldset key={i}>
                    <legend>Item {i + 1}</legend>
                    <label>
                      BOQ item
                      <select
                        aria-label="BOQ item"
                        value={line.code}
                        required
                        onChange={(e) => {
                          const row = ledger.items.find(
                            (l) => l.code === e.target.value,
                          );
                          change(i, {
                            code: row?.code ?? "",
                            rate: row?.rate ?? "",
                            quantity: "",
                          });
                        }}
                      >
                        <option value="">Select item</option>
                        {ledger.items.map((l) => (
                          <option
                            key={l.code}
                            value={l.code}
                            disabled={lines.some(
                              (other, j) => j !== i && other.code === l.code,
                            )}
                          >
                            {l.code} · {l.description} · {l.remaining} {l.unit}{" "}
                            available
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      Order quantity
                      <input
                        required
                        type="text"
                        inputMode="decimal"
                        pattern="[0-9]{1,12}(\.[0-9]{1,3})?"
                        value={line.quantity}
                        onChange={(e) =>
                          change(i, { quantity: e.target.value })
                        }
                      />
                    </label>
                    <label>
                      Contract unit rate ({ledger.items[0].currency})
                      <input
                        required
                        type="text"
                        inputMode="decimal"
                        pattern="[0-9]{1,12}(\.[0-9]{1,4})?"
                        value={line.rate}
                        onChange={(e) => change(i, { rate: e.target.value })}
                      />
                    </label>
                    {lines.length > 1 && (
                      <button
                        type="button"
                        onClick={() =>
                          setLines((rows) => rows.filter((_, j) => j !== i))
                        }
                      >
                        Remove item {i + 1}
                      </button>
                    )}
                  </fieldset>
                ))}
                {lines.length < Math.min(500, ledger.items.length) && (
                  <button
                    type="button"
                    onClick={() => setLines((rows) => [...rows, emptyLine()])}
                  >
                    Add item
                  </button>
                )}
                <button>Save work order draft</button>
                <button
                  type="button"
                  onClick={() => {
                    setEditor(false);
                    setWithholding(false);
                    setLines([emptyLine()]);
                  }}
                >
                  Discard entry
                </button>
              </fieldset>
            </form>
          )}
          <h3>
            {valuationOrder
              ? "Issued order behind this valuation"
              : "Order register"}
          </h3>
          {!visibleOrders.length && (
            <p>
              {valuationOrder
                ? "No matching work order."
                : "No work orders recorded."}
            </p>
          )}
          {visibleOrders.map((o) => (
            <article key={o.id}>
              <h3>
                {o.reference} · {o.status}
              </h3>
              <p>
                {o.contractor} · {o.package}
              </p>
              <p>{o.scope}</p>
              {o.retention_percent !== null && (
                <p>
                  Retention {o.retention_percent}% of gross
                  {o.retention_cap !== null &&
                    " up to " + o.currency + " " + o.retention_cap}
                  . Agreed deduction {o.deduction_percent}% after retention.{" "}
                  {o.deduction_basis}
                </p>
              )}
              <p>
                BOQ revision {o.boq_revision} · Contractor revision{" "}
                {o.contractor_revision}
              </p>
              <div className="boq-ledger">
                <table aria-label={o.reference + " terms"}>
                  <thead>
                    <tr>
                      {[
                        "BOQ item",
                        o.variation_version ? "Issued quantity" : "Quantity",
                        "Unit",
                        o.variation_version ? "Issued rate" : "Contract rate",
                        o.variation_version ? "Issued amount" : "Amount",
                        ...(o.variation_version
                          ? [
                              "Current quantity",
                              "Current rate",
                              "Current amount",
                            ]
                          : []),
                      ].map((label) => (
                        <th key={label}>{label}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {o.lines.map((l) => (
                      <tr key={l.code}>
                        <td>
                          {l.code} · {l.description}
                        </td>
                        <td>{l.quantity}</td>
                        <td>{l.unit}</td>
                        <td>{l.rate}</td>
                        <td>{l.amount}</td>
                        {!!o.variation_version && (
                          <>
                            <td>{l.effectiveQuantity}</td>
                            <td>{l.effectiveRate}</td>
                            <td>{l.effectiveAmount}</td>
                          </>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p>
                {o.variation_version ? "Issued order total" : "Order total"} ·{" "}
                {o.currency} {o.total}
              </p>
              {!!o.variation_version && (
                <p>
                  Current commitment · {o.currency} {o.effective_total} ·
                  Variation revision {o.variation_version}
                </p>
              )}
              {o.reason && <p>{o.reason}</p>}
              {o.status === "draft" && (
                <details>
                  <summary>Review {o.reference}</summary>
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      const fields = Object.fromEntries(
                        new FormData(e.currentTarget),
                      );
                      void run(async () => {
                        await request(url + "/" + o.id + "/decision", fields);
                        return "Work order decision recorded.";
                      });
                    }}
                  >
                    <label>
                      Order decision
                      <select
                        aria-label="Order decision"
                        name="decision"
                        required
                        defaultValue=""
                      >
                        <option disabled value="">
                          Choose decision
                        </option>
                        <option value="issued">Issue commitment</option>
                        <option value="withdrawn">Withdraw draft</option>
                      </select>
                    </label>
                    <label>
                      Decision reason (required for withdrawal)
                      <input name="reason" maxLength={1000} />
                    </label>
                    <button disabled={busy}>Record order decision</button>
                  </form>
                </details>
              )}
            </article>
          ))}
        </>
      )}
    </section>
  );
}
