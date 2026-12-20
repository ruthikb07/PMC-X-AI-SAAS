"use client";
import { NextStep } from "./components/next-step";
import { useEffect, useRef, useState, type FormEvent } from "react";
import type { Request } from "./rfqs";

type Balance = {
  id: string;
  customer: string;
  customerName: string;
  currency: string;
  reference: string;
  revision: number;
  dueOn: string;
  gross: string;
  pending: string;
  cleared: string;
  available: string;
  outstanding: string;
  status: string;
};
const decisions = {
  clear: "Clear receipt",
  return: "Return receipt",
  request_void: "Request void",
  void: "Approve void",
  decline_void: "Decline void",
};
type Action = keyof typeof decisions;
type Receipt = {
  id: string;
  reference: string;
  customerName: string;
  currency: string;
  amount: string;
  receivedOn: string;
  settledOn: string | null;
  status: string;
  version: number;
  actor: string;
  preparer: string;
  lastActor: string | null;
  document: string;
  documentRevision: number;
  documentName: string;
  allocations: {
    invoice: string;
    reference: string;
    revision: number;
    amount: string;
  }[];
  events: { action: Action; name: string; reason: string; at: string }[];
};
type Register = {
  viewer: string;
  balances: Balance[];
  entries: Receipt[];
  documents: { id: string; revision: number; name: string }[];
};
const statusLabels: Record<string, string> = {
  recorded: "Awaiting clearance",
  returned: "Returned",
  cleared: "Cleared",
  void_requested: "Void requested",
  voided: "Voided",
};
function Review({
  entry,
  viewer,
  busy,
  submit,
}: {
  entry: Receipt;
  viewer: string;
  busy: boolean;
  submit: (path: string, body: Record<string, unknown>) => Promise<void>;
}) {
  const choices: Action[] =
    entry.status === "recorded" && entry.actor !== viewer
      ? ["clear", "return"]
      : entry.status === "cleared"
        ? ["request_void"]
        : entry.status === "void_requested" && entry.lastActor !== viewer
          ? ["void", "decline_void"]
          : [];
  const [action, setAction] = useState<Action | "">("");
  if (!choices.length) return null;
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        const f = new FormData(e.currentTarget);
        void submit("/" + entry.id + "/events", {
          expectedVersion: entry.version,
          action,
          reason: f.get("reason"),
          settledOn: action === "clear" ? f.get("date") : null,
        });
      }}
    >
      <fieldset disabled={busy}>
        <legend>Bank review</legend>
        <label>
          Receipt decision
          <select
            required
            aria-label="Receipt decision"
            value={action}
            onChange={(e) => setAction(e.target.value as Action)}
          >
            <option value="">Select decision</option>
            {choices.map((a) => (
              <option key={a} value={a}>
                {decisions[a]}
              </option>
            ))}
          </select>
        </label>
        {action === "clear" && (
          <label>
            Bank settlement date
            <input required type="date" name="date" min={entry.receivedOn} />
          </label>
        )}
        <label>
          Review reason
          <input required name="reason" maxLength={1600} />
        </label>
        <button>Save bank decision</button>
      </fieldset>
    </form>
  );
}
export default function CustomerReceipts({
  project,
  request,
}: {
  project: string;
  request: Request;
}) {
  const base = "/v1/projects/" + project,
    url = base + "/customer-receipts";
  const [data, setData] = useState<Register | null>(null),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [editing, setEditing] = useState(false),
    [group, setGroup] = useState("");
  const retry = useRef<{ key: string; operation: string } | null>(null),
    working = useRef(false);
  useEffect(() => {
    let active = true;
    request<Register>(url).then(
      (r) => {
        if (active) setData(r);
      },
      (e) => {
        if (active) setError(e.message);
      },
    );
    return () => {
      active = false;
    };
  }, [request, url]);
  async function perform(path?: string, body?: Record<string, unknown>) {
    if (working.current) return;
    working.current = true;
    setBusy(true);
    setError("");
    try {
      if (path !== undefined && body) {
        const key = JSON.stringify([path, body]);
        if (retry.current?.key !== key)
          retry.current = { key, operation: crypto.randomUUID() };
        await request(url + path, {
          ...body,
          operation: retry.current.operation,
        });
        setEditing(false);
      }
      setData(await request<Register>(url));
      retry.current = null;
    } catch (e) {
      if ([401, 403, 404].includes((e as { status?: number }).status ?? 0)) {
        setData(null);
        setEditing(false);
      }
      setError((e as Error).message);
    } finally {
      working.current = false;
      setBusy(false);
    }
  }
  const available =
    data?.balances.filter(
      (b) => b.status === "posted" && /[1-9]/.test(b.available),
    ) ?? [];
  const groupId = (b: Balance) => b.customer + "/" + b.currency;
  const accounts = new Map(available.map((b) => [groupId(b), b]));
  const selected = available.filter((b) => groupId(b) === group);
  function record(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const account = accounts.get(group);
    if (!account) return;
    const allocations = selected
      .map((b) => ({ invoice: b.id, amount: String(f.get(b.id) ?? "").trim() }))
      .filter((v) => v.amount !== "");
    if (!allocations.length) {
      setError("Enter an allocation against at least one invoice.");
      return;
    }
    const [document, revision] = String(f.get("evidence")).split("/");
    void perform("", {
      customer: account.customer,
      currency: account.currency,
      reference: f.get("reference"),
      amount: f.get("amount"),
      receivedOn: f.get("receivedOn"),
      allocations,
      document,
      documentRevision: Number(revision),
    });
  }
  return (
    <section className="panel boq" aria-label="Customer receipt register">
      <h2>Customer bank receipts</h2>
      <button type="button" disabled={busy} onClick={() => void perform()}>
        Refresh receipts
      </button>
      {error && <p role="alert">{error}</p>}
      {!data && !error && <p role="status">Loading customer receipts…</p>}
      {data && (
        <>
          <h3>Invoice balances</h3>
          {!data.balances.length ? (
            <p>
              Post a customer invoice in Receivables to record a bank receipt.
            </p>
          ) : (
            <div
              className="boq-ledger"
              role="region"
              aria-label="Scroll invoice balances"
              tabIndex={0}
            >
              <table aria-label="Customer invoice balances">
                <thead>
                  <tr>
                    {[
                      "Customer / invoice",
                      "Due",
                      "Currency",
                      "Gross",
                      "Awaiting clearance",
                      "Cleared",
                      "Outstanding",
                      "Available to allocate",
                    ].map((h) => (
                      <th key={h} scope="col">
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {data.balances.map((b) => (
                    <tr key={b.id}>
                      <th scope="row">
                        {b.customerName} · {b.reference} R{b.revision}
                      </th>
                      <td>{b.dueOn}</td>
                      <td>{b.currency}</td>
                      <td>{b.gross}</td>
                      <td>{b.pending}</td>
                      <td>{b.cleared}</td>
                      <td>{b.outstanding}</td>
                      <td>{b.available}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {!data.documents.length && (
            <p>
              Issue the bank evidence in Drawings before recording a receipt.
              <NextStep to="Drawings" />
            </p>
          )}
          {!editing && (
            <button
              disabled={busy || !available.length || !data.documents.length}
              onClick={() => {
                setGroup("");
                setEditing(true);
                setError("");
              }}
            >
              Record bank receipt
            </button>
          )}
          {editing && (
            <form onSubmit={record}>
              <fieldset disabled={busy}>
                <legend>Record incoming payment</legend>
                <label>
                  Customer and currency
                  <select
                    required
                    aria-label="Customer and currency"
                    value={group}
                    onChange={(e) => setGroup(e.target.value)}
                  >
                    <option value="">Select account</option>
                    {Array.from(accounts, ([k, b]) => (
                      <option key={k} value={k}>
                        {b.customerName} · {b.currency}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Bank reference
                  <input required name="reference" maxLength={140} />
                </label>
                <label>
                  Date received
                  <input required name="receivedOn" type="date" />
                </label>
                <label>
                  Receipt amount
                  <input required name="amount" inputMode="decimal" />
                </label>
                <label>
                  Payment evidence
                  <select
                    aria-label="Payment evidence"
                    required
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
                {selected.length > 0 && (
                  <fieldset>
                    <legend>Allocate the full receipt to invoices</legend>
                    {selected.map((b) => (
                      <label key={b.id}>
                        Allocate to {b.reference} R{b.revision}
                        <input
                          inputMode="decimal"
                          name={b.id}
                          placeholder={b.available + " available"}
                        />
                      </label>
                    ))}
                  </fieldset>
                )}
                <button>Submit bank receipt</button>
                <button type="button" onClick={() => setEditing(false)}>
                  Cancel
                </button>
              </fieldset>
            </form>
          )}
          <h3>Receipt history</h3>
          {!data.entries.length && <p>No receipts recorded.</p>}
          {data.entries.map((r) => (
            <article key={r.id} aria-label={r.reference}>
              <h3>
                {r.reference} · {statusLabels[r.status]}
              </h3>
              <p>
                {r.customerName} · {r.currency} {r.amount} · Received{" "}
                {r.receivedOn}
              </p>
              <p>
                Recorded by {r.preparer}
                {r.settledOn && " · Bank settlement " + r.settledOn}
              </p>
              <ul>
                {r.allocations.map((a) => (
                  <li key={a.invoice}>
                    {a.reference} R{a.revision} · {r.currency} {a.amount}
                  </li>
                ))}
              </ul>
              <a
                href={
                  base + "/documents/" + r.document + "/" + r.documentRevision
                }
                target="_blank"
                rel="noreferrer"
              >
                {r.documentName} · R{r.documentRevision}
              </a>
              {r.events.length > 0 && (
                <ol>
                  {r.events.map((e, i) => (
                    <li key={i}>
                      {decisions[e.action]} · {e.name} · {e.reason} ·{" "}
                      {new Date(e.at).toLocaleString()}
                    </li>
                  ))}
                </ol>
              )}
              <Review
                key={r.version}
                entry={r}
                viewer={data.viewer}
                busy={busy}
                submit={perform}
              />
            </article>
          ))}
        </>
      )}
    </section>
  );
}
