"use client";
import { NextStep } from "./components/next-step";
import { useEffect, useRef, useState, type FormEvent } from "react";
import type { Request } from "./rfqs";

const actions = {
  post: "Post invoice",
  return: "Return for correction",
  request_reversal: "Request reversal",
  reverse: "Approve reversal",
  decline_reversal: "Decline reversal",
};
const statuses = {
  submitted: "Submitted",
  posted: "Posted",
  returned: "Returned",
  reversal_requested: "Reversal requested",
  reversed: "Reversed",
};
type Action = keyof typeof actions;
type Entry = {
  id: string;
  reference: string;
  customer: string;
  customerName: string;
  issuedOn: string;
  dueOn: string;
  currency: string;
  net: string;
  tax: string;
  gross: string;
  basis: string;
  document: string;
  documentRevision: number;
  documentName: string;
  revision: number;
  replaces: string | null;
  preparer: string;
  actor: string;
  status: keyof typeof statuses;
  version: number;
  lastActor: string | null;
  latest: boolean;
  events: { action: Action; reason: string; author: string; at: string }[];
};
type Register = {
  viewer: string;
  customers: { id: string; name: string; code: string }[];
  documents: { id: string; name: string; revision: number }[];
  entries: Entry[];
  totals: { currency: string; gross: string; net: string; tax: string }[];
};

export default function Receivables({
  project,
  request,
}: {
  project: string;
  request: Request;
}) {
  const base = "/v1/projects/" + project,
    url = base + "/receivables";
  const [data, setData] = useState<Register | null>(null),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const [editor, setEditor] = useState<"customer" | "invoice" | null>(null),
    [original, setOriginal] = useState<Entry | null>(null);
  const retry = useRef<{ key: string; operation: string } | null>(null),
    inFlight = useRef(false);
  useEffect(() => {
    let current = true;
    request<Register>(url).then(
      (value) => {
        if (current) setData(value);
      },
      (e) => {
        if (current) setError(e.message);
      },
    );
    return () => {
      current = false;
    };
  }, [url, request]);
  async function perform(path?: string, body?: Record<string, unknown>) {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError("");
    try {
      if (path && body) {
        const key = JSON.stringify([path, body]);
        if (retry.current?.key !== key)
          retry.current = { key, operation: crypto.randomUUID() };
        await request(path, { ...body, operation: retry.current.operation });
        setEditor(null);
        setOriginal(null);
      }
      setData(await request<Register>(url));
      retry.current = null;
    } catch (e) {
      if ([401, 403, 404].includes((e as { status?: number }).status ?? 0)) {
        setData(null);
        setEditor(null);
        setOriginal(null);
      }
      setError((e as Error).message);
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.currentTarget));
    if (editor === "customer") {
      void perform(url + "/customers", f);
      return;
    }
    const [document, revision] = String(f.evidence).split("/");
    const { evidence, ...fields } = f;
    void perform(url, {
      ...fields,
      document,
      documentRevision: Number(revision),
      replaces: original?.id ?? null,
    });
  }
  function edit(type: "customer" | "invoice", entry: Entry | null = null) {
    setOriginal(entry);
    setEditor(type);
    setError("");
    retry.current = null;
  }
  return (
    <section className="panel boq" aria-label="Customer receivables register">
      <div className="record-actions">
        <h2>Customer invoices</h2>
        <button type="button" disabled={busy} onClick={() => void perform()}>
          Refresh invoices
        </button>
      </div>
      {error && <p role="alert">{error}</p>}
      {!data && !error && <p role="status">Loading invoices…</p>}
      {data && (
        <>
          <h3>Posted invoice totals</h3>
          {data.totals.length === 0 ? (
            <p>No posted invoices.</p>
          ) : (
            data.totals.map((t) => (
              <p key={t.currency}>
                {t.currency} · Net {t.net} · Tax {t.tax} · Gross {t.gross}
              </p>
            ))
          )}
          <div className="record-actions">
            <button
              type="button"
              disabled={busy}
              onClick={() => edit("customer")}
            >
              Register customer
            </button>
            <button
              type="button"
              disabled={
                busy || !data.customers.length || !data.documents.length
              }
              onClick={() => edit("invoice")}
            >
              Record customer invoice
            </button>
          </div>
          {!data.customers.length && (
            <p>Register the customer who owes the invoice.</p>
          )}
          {!data.documents.length && (
            <p>
              Issue the supporting invoice document in Drawings to record an
              invoice.
              <NextStep to="Drawings" />
            </p>
          )}
          {!!data.customers.length && (
            <details>
              <summary>Project customers ({data.customers.length})</summary>
              <ul>
                {data.customers.map((c) => (
                  <li key={c.id}>
                    {c.code} · {c.name}
                  </li>
                ))}
              </ul>
            </details>
          )}
          {editor && (
            <form key={editor + ":" + original?.id} onSubmit={submit}>
              <fieldset disabled={busy}>
                <legend>
                  {editor === "customer"
                    ? "New customer"
                    : original
                      ? "Correct " +
                        original.reference +
                        " R" +
                        original.revision
                      : "New invoice"}
                </legend>
                {editor === "customer" ? (
                  <>
                    <label>
                      Customer code
                      <input required name="code" maxLength={40} />
                    </label>
                    <label>
                      Customer name
                      <input required name="name" maxLength={200} />
                    </label>
                  </>
                ) : (
                  <>
                    <label>
                      Invoice customer
                      <select
                        aria-label="Invoice customer"
                        required
                        name="customer"
                        defaultValue={original?.customer ?? ""}
                      >
                        <option value="">Select customer</option>
                        {data.customers.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.code} · {c.name}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      Invoice reference
                      <input
                        required
                        name="reference"
                        maxLength={140}
                        defaultValue={original?.reference}
                      />
                    </label>
                    <label>
                      Issue date
                      <input
                        required
                        name="issuedOn"
                        type="date"
                        defaultValue={original?.issuedOn}
                      />
                    </label>
                    <label>
                      Due date
                      <input
                        required
                        name="dueOn"
                        type="date"
                        defaultValue={original?.dueOn}
                      />
                    </label>
                    <label>
                      Invoice currency
                      <select
                        aria-label="Invoice currency"
                        name="currency"
                        defaultValue={original?.currency ?? "INR"}
                      >
                        {["INR", "USD", "AED", "EUR", "GBP"].map((c) => (
                          <option key={c}>{c}</option>
                        ))}
                      </select>
                    </label>
                    <label>
                      Net amount
                      <input
                        required
                        name="net"
                        inputMode="decimal"
                        defaultValue={original?.net}
                      />
                    </label>
                    <label>
                      Tax amount
                      <input
                        required
                        name="tax"
                        inputMode="decimal"
                        defaultValue={original?.tax ?? "0.00"}
                      />
                    </label>
                    <label>
                      Issued invoice evidence
                      <select
                        required
                        aria-label="Issued invoice evidence"
                        name="evidence"
                        defaultValue=""
                      >
                        <option value="">Select issued revision</option>
                        {data.documents.map((d) => (
                          <option key={d.id} value={d.id + "/" + d.revision}>
                            {d.name} · R{d.revision}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      {original ? "Correction reason" : "Invoice basis"}
                      <textarea required maxLength={1600} name="basis" />
                    </label>
                  </>
                )}
                <button type="submit">
                  {editor === "customer"
                    ? "Save customer"
                    : "Submit invoice for review"}
                </button>
                <button type="button" onClick={() => setEditor(null)}>
                  Cancel
                </button>
              </fieldset>
            </form>
          )}
          {data.entries.map((entry) => {
            const available: Action[] =
              entry.status === "submitted" && entry.actor !== data.viewer
                ? ["post", "return"]
                : entry.status === "posted"
                  ? ["request_reversal"]
                  : entry.status === "reversal_requested" &&
                      entry.lastActor !== data.viewer
                    ? ["reverse", "decline_reversal"]
                    : [];
            return (
              <article
                key={entry.id}
                aria-label={entry.reference + " R" + entry.revision}
              >
                <h3>
                  {entry.reference} · R{entry.revision} ·{" "}
                  {statuses[entry.status]}
                </h3>
                <p>
                  {entry.customerName} · Issued {entry.issuedOn} · Due{" "}
                  {entry.dueOn}
                </p>
                <p>
                  {entry.currency} · Net {entry.net} · Tax {entry.tax} · Gross{" "}
                  {entry.gross}
                </p>
                <p>
                  {entry.preparer} · {entry.basis}
                </p>
                {entry.replaces && (
                  <p>
                    Corrects{" "}
                    {
                      data.entries.find((i) => i.id === entry.replaces)
                        ?.reference
                    }{" "}
                    R{entry.revision - 1}
                  </p>
                )}
                <a
                  href={
                    base +
                    "/documents/" +
                    entry.document +
                    "/" +
                    entry.documentRevision
                  }
                  target="_blank"
                  rel="noreferrer"
                >
                  {entry.documentName} · R{entry.documentRevision}
                </a>
                {entry.events.length > 0 && (
                  <ol>
                    {entry.events.map((e, i) => (
                      <li key={i}>
                        {actions[e.action]} · {e.author} · {e.reason} ·{" "}
                        {new Date(e.at).toLocaleString()}
                      </li>
                    ))}
                  </ol>
                )}
                {entry.latest &&
                  ["returned", "reversed"].includes(entry.status) && (
                    <button
                      disabled={busy}
                      onClick={() => edit("invoice", entry)}
                    >
                      Correct invoice
                    </button>
                  )}
                {!!available.length && (
                  <form
                    key={entry.version}
                    onSubmit={(e) => {
                      e.preventDefault();
                      const f = Object.fromEntries(
                        new FormData(e.currentTarget),
                      );
                      void perform(url + "/" + entry.id + "/events", {
                        ...f,
                        expectedVersion: entry.version,
                      });
                    }}
                  >
                    <fieldset disabled={busy}>
                      <legend>Invoice review</legend>
                      <label>
                        Invoice decision
                        <select
                          aria-label="Invoice decision"
                          name="action"
                          required
                          defaultValue=""
                        >
                          <option value="">Select decision</option>
                          {available.map((a) => (
                            <option key={a} value={a}>
                              {actions[a]}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label>
                        Decision reason
                        <textarea name="reason" maxLength={1600} required />
                      </label>
                      <button>Record invoice decision</button>
                    </fieldset>
                  </form>
                )}
              </article>
            );
          })}
        </>
      )}
    </section>
  );
}
