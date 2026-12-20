"use client";
import { useTaskChoice, useReviewTarget } from "./components/task-choice";
import { useEffect, useState, useRef, type FormEvent } from "react";
import MetricStrip from "./components/metric-strip";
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
type Policy = {
  id: string;
  currency: string;
  revision: number;
  single_step_ceiling: string;
  escalated_ceiling: string;
  require_two_step_always: boolean;
  step2_owner_only: boolean;
  reason: string;
  author: string;
  recorded_at: string;
};
type Order = Offer & {
  id: string;
  number: number;
  revision: number;
  replaces: string | null;
  replaced: boolean;
  offer_revision: number;
  status: "issued" | "submitted" | "step1_approved" | "returned";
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
  step1_done?: boolean;
  step1_own?: boolean;
  step1_reviewer?: string | null;
  step1_reason?: string | null;
  step1_at?: string | null;
  requires_two_step?: boolean;
  policy_revision?: number | null;
  single_step_ceiling?: string | null;
  escalated_ceiling?: string | null;
  step2_owner_only?: boolean | null;
  award_basis?: string | null;
  award_by?: string | null;
  goods: string;
  freight: string;
  tax: string;
};
type Register = {
  owner: boolean;
  offers: (Offer & {
    award_basis?: string | null;
    award_by?: string | null;
  })[];
  orders: Order[];
  limits: Limit[];
  policies?: Policy[];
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
    `Quotation: ${o.reference} rev ${o.offer_revision ?? o.revision} · RFQ-${o.rfq_number}`,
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
    [revising, setRevising] = useState<string | null>(null),
    [currency, setCurrency] = useState(""),
    [policyCurrency, setPolicyCurrency] = useState(""),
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
      setRevising(null);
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
  const currentPolicy = data?.policies?.find(
    (p) => p.currency === policyCurrency,
  );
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
  function savePolicy(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const body = {
      currency: policyCurrency,
      expectedRevision: currentPolicy?.revision ?? 0,
      singleStepCeiling: String(fields.get("singleStepCeiling") ?? ""),
      escalatedCeiling: String(fields.get("escalatedCeiling") ?? ""),
      requireTwoStepAlways: fields.get("requireTwoStepAlways") === "on",
      step2OwnerOnly: fields.get("step2OwnerOnly") === "on",
      reason: String(fields.get("reason") ?? ""),
    };
    void act(async () => {
      const r = await request<{ revision: number }>(base + "/policies", {
        ...body,
        operation: operation("policy", body),
      });
      return "Approval policy revision " + r.revision + " saved.";
    });
  }
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const body = {
      offer,
      ...(revising ? { replaces: revising } : {}),
      deliveryOn: fields.get("delivery"),
      destination: fields.get("destination"),
      basis: fields.get("basis"),
    };
    void act(async () => {
      const r = await request<{ number: number; revision?: number }>(base, {
        ...body,
        operation: operation("draft", body),
      });
      mode.choose("history");
      return (
        "Submitted PO-" +
        r.number +
        ((r.revision ?? 1) > 1 ? " revision " + r.revision : "") +
        " for review."
      );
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
  useReviewTarget(!!data);
  const mode = useTaskChoice(
    data?.orders.some(
      (o) => !o.own && ["submitted", "step1_approved"].includes(o.status),
    )
      ? "history"
      : "new",
  );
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
          <details
            className="task-totals"
            open={(mode.show("history") && mode.show("new")) || undefined}
          >
            <summary>View purchase totals</summary>
            <MetricStrip
              label="Purchase order activity"
              items={[
                {
                  label: "Purchase orders",
                  value: data.orders.filter((o) => !o.replaced).length,
                  detail: "Current revisions",
                },
                {
                  label: "Awaiting decision",
                  value: data.orders.filter(
                    (o) =>
                      !o.replaced &&
                      ["submitted", "step1_approved"].includes(o.status),
                  ).length,
                },
                {
                  label: "Issued orders",
                  value: data.orders.filter(
                    (o) => !o.replaced && o.status === "issued",
                  ).length,
                },
                { label: "Available offers", value: data.offers.length },
              ]}
            />
          </details>
          {mode.picker({
            new: [
              "Place an order",
              "Start from a supplier offer. Check the delivery address, quantities and due date before sending for review.",
            ],
            history: [
              "Order history",
              "Check outstanding decisions, revise a returned order or download an issued order.",
            ],
            limits: [
              "Approval limits",
              "Check who can issue an order and when a second person must review it.",
            ],
          })}
          <div hidden={!mode.show("history")}>
            {data.orders.length > 0 && (
              <div className="boq-ledger">
                <table aria-label="Purchase order ledger">
                  <thead>
                    <tr>
                      {["Order", "Supplier", "Delivery", "Value", "Status"].map(
                        (label) => (
                          <th key={label} scope="col">
                            {label}
                          </th>
                        ),
                      )}
                    </tr>
                  </thead>
                  <tbody>
                    {data.orders.map((o) => (
                      <tr key={o.id}>
                        <th scope="row">
                          <a href={"#purchase-" + o.id}>
                            PO-{o.number} · R{o.revision}
                          </a>
                        </th>
                        <td>{o.supplier}</td>
                        <td>{o.delivery_on}</td>
                        <td>
                          {o.currency} {o.total}
                        </td>
                        <td>
                          {o.replaced
                            ? "Superseded"
                            : o.status.replaceAll("_", " ")}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <h3>Issued commitments</h3>
          </div>
          {data.commitments.length ? (
            data.commitments.map((c) => (
              <p key={c.currency}>
                {c.currency} {c.amount} committed
              </p>
            ))
          ) : (
            <p>No issued purchase commitments.</p>
          )}
          <div hidden={!mode.show("limits")}>
            <details>
              <summary>Purchasing authority</summary>
              <p>
                A different project manager can issue an order within the
                company owner's per-order limit for its currency. A zero limit
                suspends issue.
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
                  {l.currency} {l.ceiling} · Revision {l.revision} · {l.author}{" "}
                  · {l.reason}
                </p>
              ))}
            </details>
            <details>
              <summary>Multi-step approval policy</summary>
              <p>
                Configure currency-specific Step 1 single-step ceilings and Step
                2 escalated ceilings. Orders above the single-step ceiling (or
                when two-step review is required) require Step 1 manager
                verification before an independent Step 2 approver issues the
                order.
              </p>
              {data.owner && (
                <form key={"policy" + formKey} onSubmit={savePolicy}>
                  <label>
                    Policy currency
                    <select
                      aria-label="Policy currency"
                      value={policyCurrency}
                      required
                      onChange={(e) => setPolicyCurrency(e.target.value)}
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
                    Single-step ceiling
                    <input
                      key={"s1-" + policyCurrency}
                      name="singleStepCeiling"
                      inputMode="decimal"
                      required
                      defaultValue={currentPolicy?.single_step_ceiling ?? "0"}
                    />
                  </label>
                  <label>
                    Escalated two-step ceiling
                    <input
                      key={"s2-" + policyCurrency}
                      name="escalatedCeiling"
                      inputMode="decimal"
                      required
                      defaultValue={currentPolicy?.escalated_ceiling}
                    />
                  </label>
                  <label>
                    <input
                      type="checkbox"
                      name="requireTwoStepAlways"
                      defaultChecked={
                        currentPolicy?.require_two_step_always ?? false
                      }
                    />{" "}
                    Require two-step approval for all orders
                  </label>
                  <label>
                    <input
                      type="checkbox"
                      name="step2OwnerOnly"
                      defaultChecked={currentPolicy?.step2_owner_only ?? false}
                    />{" "}
                    Require project owner for Step 2 issuance
                  </label>
                  <label>
                    Policy change reason
                    <input name="reason" maxLength={1500} required />
                  </label>
                  <button disabled={busy}>Save approval policy</button>
                </form>
              )}
              {(data.policies ?? []).map((p) => (
                <p key={p.id}>
                  {p.currency} · Single-step {p.single_step_ceiling} · Escalated{" "}
                  {p.escalated_ceiling}
                  {p.require_two_step_always ? " · Always 2-step" : ""}
                  {p.step2_owner_only ? " · Owner Step 2" : ""} · Revision{" "}
                  {p.revision} · {p.author} · {p.reason}
                </p>
              ))}
            </details>
          </div>
          <div hidden={!mode.show("new")}>
            {data.offers.length ? (
              <form key={"draft" + formKey} onSubmit={submit}>
                <h3>
                  {revising
                    ? "Revise returned purchase order"
                    : "Draft purchase order"}
                </h3>
                {revising && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => {
                      setRevising(null);
                      setOffer("");
                    }}
                  >
                    Cancel revision
                  </button>
                )}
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
                      {selected.terms} · Offer valid until{" "}
                      {selected.valid_until}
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
          </div>
          <div hidden={!mode.show("history")}>
            <h3>Order history</h3>
            {!data.orders.length && <p>No purchase orders recorded.</p>}
            {data.orders.map((o) => (
              <article key={o.id} id={"purchase-" + o.id}>
                <h4>
                  PO-{o.number}
                  {o.revision > 1 ? " rev " + o.revision : ""} · {o.status}
                </h4>
                <p>
                  {o.supplier} · {o.reference} revision{" "}
                  {o.offer_revision ?? o.revision} · RFQ-
                  {o.rfq_number}
                </p>
                {o.award_basis && (
                  <p>
                    Recommended for award by {o.award_by}: {o.award_basis}
                  </p>
                )}
                {o.step1_done && (
                  <p>
                    Step 1 verified by {o.step1_reviewer}: {o.step1_reason}
                  </p>
                )}
                <p>
                  {o.destination} · Delivery {o.delivery_on}
                </p>
                <p>{o.basis}</p>
                {lines(o.lines, o.currency)}
                <p>
                  Goods {o.currency} {o.goods} · Freight {o.freight} · Tax{" "}
                  {o.tax} · Total {o.currency} {o.total}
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
                {o.status === "submitted" || o.status === "step1_approved" ? (
                  o.own || (o.status === "step1_approved" && o.step1_own) ? (
                    <p>
                      {o.status === "step1_approved"
                        ? "Step 1 verified. Awaiting an independent Step 2 approver."
                        : "Awaiting a different project manager."}
                    </p>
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
                          {o.status === "submitted" && (
                            <option value="step1_approved">
                              Verify Step 1 (recommend)
                            </option>
                          )}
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
                {o.status === "returned" && o.own && !o.replaced && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => {
                      setRevising(o.id);
                      mode.choose("new");
                      setOffer(o.offer);
                    }}
                  >
                    Revise PO-{o.number}
                  </button>
                )}
                {o.status === "issued" && (
                  <button onClick={() => download(o, projectName)}>
                    Download PO-{o.number}
                  </button>
                )}
              </article>
            ))}
          </div>
        </>
      )}
    </section>
  );
}
