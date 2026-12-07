"use client";
import { useEffect, useRef, useState, type FormEvent } from "react";
import type { Request } from "./rfqs";

type Terms = { quantity: string; rate: string; amount: string };
type Order = {
  id: string;
  reference: string;
  version: number;
  currency: string;
  contractor: string;
  originalAmount: string;
  amount: string;
  lines: (Terms & {
    code: string;
    description: string;
    unit: string;
    originalQuantity: string;
    originalRate: string;
    originalAmount: string;
  })[];
};
type Variation = {
  id: string;
  reference: string;
  order: string;
  orderReference: string;
  currency: string;
  scope: string;
  actor: string;
  preparer: string;
  document: string;
  documentRevision: number;
  documentName: string;
  submittedAt: string;
  status: "submitted" | "approved" | "returned";
  reviewer: string | null;
  reason: string | null;
  reviewedAt: string | null;
  approvedCeiling: string | null;
  limitRevision: number | null;
  amountDelta: string;
  lines: {
    code: string;
    oldQuantity: string;
    oldRate: string;
    oldAmount: string;
    newQuantity: string;
    newRate: string;
    newAmount: string;
    amountDelta: string;
  }[];
};
type Quote = {
  quoteToken: string;
  amountDelta: string;
  lines: (Variation["lines"][number] & {
    billedQuantity: string;
    billedAmount: string;
  })[];
};
type Register = {
  viewer: string;
  owner: boolean;
  managers: { id: string; name: string }[];
  documents: { id: string; revision: number; name: string }[];
  orders: Order[];
  variations: Variation[];
  limits: {
    reviewer: string;
    reviewerName: string;
    currency: string;
    revision: number;
    ceiling: string;
    reason: string;
  }[];
};
const statuses = {
  submitted: "Submitted",
  approved: "Approved",
  returned: "Returned",
};
const currencies = ["INR", "USD", "EUR", "GBP", "AED"];
type Mutation = (
  path: string,
  body: Record<string, unknown>,
  message: string,
) => Promise<boolean>;

export default function Variations({
  project,
  request,
}: {
  project: string;
  request: Request;
}) {
  const base = "/v1/projects/" + project;
  const url = base + "/variations";
  const [register, setRegister] = useState<Register | null>(null);
  const [orderId, setOrderId] = useState("");
  const [draft, setDraft] = useState<Order | null>(null);
  const [quote, setQuote] = useState<Quote | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const lock = useRef(false);
  const requestNumber = useRef(0);
  const retry = useRef<{ signature: string; operation: string } | null>(null);
  useEffect(() => {
    const number = ++requestNumber.current;
    request<Register>(url)
      .then((result) => {
        if (requestNumber.current === number) setRegister(result);
      })
      .catch((err) => {
        if (requestNumber.current === number) setError(err.message);
      });
    return () => {
      ++requestNumber.current;
    };
  }, [url, request]);

  async function run(
    path?: string,
    body?: Record<string, unknown>,
    success = "",
  ) {
    if (lock.current) return false;
    lock.current = true;
    const number = ++requestNumber.current;
    setBusy(true);
    setMessage("");
    setError("");
    try {
      if (path === url + "/preview") {
        const result = await request<Quote>(path, body);
        if (number !== requestNumber.current) return false;
        setQuote(result);
        return true;
      }
      if (body && path) {
        const signature = JSON.stringify([path, body]);
        if (retry.current?.signature !== signature)
          retry.current = { signature, operation: crypto.randomUUID() };
        await request(path, { ...body, operation: retry.current.operation });
        if (number !== requestNumber.current) return false;
        setMessage(success);
        if (path === url) {
          setDraft(null);
          setQuote(null);
        }
      }
      const latest = await request<Register>(url);
      if (number !== requestNumber.current) return false;
      setRegister(latest);
      retry.current = null;
      return true;
    } catch (err) {
      if (number === requestNumber.current) {
        if (
          [401, 403, 404].includes((err as { status?: number }).status ?? 0)
        ) {
          setRegister(null);
          setDraft(null);
        }
        if ((err as { status?: number }).status === 409) setQuote(null);
        setError((err as Error).message);
      }
      return false;
    } finally {
      lock.current = false;
      if (number === requestNumber.current) setBusy(false);
    }
  }
  const selected =
    register?.orders.find((o) => o.id === orderId) ?? register?.orders[0];
  const history =
    register?.variations.filter((v) => v.order === selected?.id) ?? [];
  const viewerLimit = register?.limits.find(
    (l) => l.reviewer === register.viewer && l.currency === selected?.currency,
  );
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!draft || !register) return;
    const data = new FormData(event.currentTarget);
    const document = register.documents.find(
      (d) => d.id === data.get("document"),
    );
    if (!document) return;
    const lines = draft.lines
      .map((l) => ({
        code: l.code,
        quantityDelta: String(data.get("quantity." + l.code) || "0"),
        rateDelta: String(data.get("rate." + l.code) || "0"),
      }))
      .filter((l) => /[1-9]/.test(l.quantityDelta + l.rateDelta));
    if (!lines.length) {
      setError("Enter a quantity or rate change for at least one item.");
      return;
    }
    if (!quote) {
      void run(url + "/preview", {
        order: draft.id,
        expectedVersion: draft.version,
        lines,
      });
      return;
    }
    void run(
      url,
      {
        order: draft.id,
        expectedVersion: draft.version,
        quoteToken: quote.quoteToken,
        reference: data.get("reference"),
        scope: data.get("scope"),
        document: document.id,
        documentRevision: document.revision,
        lines,
      },
      "Variation submitted for independent review.",
    );
  }
  return (
    <section className="panel boq" aria-label="Variation orders">
      <h2>Variation orders</h2>
      <button disabled={busy || !!draft} onClick={() => void run()}>
        Refresh variations
      </button>
      {error && <p role="alert">{error}</p>}
      {message && <p role="status">{message}</p>}
      {!register && !error && <p role="status">Loading variation orders…</p>}
      {register && (
        <>
          {register.owner && (
            <Limits
              register={register}
              url={url}
              run={run}
              busy={busy || !!draft}
            />
          )}
          {!selected && (
            <p>Issue a contractor work order to propose a variation.</p>
          )}
          {selected && (
            <>
              <label>
                Issued work order
                <select
                  aria-label="Issued work order"
                  value={selected.id}
                  disabled={busy || !!draft}
                  onChange={(e) => {
                    setOrderId(e.target.value);
                    setMessage("");
                    setError("");
                  }}
                >
                  {register.orders.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.reference} · {o.contractor}
                    </option>
                  ))}
                </select>
              </label>
              <h3>
                {selected.reference} · {selected.contractor}
              </h3>
              <p>
                Issued commitment · {selected.currency}{" "}
                {selected.originalAmount}
              </p>
              <p>
                Current commitment · {selected.currency} {selected.amount}
              </p>
              <details>
                <summary>Issued and current terms</summary>
                <div className="boq-ledger">
                  <table aria-label="Issued and current terms">
                    <thead>
                      <tr>
                        {[
                          "Item",
                          "Unit",
                          "Issued quantity",
                          "Current quantity",
                          "Issued rate",
                          "Current rate",
                          "Issued amount",
                          "Current amount",
                        ].map((h) => (
                          <th scope="col" key={h}>
                            {h}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {selected.lines.map((l) => (
                        <tr key={l.code}>
                          <th scope="row">
                            {l.code} · {l.description}
                          </th>
                          <td>{l.unit}</td>
                          <td>{l.originalQuantity}</td>
                          <td>{l.quantity}</td>
                          <td>{l.originalRate}</td>
                          <td>{l.rate}</td>
                          <td>{l.originalAmount}</td>
                          <td>{l.amount}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </details>
              {!register.documents.length && (
                <p>
                  Issue a supporting project document before proposing a
                  variation.
                </p>
              )}
              {!!register.documents.length && !draft && (
                <button
                  disabled={busy}
                  onClick={() => {
                    setDraft(selected);
                    setQuote(null);
                    setError("");
                    setMessage("");
                  }}
                >
                  Prepare variation
                </button>
              )}
              {draft && (
                <form
                  onSubmit={submit}
                  onChange={() => {
                    setQuote(null);
                    setError("");
                  }}
                >
                  <fieldset disabled={busy}>
                    <legend>Variation for {draft.reference}</legend>
                    <label>
                      Variation reference
                      <input name="reference" required maxLength={64} />
                    </label>
                    <label>
                      Scope change
                      <textarea name="scope" required maxLength={2000} />
                    </label>
                    <label>
                      Supporting variation document
                      <select
                        aria-label="Supporting variation document"
                        name="document"
                        required
                        defaultValue=""
                      >
                        <option value="" disabled>
                          Select an issued revision
                        </option>
                        {register.documents.map((d) => (
                          <option key={d.id} value={d.id}>
                            {d.name} · R{d.revision}
                          </option>
                        ))}
                      </select>
                    </label>
                    <p>
                      Enter increases or decreases for the affected items. Leave
                      other items blank.
                    </p>
                    {draft.lines.map((l) => (
                      <fieldset key={l.code}>
                        <legend>
                          {l.code} · {l.description}
                        </legend>
                        <p>
                          Current terms · {l.quantity} {l.unit} at{" "}
                          {draft.currency} {l.rate}
                        </p>
                        <label>
                          Quantity change for {l.code}
                          <input
                            name={"quantity." + l.code}
                            type="text"
                            pattern="(\+|-)?[0-9]{1,12}([.][0-9]{1,3})?"
                            placeholder="0.000"
                          />
                        </label>
                        <label>
                          Rate change for {l.code}
                          <input
                            name={"rate." + l.code}
                            type="text"
                            pattern="(\+|-)?[0-9]{1,12}([.][0-9]{1,4})?"
                            placeholder="0.0000"
                          />
                        </label>
                      </fieldset>
                    ))}
                    {quote && (
                      <section aria-label="Variation preview">
                        <h3>Variation preview</h3>
                        <p>
                          Proposed commitment change · {draft.currency}{" "}
                          {quote.amountDelta}
                        </p>
                        {quote.lines.map((line) => (
                          <p key={line.code}>
                            <strong>{line.code}</strong> · Proposed quantity{" "}
                            {line.newQuantity} at {draft.currency}{" "}
                            {line.newRate}
                            <br />
                            Previously valued · {line.billedQuantity}{" "}
                            {
                              draft.lines.find((l) => l.code === line.code)
                                ?.unit
                            }{" "}
                            · {draft.currency} {line.billedAmount}
                          </p>
                        ))}
                      </section>
                    )}
                    <button>
                      {quote ? "Submit variation" : "Preview variation"}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setDraft(null);
                        setError("");
                      }}
                    >
                      Cancel variation
                    </button>
                  </fieldset>
                </form>
              )}
              <h3>Variation history</h3>
              {!history.length && <p>No variations recorded for this order.</p>}
              {history.map((v) => (
                <article key={v.id}>
                  <h3>
                    {v.reference} · {statuses[v.status]}
                  </h3>
                  <p>{v.scope}</p>
                  <p>
                    Commitment change · {v.currency} {v.amountDelta}
                  </p>
                  <p>
                    Submitted by {v.preparer} ·{" "}
                    {new Date(v.submittedAt).toLocaleString()}
                  </p>
                  <a
                    href={
                      base +
                      "/documents/" +
                      v.document +
                      "/" +
                      v.documentRevision
                    }
                    target="_blank"
                    rel="noreferrer"
                    aria-label={v.reference + " supporting document"}
                  >
                    {v.documentName} · R{v.documentRevision}
                  </a>
                  <div className="boq-ledger">
                    <table aria-label={v.reference + " changed terms"}>
                      <thead>
                        <tr>
                          {[
                            "Item",
                            "Prior quantity",
                            "Proposed quantity",
                            "Prior rate",
                            "Proposed rate",
                            "Prior amount",
                            "Proposed amount",
                            "Change",
                          ].map((h) => (
                            <th key={h} scope="col">
                              {h}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {v.lines.map((l) => (
                          <tr key={l.code}>
                            <th scope="row">{l.code}</th>
                            <td>{l.oldQuantity}</td>
                            <td>{l.newQuantity}</td>
                            <td>{l.oldRate}</td>
                            <td>{l.newRate}</td>
                            <td>{l.oldAmount}</td>
                            <td>{l.newAmount}</td>
                            <td>{l.amountDelta}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  {v.reviewer && (
                    <p>
                      {statuses[v.status]} by {v.reviewer}
                      {v.reviewedAt &&
                        " · " + new Date(v.reviewedAt).toLocaleString()}
                      <br />
                      {v.reason}
                    </p>
                  )}
                  {v.approvedCeiling != null && (
                    <p>
                      Approval ceiling · {v.currency} {v.approvedCeiling} · R
                      {v.limitRevision}
                    </p>
                  )}
                  {v.status === "submitted" &&
                    (v.actor === register.viewer ? (
                      <p>Awaiting independent review.</p>
                    ) : (
                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          const data = new FormData(e.currentTarget);
                          void run(
                            url + "/" + v.id + "/review",
                            {
                              decision: data.get("decision"),
                              reason: data.get("reason"),
                            },
                            "Variation decision recorded.",
                          );
                        }}
                      >
                        <fieldset disabled={busy || !!draft}>
                          <legend>Review {v.reference}</legend>
                          <p>
                            {viewerLimit
                              ? "Your increase approval ceiling · " +
                                v.currency +
                                " " +
                                viewerLimit.ceiling
                              : "Approval of a cost increase requires a delegated " +
                                v.currency +
                                " ceiling."}
                          </p>
                          <label>
                            Variation decision
                            <select
                              aria-label="Variation decision"
                              name="decision"
                              required
                              defaultValue=""
                            >
                              <option value="" disabled>
                                Choose a decision
                              </option>
                              <option value="approved">Approve</option>
                              <option value="returned">Return</option>
                            </select>
                          </label>
                          <label>
                            Review reason
                            <textarea name="reason" required maxLength={800} />
                          </label>
                          <button>Record variation decision</button>
                        </fieldset>
                      </form>
                    ))}
                </article>
              ))}
            </>
          )}
        </>
      )}
    </section>
  );
}

function Limits({
  register,
  url,
  run,
  busy,
}: {
  register: Register;
  url: string;
  run: Mutation;
  busy: boolean;
}) {
  const [reviewer, setReviewer] = useState("");
  const [currency, setCurrency] = useState("INR");
  const latest = register.limits.find(
    (l) => l.reviewer === reviewer && l.currency === currency,
  );
  return (
    <details>
      <summary>Variation approval limits</summary>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const form = e.currentTarget;
          const data = new FormData(form);
          void run(
            url + "/limits",
            {
              reviewer,
              currency,
              expectedRevision: latest?.revision ?? 0,
              ceiling: data.get("ceiling"),
              reason: data.get("reason"),
            },
            "Variation approval limit saved.",
          ).then((saved) => {
            if (saved) {
              form.reset();
              setReviewer("");
              setCurrency("INR");
            }
          });
        }}
      >
        <fieldset disabled={busy}>
          <legend>Delegate variation approval</legend>
          <label>
            Variation reviewer
            <select
              aria-label="Variation reviewer"
              required
              value={reviewer}
              onChange={(e) => setReviewer(e.target.value)}
            >
              <option value="" disabled>
                Select a project manager
              </option>
              {register.managers.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            Authority currency
            <select
              aria-label="Authority currency"
              value={currency}
              onChange={(e) => setCurrency(e.target.value)}
            >
              {currencies.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </label>
          {reviewer && (
            <p>
              {latest
                ? "Current ceiling · " +
                  currency +
                  " " +
                  latest.ceiling +
                  " · R" +
                  latest.revision
                : "No approval ceiling assigned in " + currency + "."}
            </p>
          )}
          <label>
            Variation approval ceiling
            <input
              name="ceiling"
              required
              inputMode="decimal"
              pattern="[0-9]{1,30}([.][0-9]{1,2})?"
            />
          </label>
          <label>
            Authority reason
            <textarea name="reason" required maxLength={800} />
          </label>
          <button>Save variation limit</button>
        </fieldset>
      </form>
    </details>
  );
}
