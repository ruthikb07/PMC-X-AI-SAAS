"use client";
import { useTaskChoice, useReviewTarget } from "./components/task-choice";
import { useEffect, useRef, useState, type FormEvent } from "react";
import MetricStrip from "./components/metric-strip";
type Request = <T>(url: string, body?: unknown) => Promise<T>;
type Source = {
  measurement: string;
  order_id: string;
  code: string;
  work_date: string;
  unit: string;
  task: string;
  particulars: string;
  rate: string;
  evidence_remaining: string;
  line_remaining: string;
  report_id: string;
};
type NetAmounts = {
  retained: string | null;
  deducted: string | null;
  net: string | null;
};
function BillWithholding({
  value,
  currency,
}: {
  value: NetAmounts;
  currency: string;
}) {
  if (value.net === null)
    return (
      <p>Gross valuation only. This order has no recorded withholding terms.</p>
    );
  return (
    <div>
      <p>
        Retention · {currency} {value.retained}
      </p>
      <p>
        Agreed deduction · {currency} {value.deducted}
      </p>
      <p>
        Net valuation · {currency} {value.net}
      </p>
    </div>
  );
}
type PricingLeg = { quantity: string; rate: string; amount: string };
function AppliedRates({
  code,
  unit,
  currency,
  legs,
}: {
  code: string;
  unit: string;
  currency: string;
  legs: PricingLeg[];
}) {
  return (
    <ul aria-label={"Applied rates for " + code}>
      {legs.map((leg, index) => (
        <li key={index}>
          {leg.quantity} {unit} at {leg.rate} · {currency} {leg.amount}
        </li>
      ))}
    </ul>
  );
}
type Bill = NetAmounts & {
  id: string;
  reference: string;
  order_id: string;
  allocation_note: string;
  own: boolean;
  status: string;
  preparer: string;
  reviewer: string | null;
  reason: string | null;
  previous_gross: string;
  current_gross: string;
  cumulative_gross: string;
  allocations: {
    measurement: string;
    report: string;
    code: string;
    quantity: string;
    unit: string;
    rate: string;
    amount: string;
    pricingLegs?: PricingLeg[];
    particulars: string;
    superseded: boolean;
  }[];
};
type Register = {
  balances: (NetAmounts & {
    order_id: string;
    gross: string;
    latest: string | null;
  })[];
  reversals: {
    id: string;
    bill_id: string;
    reason: string;
    requester: string;
    own: boolean;
    status: string;
    review_reason: string | null;
    reviewer: string | null;
    adjustment: string | null;
  }[];
  orders: {
    id: string;
    reference: string;
    contractor: string;
    currency: string;
    deduction_basis: string | null;
    retention_percent: string | null;
    retention_cap: string | null;
    deduction_percent: string | null;
  }[];
  evidence: Source[];
  bills: Bill[];
};
type Preview = NetAmounts & {
  allocations?: {
    measurement: string;
    code: string;
    pricingLegs: PricingLeg[];
  }[];
  previous: string;
  current: string;
  token: string;
};

export default function ContractorBills({
  project,
  valuationOrder = "",
  request,
}: {
  project: string;
  valuationOrder?: string;
  request: Request;
}) {
  const base = "/v1/projects/" + project,
    url = base + "/contractor-bills";
  const [data, setData] = useState<Register | null>(null),
    [error, setError] = useState(""),
    [notice, setNotice] = useState(""),
    [busy, setBusy] = useState(false);
  const [order, setOrder] = useState(""),
    [preview, setPreview] = useState<Preview | null>(null);
  const pending = useRef<{ signature: string; operation: string } | null>(null);
  const reversalKey = useRef<{ signature: string; operation: string } | null>(
    null,
  );
  useEffect(() => {
    let mounted = true;
    request<Register>(url)
      .then((v) => {
        if (mounted) setData(v);
      })
      .catch((e) => {
        if (mounted) setError(e.message);
      });
    return () => {
      mounted = false;
    };
  }, [url, request]);
  async function run(fn: () => Promise<void>) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await fn();
    } catch (e) {
      if ([401, 403, 404].includes((e as { status?: number }).status ?? 0)) {
        setData(null);
        setOrder("");
      }
      setPreview(null);
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function reload() {
    setData(await request<Register>(url));
    setOrder("");
    setPreview(null);
    pending.current = null;
  }
  const sources = data?.evidence.filter((e) => e.order_id === order) ?? [];
  const selected = data?.orders.find((o) => o.id === order);
  const bills =
    data?.bills.filter(
      (b) =>
        !valuationOrder ||
        (b.order_id === valuationOrder && b.status === "accepted"),
    ) ?? [];
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const allocations = sources
      .map((s) => ({
        measurement: s.measurement,
        quantity: String(fields.get(s.measurement) ?? "").trim(),
      }))
      .filter((a) => a.quantity);
    if (!allocations.length) {
      setError("Enter a quantity against at least one approved measurement.");
      return;
    }
    const terms = {
      order,
      reference: fields.get("reference"),
      note: fields.get("note"),
      allocations,
    };
    const signature = JSON.stringify(terms);
    if (pending.current?.signature !== signature)
      pending.current = { signature, operation: crypto.randomUUID() };
    const payload = { ...terms, operation: pending.current.operation };
    void run(async () => {
      if (!preview) {
        setPreview(await request<Preview>(url + "/preview", payload));
        return;
      }
      await request(url, { ...payload, preview: preview.token });
      await reload();
      setNotice("Bill submitted for independent review.");
    });
  }
  useReviewTarget(!!data);
  const mode = useTaskChoice(
    valuationOrder
      ? "history"
      : data?.bills.some((b) => !b.own && b.status === "submitted")
        ? "history"
        : "new",
  );
  return (
    <section className="panel boq">
      <h2>Running-account bills</h2>
      {error && <p role="alert">{error}</p>}
      {notice && <p role="status">{notice}</p>}
      <button disabled={busy} onClick={() => void run(reload)}>
        Refresh bills
      </button>
      {!data && !error && <p role="status">Loading contractor bills…</p>}
      {data && (
        <>
          {!valuationOrder && (
            <details
              className="task-totals"
              open={(mode.show("history") && mode.show("new")) || undefined}
            >
              <summary>View billing totals</summary>
              <MetricStrip
                label="Billing activity"
                items={[
                  { label: "Work orders", value: data.orders.length },
                  { label: "RA bills", value: data.bills.length },
                  {
                    label: "Submitted bills",
                    value: data.bills.filter((b) => b.status === "submitted")
                      .length,
                  },
                  { label: "Reversal requests", value: data.reversals.length },
                ]}
              />
            </details>
          )}
          {!valuationOrder &&
            mode.picker({
              new: [
                "Prepare a bill",
                "Select the work order, choose approved measurements and check the preview before submitting.",
              ],
              history: [
                "Bill history",
                "Check a bill, review another person’s submission or request a traceable reversal.",
              ],
            })}
          <div hidden={!mode.show("history")}>
            {bills.length > 0 && (
              <div className="boq-ledger">
                <table aria-label="RA bill ledger">
                  <thead>
                    <tr>
                      {[
                        "Bill",
                        "Contractor",
                        "Current gross",
                        "Retention",
                        "Net valuation",
                        "Recorded status",
                      ].map((label) => (
                        <th scope="col" key={label}>
                          {label}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {bills.map((b) => {
                      const order = data.orders.find(
                        (item) => item.id === b.order_id,
                      );
                      const amount = (value: string | null) =>
                        value === null
                          ? "—"
                          : [order?.currency, value].filter(Boolean).join(" ");
                      return (
                        <tr key={b.id}>
                          <th scope="row">
                            <a href={"#bill-" + b.id}>{b.reference}</a>
                          </th>
                          <td>{order?.contractor ?? "—"}</td>
                          <td>{amount(b.current_gross)}</td>
                          <td>{amount(b.retained)}</td>
                          <td>{amount(b.net)}</td>
                          <td>
                            {data.reversals.some(
                              (r) =>
                                r.bill_id === b.id && r.status === "reversed",
                            )
                              ? "Reversed"
                              : b.status}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
          <div hidden={!mode.show("new")}>
            {!valuationOrder &&
              (data.orders.length ? (
                <label>
                  Issued work order
                  <select
                    aria-label="Issued work order"
                    disabled={busy}
                    value={order}
                    onChange={(e) => {
                      setOrder(e.target.value);
                      setPreview(null);
                      setError("");
                      setNotice("");
                    }}
                  >
                    <option value="">Choose work order</option>
                    {data.orders.map((o) => (
                      <option key={o.id} value={o.id}>
                        {o.reference} · {o.contractor}
                      </option>
                    ))}
                  </select>
                </label>
              ) : (
                <p>Issue a contractor work order to prepare a bill.</p>
              ))}
            {selected &&
              (sources.length ? (
                <form
                  key={order}
                  onSubmit={submit}
                  onChange={() => setPreview(null)}
                >
                  <fieldset disabled={busy}>
                    <legend>Prepare bill for {selected.contractor}</legend>
                    <label>
                      Bill reference
                      <input required name="reference" maxLength={64} />
                    </label>
                    <label>
                      Allocation basis
                      <textarea required name="note" maxLength={2000} />
                    </label>
                    {sources.map((s) => (
                      <fieldset key={s.measurement}>
                        <legend>
                          {s.code} · {s.task} · {s.work_date}
                        </legend>
                        <p>{s.particulars}</p>
                        <p>
                          {s.evidence_remaining} {s.unit} available from the
                          measurement · {s.line_remaining} {s.unit} available on
                          the order
                        </p>
                        <a
                          href={base + "/reports/" + s.report_id + "/photo"}
                          target="_blank"
                          rel="noreferrer"
                        >
                          View site photograph
                        </a>
                        <label>
                          Quantity to bill
                          <input
                            name={s.measurement}
                            inputMode="decimal"
                            pattern="[0-9]{1,12}(\.[0-9]{1,3})?"
                          />
                        </label>
                      </fieldset>
                    ))}
                    {preview && (
                      <p role="status">
                        Previously accepted · {selected.currency}{" "}
                        {preview.previous}
                        <br />
                        Current gross · {selected.currency} {preview.current}
                      </p>
                    )}
                    {preview?.allocations
                      ?.filter((a) => a.pricingLegs.length > 1)
                      .map((a) => (
                        <section key={a.measurement}>
                          <h4>{a.code} applied rates</h4>
                          <AppliedRates
                            code={a.code}
                            unit={
                              sources.find(
                                (s) => s.measurement === a.measurement,
                              )?.unit ?? ""
                            }
                            currency={selected.currency}
                            legs={a.pricingLegs}
                          />
                        </section>
                      ))}
                    {preview && (
                      <BillWithholding
                        value={preview}
                        currency={selected.currency}
                      />
                    )}
                    <button>
                      {preview
                        ? "Submit bill for review"
                        : "Preview bill valuation"}
                    </button>
                  </fieldset>
                </form>
              ) : (
                <p>
                  No approved measurement quantities remain available for this
                  work order.
                </p>
              ))}
          </div>
          <div hidden={!mode.show("history")}>
            <h3>
              {valuationOrder ? "Reviewed valuation history" : "Bill register"}
            </h3>
            {!bills.length && (
              <p>
                {valuationOrder
                  ? "No accepted bills on this work order."
                  : "No bills submitted."}
              </p>
            )}
            {bills.map((b) => {
              const contract = data.orders.find((o) => o.id === b.order_id);
              const reversals = data.reversals.filter(
                (r) => r.bill_id === b.id,
              );
              const reversed = reversals.some((r) => r.status === "reversed");
              const balance = data.balances.find(
                (r) => r.order_id === b.order_id,
              );
              return (
                <article key={b.id} id={"bill-" + b.id}>
                  <h3>
                    {b.reference} · {reversed ? "reversed" : b.status}
                  </h3>
                  <p>
                    {contract?.reference} · {contract?.contractor}
                  </p>
                  <p>{b.allocation_note}</p>
                  <div className="boq-ledger">
                    <table aria-label={b.reference + " allocations"}>
                      <thead>
                        <tr>
                          {[
                            "Measurement",
                            "Quantity",
                            "Contract rate",
                            "Amount",
                          ].map((h) => (
                            <th key={h}>{h}</th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {b.allocations.map((a) => (
                          <tr key={a.measurement}>
                            <td>
                              {a.code} · {a.particulars}
                              <br />
                              <a
                                href={base + "/reports/" + a.report + "/photo"}
                                target="_blank"
                                rel="noreferrer"
                              >
                                Site photograph
                              </a>
                              {a.superseded && (
                                <strong> · Source superseded</strong>
                              )}
                            </td>
                            <td>
                              {a.quantity} {a.unit}
                            </td>
                            <td>
                              {a.pricingLegs && a.pricingLegs.length > 1 ? (
                                <AppliedRates
                                  code={a.code}
                                  unit={a.unit}
                                  currency={contract?.currency ?? ""}
                                  legs={a.pricingLegs}
                                />
                              ) : (
                                (a.pricingLegs?.[0]?.rate ?? a.rate)
                              )}
                            </td>
                            <td>{a.amount}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <p>
                    Previously accepted · {contract?.currency}{" "}
                    {b.previous_gross}
                    <br />
                    Current gross · {contract?.currency} {b.current_gross}
                    <br />
                    Cumulative gross at submission · {contract?.currency}{" "}
                    {b.cumulative_gross}
                  </p>
                  <p>
                    {contract?.deduction_basis && (
                      <>
                        Contract terms · {contract.deduction_basis}. Retention{" "}
                        {contract.retention_percent}% of gross
                        {contract.retention_cap !== null &&
                          " capped at " +
                            contract.currency +
                            " " +
                            contract.retention_cap}
                        . Agreed deduction {contract.deduction_percent}% after
                        retention.
                      </>
                    )}
                  </p>
                  <BillWithholding
                    value={b}
                    currency={contract?.currency ?? ""}
                  />
                  {reversed && b.net !== null && (
                    <p>
                      Net reversal · {contract?.currency}{" "}
                      {b.net === "0.00" ? b.net : "-" + b.net}
                    </p>
                  )}
                  <p>
                    Prepared by {b.preparer}
                    {b.reviewer && " · Reviewed by " + b.reviewer}
                    {b.reason && " · " + b.reason}
                  </p>
                  {b.status === "submitted" &&
                    (b.own ? (
                      <p>Awaiting a different project manager.</p>
                    ) : (
                      <details>
                        <summary>Review {b.reference}</summary>
                        <form
                          onSubmit={(e) => {
                            e.preventDefault();
                            const body = Object.fromEntries(
                              new FormData(e.currentTarget),
                            );
                            void run(async () => {
                              await request(url + "/" + b.id + "/review", body);
                              await reload();
                              setNotice("Bill decision recorded.");
                            });
                          }}
                        >
                          <label>
                            Bill decision
                            <select
                              aria-label="Bill decision"
                              name="decision"
                              required
                              defaultValue=""
                            >
                              <option disabled value="">
                                Choose decision
                              </option>
                              <option
                                value="accepted"
                                disabled={b.allocations.some(
                                  (a) => a.superseded,
                                )}
                              >
                                {b.net === null
                                  ? "Accept gross valuation"
                                  : "Accept gross and net valuation"}
                              </option>
                              <option value="returned">Return bill</option>
                            </select>
                          </label>
                          <label>
                            Review reason (required for return)
                            <input name="reason" maxLength={1000} />
                          </label>
                          <button disabled={busy}>Record bill decision</button>
                        </form>
                      </details>
                    ))}
                  {b.status === "accepted" && (
                    <>
                      <p>
                        Effective billed gross on {contract?.reference} ·{" "}
                        {contract?.currency} {balance?.gross}
                      </p>
                      {balance && balance.net !== null && (
                        <p>
                          Effective net valuation on {contract?.reference} ·{" "}
                          {contract?.currency} {balance.net}
                        </p>
                      )}
                      {reversals.map((r) => (
                        <section key={r.id}>
                          <h4>Reversal · {r.status}</h4>
                          <p>
                            {r.requester} · {r.reason}
                          </p>
                          {r.reviewer && (
                            <p>
                              {r.reviewer} · {r.review_reason}
                            </p>
                          )}
                          {r.adjustment !== null && (
                            <p>
                              Gross adjustment · {contract?.currency}{" "}
                              {r.adjustment}
                            </p>
                          )}
                          {r.status === "pending" &&
                            (r.own ? (
                              <p>
                                Another project manager must review this
                                reversal.
                              </p>
                            ) : (
                              <details>
                                <summary>
                                  Review reversal of {b.reference}
                                </summary>
                                <form
                                  onSubmit={(e) => {
                                    e.preventDefault();
                                    const body = Object.fromEntries(
                                      new FormData(e.currentTarget),
                                    );
                                    void run(async () => {
                                      await request(
                                        url +
                                          "/" +
                                          b.id +
                                          "/reversals/" +
                                          r.id +
                                          "/review",
                                        body,
                                      );
                                      await reload();
                                      setNotice("Reversal decision recorded.");
                                    });
                                  }}
                                >
                                  <label>
                                    Reversal decision
                                    <select
                                      name="decision"
                                      aria-label="Reversal decision"
                                      required
                                      defaultValue=""
                                    >
                                      <option disabled value="">
                                        Choose decision
                                      </option>
                                      <option value="reversed">
                                        Reverse gross valuation
                                      </option>
                                      <option value="declined">
                                        Decline request
                                      </option>
                                    </select>
                                  </label>
                                  <label>
                                    Decision reason
                                    <input
                                      required
                                      maxLength={1000}
                                      name="reason"
                                    />
                                  </label>
                                  <button disabled={busy}>
                                    Record reversal decision
                                  </button>
                                </form>
                              </details>
                            ))}
                        </section>
                      ))}
                      {!reversed && balance?.latest !== b.id && (
                        <p>
                          Reverse later accepted bills on this order before
                          reversing this valuation.
                        </p>
                      )}
                      {balance?.latest === b.id &&
                        !reversals.some((r) => r.status === "pending") && (
                          <details>
                            <summary>Request reversal of {b.reference}</summary>
                            <form
                              onSubmit={(e) => {
                                e.preventDefault();
                                const reason = String(
                                    new FormData(e.currentTarget).get(
                                      "reason",
                                    ) ?? "",
                                  ).trim(),
                                  signature = JSON.stringify([b.id, reason]);
                                if (
                                  reversalKey.current?.signature !== signature
                                )
                                  reversalKey.current = {
                                    signature,
                                    operation: crypto.randomUUID(),
                                  };
                                const operation = reversalKey.current.operation;
                                void run(async () => {
                                  await request(
                                    url + "/" + b.id + "/reversals",
                                    {
                                      reason,
                                      operation,
                                    },
                                  );
                                  await reload();
                                  reversalKey.current = null;
                                  setNotice("Reversal requested.");
                                });
                              }}
                            >
                              <label>
                                Reversal reason
                                <input
                                  name="reason"
                                  required
                                  maxLength={1000}
                                />
                              </label>
                              <button disabled={busy}>
                                Submit reversal request
                              </button>
                            </form>
                          </details>
                        )}
                    </>
                  )}
                </article>
              );
            })}
          </div>
        </>
      )}
    </section>
  );
}
