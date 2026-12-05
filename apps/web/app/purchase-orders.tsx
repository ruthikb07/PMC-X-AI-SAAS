"use client";
import { useEffect, useState, useRef, type FormEvent } from "react";
import type { Request } from "./rfqs";
type Item = {
  material: string;
  code: string;
  name: string;
  revision: number;
  specification: string;
  unit: string;
  quantity: string;
  rate: string;
  amount: string;
};
type Offer = {
  offer: string;
  rfq_number: number;
  demand_number: number;
  supplier: string;
  supplier_code: string;
  reference: string;
  revision: number;
  currency: string;
  total: string;
  required_by: string;
  document_id: string;
  document_revision: number;
  valid_until: string;
  package: string;
  terms: string;
  lines: Item[];
};
type Limit = {
  currency: string;
  revision: number;
  ceiling: string;
  reason: string;
  author: string;
  recorded_at: string;
};
type Order = Offer & {
  id: string;
  number: number;
  status: "issued" | "submitted" | "returned";
  author: string;
  own: boolean;
  basis: string;
  destination: string;
  delivery_on: string;
  reason: string | null;
  reviewer: string | null;
  reviewed_at: string | null;
  approval_ceiling: string | null;
  limit_revision: number | null;
  goods: string;
  freight: string;
  tax: string;
};
type Register = {
  owner: boolean;
  offers: Offer[];
  orders: Order[];
  limits: Limit[];
  commitments: { currency: string; amount: string }[];
};
function lines(items: Item[], currency: string) {
  return (
    <div className="boq-ledger">
      <table>
        <thead>
          <tr>
            <th>Material</th>
            <th>Specification</th>
            <th>Quantity</th>
            <th>Unit price</th>
            <th>Amount</th>
          </tr>
        </thead>
        <tbody>
          {items.map((i) => (
            <tr key={i.material}>
              <td>
                {i.code} · {i.name} · Rev {i.revision}
              </td>
              <td>{i.specification}</td>
              <td>
                {i.quantity} {i.unit}
              </td>
              <td>
                {currency} {i.rate}
              </td>
              <td>
                {currency} {i.amount}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
function download(o: Order, projectName: string) {
  const text = [
    projectName,
    "Purchase order PO-" + o.number,
    "Supplier: " + o.supplier + " (" + o.supplier_code + ")",
    `Quotation: ${o.reference} rev ${o.revision} · RFQ-${o.rfq_number}`,
    "Deliver to " + o.destination + " by " + o.delivery_on,
    "Work package: " + o.package,
    o.terms,
    "",
    ...o.lines.map(
      (l) =>
        `${l.code} · ${l.name} · rev ${l.revision} · ${l.specification}\n${l.quantity} ${l.unit} at ${o.currency} ${l.rate} = ${l.amount}`,
    ),
    "",
    `Goods ${o.currency} ${o.goods} · Freight ${o.freight} · Tax ${o.tax}`,
    "Order total " + o.currency + " " + o.total,
    "Issued by " + o.reviewer + " on " + o.reviewed_at?.slice(0, 10),
  ].join("\r\n");
  const url = URL.createObjectURL(
    new Blob([text], { type: "text/plain;charset=utf-8" }),
  );
  const a = document.createElement("a");
  a.href = url;
  a.download = "PO-" + o.number + "-" + o.supplier_code + ".txt";
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
export default function PurchaseOrders({
  project,
  projectName,
  request,
}: {
  project: string;
  projectName: string;
  request: Request;
}) {
  const base = "/v1/projects/" + project + "/purchase-orders";
  const [data, setData] = useState<Register | null>(null),
    [error, setError] = useState(""),
    [notice, setNotice] = useState(""),
    [busy, setBusy] = useState(false),
    [offer, setOffer] = useState(""),
    [currency, setCurrency] = useState(""),
    [formKey, setFormKey] = useState(0);
  const pending = useRef<{ key: string; id: string } | null>(null);
  useEffect(() => {
    let alive = true;
    request<Register>(base)
      .then((d) => {
        if (alive) setData(d);
      })
      .catch((e) => {
        if (alive) setError(e.message);
      });
    return () => {
      alive = false;
    };
  }, [base, request]);
  async function act(work?: () => Promise<string>) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const msg = await work?.();
      setData(await request<Register>(base));
      setOffer("");
      setFormKey((k) => k + 1);
      pending.current = null;
      setNotice(msg ?? "Register refreshed.");
    } catch (e) {
      const status = (e as { status?: number }).status;
      if (status === 401 || status === 404) setData(null);
      if (status === 403) {
        try {
          setData(await request<Register>(base));
        } catch {
          setData(null);
        }
      }
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  function operation(path: string, payload: unknown) {
    const key = JSON.stringify([path, payload]);
    if (pending.current?.key !== key)
      pending.current = { key, id: crypto.randomUUID() };
    return pending.current.id;
  }
  const selected = data?.offers.find((o) => o.offer === offer);
  const current = data?.limits.find((l) => l.currency === currency);
  function saveLimit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const body = {
      currency,
      expectedRevision: current?.revision ?? 0,
      ceiling: fields.get("ceiling"),
      reason: fields.get("reason"),
    };
    void act(async () => {
      await request(base + "/limits", {
        ...body,
        operation: operation("limit", body),
      });
      return "Purchasing limit saved.";
    });
  }
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const body = {
      offer,
      deliveryOn: fields.get("delivery"),
      destination: fields.get("destination"),
      basis: fields.get("basis"),
    };
    void act(async () => {
      const r = await request<{ number: number }>(base, {
        ...body,
        operation: operation("draft", body),
      });
      return "Submitted PO-" + r.number + " for review.";
    });
  }
  function review(event: FormEvent<HTMLFormElement>, id: string) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    void act(async () => {
      await request(base + "/" + id + "/review", {
        decision: fields.get("decision"),
        reason: fields.get("reason"),
      });
      return "Purchase decision recorded.";
    });
  }
  return (
    <section className="panel boq">
      <h2>Purchase order register</h2>
      <button disabled={busy} onClick={() => void act()}>
        Refresh purchase orders
      </button>
      {error && <p role="alert">{error}</p>}
      {notice && <p role="status">{notice}</p>}
      {!data && !error && <p role="status">Loading purchase orders…</p>}
      {data && (
        <>
          <h3>Issued commitments</h3>
          {data.commitments.length ? (
            data.commitments.map((c) => (
              <p key={c.currency}>
                {c.currency} {c.amount} committed
              </p>
            ))
          ) : (
            <p>No issued purchase commitments.</p>
          )}
          <details>
            <summary>Purchasing authority</summary>
            <p>
              A different project manager can issue an order within the company
              owner's per-order limit for its currency. A zero limit suspends
              issue.
            </p>
            {data.owner && (
              <form key={"limit" + formKey} onSubmit={saveLimit}>
                <label>
                  Approval currency
                  <select
                    aria-label="Approval currency"
                    value={currency}
                    required
                    onChange={(e) => setCurrency(e.target.value)}
                  >
                    <option value="" disabled>
                      Select currency
                    </option>
                    {["AED", "EUR", "GBP", "INR", "USD"].map((c) => (
                      <option key={c}>{c}</option>
                    ))}
                  </select>
                </label>
                <label>
                  Per-order approval ceiling
                  <input
                    key={currency}
                    name="ceiling"
                    inputMode="decimal"
                    required
                    defaultValue={current?.ceiling}
                  />
                </label>
                <label>
                  Authority change reason
                  <input name="reason" maxLength={1500} required />
                </label>
                <button disabled={busy}>Save purchasing limit</button>
              </form>
            )}
            {data.limits.map((l) => (
              <p key={l.currency + l.revision}>
                {l.currency} {l.ceiling} · Revision {l.revision} · {l.author} ·{" "}
                {l.reason}
              </p>
            ))}
          </details>
          {data.offers.length ? (
            <form key={"draft" + formKey} onSubmit={submit}>
              <h3>Draft purchase order</h3>
              <label>
                Supplier offer
                <select
                  aria-label="Supplier offer"
                  required
                  value={offer}
                  onChange={(e) => setOffer(e.target.value)}
                >
                  <option value="" disabled>
                    Select offer
                  </option>
                  {data.offers.map((o) => (
                    <option key={o.offer} value={o.offer}>
                      {o.supplier_code} · {o.reference} · Rev {o.revision} ·{" "}
                      {o.currency} {o.total}
                    </option>
                  ))}
                </select>
              </label>
              {selected && (
                <>
                  <p>
                    RFQ-{selected.rfq_number} · MR-{selected.demand_number} ·{" "}
                    {selected.package}
                  </p>
                  {lines(selected.lines, selected.currency)}
                  <p>
                    {selected.terms} · Offer valid until {selected.valid_until}
                  </p>
                  <a
                    href={
                      "/v1/projects/" +
                      project +
                      "/documents/" +
                      selected.document_id +
                      "/" +
                      selected.document_revision
                    }
                    target="_blank"
                    rel="noreferrer"
                  >
                    View quoted evidence
                  </a>
                  <label>
                    Delivery date
                    <input
                      key={offer}
                      type="date"
                      name="delivery"
                      defaultValue={selected.required_by}
                      required
                    />
                  </label>
                  <label>
                    Delivery destination
                    <input name="destination" maxLength={1000} required />
                  </label>
                  <label>
                    Purchase basis
                    <textarea name="basis" maxLength={1500} required />
                  </label>
                  <button disabled={busy}>Submit purchase order</button>
                </>
              )}
            </form>
          ) : (
            <p>
              No current offers with remaining approved demand are available.
            </p>
          )}
          <h3>Order history</h3>
          {!data.orders.length && <p>No purchase orders recorded.</p>}
          {data.orders.map((o) => (
            <article key={o.id}>
              <h4>
                PO-{o.number} · {o.status}
              </h4>
              <p>
                {o.supplier} · {o.reference} revision {o.revision} · RFQ-
                {o.rfq_number}
              </p>
              <p>
                {o.destination} · Delivery {o.delivery_on}
              </p>
              <p>{o.basis}</p>
              {lines(o.lines, o.currency)}
              <p>
                Goods {o.currency} {o.goods} · Freight {o.freight} · Tax {o.tax}{" "}
                · Total {o.currency} {o.total}
              </p>
              <p>{o.terms}</p>
              <a
                href={
                  "/v1/projects/" +
                  project +
                  "/documents/" +
                  o.document_id +
                  "/" +
                  o.document_revision
                }
                target="_blank"
                rel="noreferrer"
              >
                PO-{o.number} quotation evidence · revision{" "}
                {o.document_revision}
              </a>
              {o.status === "submitted" ? (
                o.own ? (
                  <p>Awaiting a different project manager.</p>
                ) : (
                  <form onSubmit={(e) => review(e, o.id)}>
                    <label>
                      Purchase decision
                      <select
                        aria-label={"Purchase decision for PO-" + o.number}
                        name="decision"
                        defaultValue=""
                        required
                      >
                        <option value="" disabled>
                          Select decision
                        </option>
                        <option value="issued">Issue order</option>
                        <option value="returned">Return draft</option>
                      </select>
                    </label>
                    <label>
                      Review reason for PO-{o.number}
                      <textarea name="reason" required maxLength={1500} />
                    </label>
                    <button disabled={busy}>
                      Record decision for PO-{o.number}
                    </button>
                  </form>
                )
              ) : (
                <p>
                  {o.reviewer} · {o.reason}
                  {o.limit_revision &&
                    " · Authority revision " +
                      o.limit_revision +
                      " · " +
                      o.currency +
                      " " +
                      o.approval_ceiling}
                </p>
              )}
              {o.status === "issued" && (
                <button onClick={() => download(o, projectName)}>
                  Download PO-{o.number}
                </button>
              )}
            </article>
          ))}
        </>
      )}
    </section>
  );
}
