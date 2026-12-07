"use client";
import { useEffect, useRef, useState, type FormEvent } from "react";
import type { Request } from "./rfqs";
import { readImage } from "./read-image";
type Order = {
  order_id: string;
  number: number;
  supplier: string;
  material_id: string;
  code: string;
  name: string;
  unit: string;
  rate: string;
  currency: string;
};
type Lot = {
  order_id: string;
  receipt_id: string;
  material_id: string;
  number: number;
  batch: string;
  warehouse_code: string;
  available: string;
};
type Invoice = {
  id: string;
  order_id: string;
  number: number;
  reference: string;
  revision: number;
  issued_on: string;
  currency: string;
  order_currency: string;
  tax: string;
  freight: string;
  stated_total: string;
  calculated_total: string;
  total_difference: string;
  excess_tax: string;
  excess_freight: string;
  line_variance: boolean;
  receipt_shortage: boolean;
  document_id: string;
  document_revision: number;
  document_name: string;
  own: boolean;
  author: string;
  reviewer: string;
  reason: string;
  status: string;
  lines: {
    code: string;
    quantity: string;
    rate: string;
    amount: string;
    order_rate: string;
    unallocated: string;
    excess_goods: string;
    allocations: { number: number; batch: string; quantity: string }[];
  }[];
};
type Reconciliation = {
  order_id: string;
  number: number;
  supplier: string;
  currency: string;
  committed_total: string;
  committed_goods: string;
  committed_freight: string;
  committed_tax: string;
  accepted_goods: string;
  unbilled_goods: string;
  matched_total: string;
  matched_freight: string;
  matched_tax: string;
  open_commitment: string;
  rounding_difference: string;
};
type ReconciledLine = {
  order_id: string;
  material_id: string;
  code: string;
  unit: string;
  ordered: string;
  accepted: string;
  rejected: string;
  remaining: string;
  matched_quantity: string;
  unbilled_quantity: string;
  rate: string;
  matched_goods: string;
  rounding_difference: string;
};
type Register = {
  duplicateEvidence: {
    supplier_code: string;
    currency: string;
    amount: string;
    digest: string;
    evaluated_at: string;
    claims: {
      id: string;
      reference: string;
      revision: number;
      order_number: number;
      status: string;
    }[];
  }[];
  orders: Order[];
  receipts: Lot[];
  invoices: Invoice[];
  reconciliation: Reconciliation[];
  reconciledLines: ReconciledLine[];
};
const lotKey = (r: Lot) => [r.receipt_id, r.material_id, r.batch].join("/");
export default function SupplierInvoices({
  project,
  request,
}: {
  project: string;
  request: Request;
}) {
  const base = "/v1/projects/" + project,
    url = base + "/supplier-invoices";
  const [data, setData] = useState<Register | null>(null),
    [order, setOrder] = useState(""),
    [busy, setBusy] = useState(true),
    [error, setError] = useState(""),
    [notice, setNotice] = useState("");
  const live = useRef(false),
    previous = useRef<{ key: string; operation: string } | null>(null);
  async function run(action?: () => Promise<string>) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const message = await action?.(),
        snapshot = await request<Register>(url);
      if (live.current) {
        setData(snapshot);
        setNotice(message ?? "");
      }
    } catch (e) {
      if (live.current) {
        if ([401, 403, 404].includes((e as { status: number }).status))
          setData(null);
        setError((e as Error).message);
      }
    } finally {
      if (live.current) setBusy(false);
    }
  }
  useEffect(() => {
    live.current = true;
    void run();
    return () => {
      live.current = false;
    };
  }, [url, request]);
  const offered = data?.orders.filter((o) => o.order_id === order) ?? [],
    lots = data?.receipts.filter((l) => l.order_id === order) ?? [];
  const flaggedClaims = new Set(
    data?.duplicateEvidence.flatMap((group) =>
      group.claims.map((claim) => claim.id),
    ),
  );
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!data || busy) return;
    const form = e.currentTarget,
      f = new FormData(form),
      field = (k: string) => String(f.get(k) ?? "").trim();
    void run(async () => {
      const lines = offered.flatMap((o) => {
        const quantity = field("quantity/" + o.material_id),
          rate = field("rate/" + o.material_id);
        const allocations = lots
          .filter((l) => l.material_id === o.material_id && field(lotKey(l)))
          .map((l) => ({
            receipt: l.receipt_id,
            batch: l.batch,
            quantity: field(lotKey(l)),
          }));
        if (!quantity && !rate && !allocations.length) return [];
        if (!quantity || !rate)
          throw Error(
            "Enter both the invoice quantity and unit rate for " + o.code + ".",
          );
        return [{ material: o.material_id, quantity, rate, allocations }];
      });
      if (!lines.length) throw Error("Enter at least one invoice line.");
      const reference = field("reference"),
        prior = data.invoices.find(
          (i) =>
            i.order_id === order &&
            i.reference.toUpperCase() === reference.toUpperCase(),
        );
      const file = f.get("source") as File,
        image = await readImage(file);
      const digest = Array.from(
        new Uint8Array(
          await crypto.subtle.digest("SHA-256", await file.arrayBuffer()),
        ),
        (b) => b.toString(16).padStart(2, "0"),
      ).join("");
      const source = await request<{ id: string; revision: number }>(
        base + "/documents",
        {
          name: "Invoice " + digest,
          audience: "procurement",
          expectedRevision: 0,
          image,
        },
      );
      const body = {
        order,
        reference,
        expectedRevision: prior?.status === "returned" ? prior.revision : 0,
        issuedOn: field("date"),
        currency: field("currency"),
        tax: field("tax"),
        freight: field("freight"),
        statedTotal: field("total"),
        document: source.id,
        documentRevision: source.revision,
        lines,
      };
      const key = JSON.stringify(body);
      if (previous.current?.key !== key)
        previous.current = { key, operation: crypto.randomUUID() };
      const saved = await request<{ revision: number }>(url, {
        ...body,
        operation: previous.current.operation,
      });
      form.reset();
      setOrder("");
      return (
        reference + " submitted for review · Revision " + saved.revision + "."
      );
    });
  }
  return (
    <section>
      <h2>Supplier invoice matching</h2>
      {error && <p role="alert">{error}</p>}
      {notice && <p role="status">{notice}</p>}
      {busy && !data && <p>Loading invoices…</p>}
      <button disabled={busy} onClick={() => void run()}>
        Refresh invoices
      </button>
      {data && (
        <>
          <section
            aria-label="Potential duplicate claims"
            id="invoice-evidence-check"
          >
            <h3>Potential duplicate claims</h3>
            {!data.duplicateEvidence.length && (
              <p>
                No current invoice references share the same original file,
                supplier, currency and positive total.
              </p>
            )}
            {data.duplicateEvidence.length > 0 && (
              <p>
                Compare the claims before review. One attachment can
                legitimately cover several invoices.
              </p>
            )}
            {data.duplicateEvidence.map((group) => (
              <article
                className="task"
                key={[
                  group.supplier_code,
                  group.currency,
                  group.amount,
                  group.digest,
                ].join("/")}
              >
                <h4>
                  {group.supplier_code} · {group.currency} {group.amount} per
                  claim
                </h4>
                <p>
                  {group.claims.length} references share identical original file
                  bytes.
                </p>
                <ul>
                  {group.claims.map((claim) => (
                    <li key={claim.id}>
                      <a href={"#invoice-" + claim.id}>
                        {claim.reference} · Revision {claim.revision} · PO-
                        {claim.order_number} · {claim.status}
                      </a>
                    </li>
                  ))}
                </ul>
                <details>
                  <summary>Evidence match details</summary>
                  <p>
                    Checked{" "}
                    <time dateTime={group.evaluated_at}>
                      {new Date(group.evaluated_at).toLocaleString()}
                    </time>
                    . Each listed reference uses an original attachment with
                    this SHA-256 digest.
                  </p>
                  <code style={{ overflowWrap: "anywhere" }}>
                    {group.digest}
                  </code>
                  <p>
                    Rescanned or edited copies may have different file bytes.
                  </p>
                </details>
              </article>
            ))}
          </section>
          <h3>Record an invoice</h3>
          {data.orders.length === 0 ? (
            <p>Issue a purchase order to record its supplier invoice.</p>
          ) : (
            <form onSubmit={submit}>
              <fieldset disabled={busy}>
                <label>
                  Invoice purchase order
                  <select
                    aria-label="Invoice purchase order"
                    value={order}
                    onChange={(e) => setOrder(e.target.value)}
                    required
                  >
                    <option value="">Select issued order</option>
                    {Array.from(
                      new Map(data.orders.map((o) => [o.order_id, o])).values(),
                    ).map((o) => (
                      <option key={o.order_id} value={o.order_id}>
                        PO-{o.number} · {o.supplier}
                      </option>
                    ))}
                  </select>
                </label>
                {offered.length > 0 && (
                  <div key={order}>
                    <label>
                      Supplier invoice reference
                      <input name="reference" required maxLength={140} />
                    </label>
                    <label>
                      Invoice date
                      <input type="date" name="date" required />
                    </label>
                    <label>
                      Invoice currency
                      <select
                        aria-label="Invoice currency"
                        name="currency"
                        defaultValue={offered[0].currency}
                      >
                        {["AED", "EUR", "GBP", "INR", "USD"].map((c) => (
                          <option key={c}>{c}</option>
                        ))}
                      </select>
                    </label>
                    {offered.map((o) => (
                      <fieldset key={o.material_id}>
                        <legend>
                          {o.code} · {o.name}
                        </legend>
                        <p>
                          Order rate {o.currency} {o.rate} per {o.unit}
                        </p>
                        <label>
                          Invoiced quantity · {o.code}
                          <input
                            name={"quantity/" + o.material_id}
                            inputMode="decimal"
                          />
                        </label>
                        <label>
                          Invoice unit rate · {o.code}
                          <input
                            name={"rate/" + o.material_id}
                            inputMode="decimal"
                          />
                        </label>
                        {lots
                          .filter((r) => r.material_id === o.material_id)
                          .map((r) => (
                            <label key={lotKey(r)}>
                              Allocate GRN-{r.number} · {r.batch} ·{" "}
                              {r.available} {o.unit} available
                              <input name={lotKey(r)} inputMode="decimal" />
                            </label>
                          ))}
                      </fieldset>
                    ))}
                    <label>
                      Invoice freight
                      <input
                        name="freight"
                        defaultValue="0"
                        inputMode="decimal"
                        required
                      />
                    </label>
                    <label>
                      Invoice tax
                      <input
                        name="tax"
                        defaultValue="0"
                        inputMode="decimal"
                        required
                      />
                    </label>
                    <label>
                      Supplier stated total
                      <input name="total" inputMode="decimal" required />
                    </label>
                    <label>
                      Original invoice (JPEG or PNG)
                      <input
                        name="source"
                        type="file"
                        accept="image/jpeg,image/png"
                        required
                      />
                    </label>
                    <button>Submit invoice</button>
                  </div>
                )}
              </fieldset>
            </form>
          )}
          <h3>Purchase reconciliation</h3>
          {!data.reconciliation.length && <p>No issued orders to reconcile.</p>}
          {data.reconciliation.map((r) => (
            <details key={r.order_id}>
              <summary>
                Reconcile PO-{r.number} · {r.supplier} · {r.currency}
              </summary>
              <p>
                Committed {r.committed_total} · Matched invoices{" "}
                {r.matched_total} · Open commitment {r.open_commitment}
              </p>
              <p>
                Accepted goods at order rates {r.accepted_goods} · Accepted and
                unbilled goods {r.unbilled_goods}
              </p>
              <p>
                Goods commitment {r.committed_goods} · Freight matched{" "}
                {r.matched_freight} of {r.committed_freight} · Tax matched{" "}
                {r.matched_tax} of {r.committed_tax}
              </p>
              <div className="boq-ledger">
                <table
                  aria-label={"PO-" + r.number + " quantity reconciliation"}
                >
                  <thead>
                    <tr>
                      {[
                        "Material",
                        "Ordered",
                        "Accepted",
                        "Rejected",
                        "Awaiting delivery",
                        "Invoice matched",
                        "Accepted unbilled",
                        "Matched goods value",
                        "Rounding difference",
                      ].map((label) => (
                        <th key={label}>{label}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {data.reconciledLines
                      .filter((l) => l.order_id === r.order_id)
                      .map((l) => (
                        <tr key={l.material_id}>
                          <th scope="row">
                            {l.code} · {l.unit}
                          </th>
                          {[
                            l.ordered,
                            l.accepted,
                            l.rejected,
                            l.remaining,
                            l.matched_quantity,
                            l.unbilled_quantity,
                            l.matched_goods,
                            l.rounding_difference,
                          ].map((v, k) => (
                            <td key={k}>{v}</td>
                          ))}
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>
              {data.invoices
                .filter((i) => i.order_id === r.order_id)
                .map((i) => (
                  <p key={i.id}>
                    <a href={"#invoice-" + i.id}>
                      {i.reference} · Revision {i.revision} · {i.status} ·{" "}
                      {i.currency} {i.stated_total}
                    </a>
                  </p>
                ))}
            </details>
          ))}
          <h3>Invoice register</h3>
          {!data.invoices.length && <p>No supplier invoices recorded.</p>}
          {data.invoices.map((i) => (
            <article key={i.id} id={"invoice-" + i.id}>
              <h4>
                {i.reference} · Revision {i.revision} · {i.status}
              </h4>
              {flaggedClaims.has(i.id) && (
                <p>
                  <a href="#invoice-evidence-check">
                    Compare claims sharing this invoice evidence
                  </a>
                </p>
              )}
              <p>
                PO-{i.number} · {i.issued_on} · Recorded by {i.author}
              </p>
              <p>
                Supplier total {i.currency} {i.stated_total} · Calculated{" "}
                {i.calculated_total} · Difference {i.total_difference}
              </p>
              <p>
                Freight {i.freight} · Tax {i.tax} · Order currency{" "}
                {i.order_currency}
              </p>
              {i.lines.map((l) => (
                <div key={l.code}>
                  <strong>{l.code}</strong>
                  <p>
                    {l.quantity} × {l.rate} = {l.amount} · Order rate{" "}
                    {l.order_rate} · Unallocated {l.unallocated}
                  </p>
                  {Number(l.excess_goods) > 0 && (
                    <p>
                      Above issued line value by {i.order_currency}{" "}
                      {l.excess_goods}.
                    </p>
                  )}
                  {l.allocations.map((a) => (
                    <span key={a.number + "/" + a.batch}>
                      GRN-{a.number} · {a.batch} · {a.quantity} allocated{" "}
                    </span>
                  ))}
                </div>
              ))}
              {i.receipt_shortage && (
                <p>
                  Allocated quantities exceed the remaining accepted receipt
                  balance.
                </p>
              )}
              {i.currency !== i.order_currency && (
                <p>Invoice currency differs from purchase order.</p>
              )}
              {(Number(i.excess_tax) > 0 || Number(i.excess_freight) > 0) && (
                <p>
                  Above order allowance · Tax {i.excess_tax} · Freight{" "}
                  {i.excess_freight}
                </p>
              )}
              <p>
                <a
                  href={
                    base +
                    "/documents/" +
                    i.document_id +
                    "/" +
                    i.document_revision
                  }
                >
                  Open original invoice · Revision {i.document_revision}
                </a>
              </p>
              {i.status === "submitted" ? (
                i.own ? (
                  <p>Awaiting independent review.</p>
                ) : (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      const f = new FormData(e.currentTarget);
                      void run(async () => {
                        await request(url + "/" + i.id + "/review", {
                          decision: f.get("decision"),
                          reason: f.get("reason"),
                        });
                        return "Invoice review recorded.";
                      });
                    }}
                  >
                    <label>
                      Invoice decision
                      <select name="decision" aria-label="Invoice decision">
                        <option value="matched">
                          Match to order and receipts
                        </option>
                        <option value="returned">Return for correction</option>
                      </select>
                    </label>
                    <label>
                      Invoice review reason
                      <input name="reason" maxLength={1500} required />
                    </label>
                    <button disabled={busy}>Record invoice review</button>
                  </form>
                )
              ) : (
                <p>
                  {i.reviewer} · {i.reason}
                </p>
              )}
            </article>
          ))}
        </>
      )}
    </section>
  );
}
