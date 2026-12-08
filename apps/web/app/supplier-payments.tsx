"use client";
import { useEffect, useRef, useState, type FormEvent } from "react";
import type { Request } from "./rfqs";

type Balance = {
  invoiceId: string;
  orderId: string;
  orderNumber: number;
  supplier: string;
  invoiceReference: string;
  revision: number;
  issuedOn: string;
  currency: string;
  tax: string;
  freight: string;
  statedTotal: string;
  pendingPayment: string;
  clearedPaid: string;
  activePaid: string;
  outstandingPayable: string;
};
type Payment = {
  id: string;
  invoiceId: string;
  invoiceReference: string;
  orderNumber: number;
  supplier: string;
  trancheNumber: number;
  paidOn: string;
  dueDate: string | null;
  paymentMode: string;
  instrumentReference: string;
  currency: string;
  amount: string;
  accountNote: string;
  document: string;
  documentRevision: number;
  documentName: string;
  actor: string;
  preparer: string;
  version: number;
  lastActor: string | null;
  status: "recorded" | "returned" | "cleared" | "void_requested" | "voided";
  settledOn: string | null;
  clearedByName: string | null;
};
type Register = {
  viewer: string;
  documents: { id: string; name: string; revision: number }[];
  balances: Balance[];
  payments: Payment[];
  summary: {
    currency: string;
    invoiceCount: number;
    totalMatched: string;
    clearedPaid: string;
    pendingPayment: string;
    outstandingPayable: string;
  }[];
};

const statusLabels: Record<Payment["status"], string> = {
  recorded: "Recorded (in-flight)",
  returned: "Returned",
  cleared: "Cleared",
  void_requested: "Void requested",
  voided: "Voided",
};

export default function SupplierPayments({
  project,
  request,
}: {
  project: string;
  request: Request;
}) {
  const base = "/v1/projects/" + project;
  const url = base + "/supplier-payments";
  const [data, setData] = useState<Register | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const pending = useRef<{ key: string; operation: string } | null>(null);

  useEffect(() => {
    let live = true;
    request<Register>(url)
      .then((v) => {
        if (live) setData(v);
      })
      .catch((e: Error) => {
        if (live) setError(e.message);
      });
    return () => {
      live = false;
    };
  }, [url, request]);

  async function run(action?: () => Promise<string>) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const msg = action ? await action() : "Supplier payments refreshed.";
      setData(await request<Register>(url));
      pending.current = null;
      setNotice(msg);
    } catch (e) {
      if ([401, 403, 404].includes((e as { status?: number }).status ?? 0)) {
        setData(null);
      }
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  function recordPayment(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!data) return;
    const f = new FormData(e.currentTarget);
    const doc = data.documents.find(
      (d) => d.id === String(f.get("document") ?? ""),
    );
    if (!doc) return;
    const payload = {
      invoice: String(f.get("invoice") ?? ""),
      paidOn: String(f.get("paidOn") ?? ""),
      dueDate: String(f.get("dueDate") ?? "") || null,
      paymentMode: String(f.get("paymentMode") ?? "NEFT"),
      instrumentReference: String(f.get("instrumentReference") ?? ""),
      amount: String(f.get("amount") ?? ""),
      accountNote: String(f.get("accountNote") ?? ""),
      document: doc.id,
      documentRevision: doc.revision,
    };
    const key = JSON.stringify(payload);
    if (pending.current?.key !== key) {
      pending.current = { key, operation: crypto.randomUUID() };
    }
    const op = pending.current.operation;
    void run(async () => {
      await request(url, { operation: op, ...payload });
      return "Supplier payment tranche recorded.";
    });
  }

  function decidePayment(p: Payment, e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const action = String(f.get("action") ?? "");
    const payload = {
      expectedVersion: p.version,
      action,
      settledOn:
        action === "clear" ? String(f.get("settledOn") ?? "") || null : null,
      reason: String(f.get("reason") ?? ""),
    };
    const key = JSON.stringify([p.id, payload]);
    if (pending.current?.key !== key) {
      pending.current = { key, operation: crypto.randomUUID() };
    }
    const op = pending.current.operation;
    void run(async () => {
      await request(`${url}/${p.id}/events`, { operation: op, ...payload });
      return "Supplier payment decision recorded.";
    });
  }

  const payableInvoices =
    data?.balances.filter((b) => Number(b.outstandingPayable) > 0) ?? [];

  return (
    <section className="panel boq" aria-label="Supplier payments">
      <h2>Supplier payments</h2>
      {error && <p role="alert">{error}</p>}
      {notice && <p role="status">{notice}</p>}
      <button type="button" disabled={busy} onClick={() => void run()}>
        Refresh supplier payments
      </button>
      {!data && !error && <p role="status">Loading supplier payments…</p>}
      {data && (
        <>
          {data.summary.map((s) => (
            <p key={s.currency}>
              {s.currency} · Matched {s.totalMatched} · Cleared {s.clearedPaid}{" "}
              · Pending {s.pendingPayment} · Outstanding {s.outstandingPayable}
            </p>
          ))}

          <h3>Matched supplier invoice balances</h3>
          {data.balances.length ? (
            <div
              className="boq-ledger"
              role="region"
              aria-label="Scroll supplier invoice balances"
              tabIndex={0}
            >
              <table aria-label="Matched supplier invoice balances">
                <thead>
                  <tr>
                    <th>Invoice</th>
                    <th>PO</th>
                    <th>Supplier</th>
                    <th>Currency</th>
                    <th>Matched Total</th>
                    <th>Cleared Paid</th>
                    <th>In-Flight</th>
                    <th>Outstanding</th>
                  </tr>
                </thead>
                <tbody>
                  {data.balances.map((b) => (
                    <tr key={b.invoiceId}>
                      <th scope="row">
                        {b.invoiceReference} R{b.revision}
                      </th>
                      <td>PO-{b.orderNumber}</td>
                      <td>{b.supplier}</td>
                      <td>{b.currency}</td>
                      <td>{b.statedTotal}</td>
                      <td>{b.clearedPaid}</td>
                      <td>{b.pendingPayment}</td>
                      <td>{b.outstandingPayable}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p>No matched supplier invoices with positive payable balance.</p>
          )}

          {payableInvoices.length > 0 && data.documents.length > 0 && (
            <form onSubmit={recordPayment}>
              <fieldset disabled={busy}>
                <legend>Record supplier payment tranche</legend>
                <label>
                  Matched supplier invoice
                  <select
                    name="invoice"
                    aria-label="Matched supplier invoice"
                    required
                    defaultValue=""
                  >
                    <option value="" disabled>
                      Select matched invoice
                    </option>
                    {payableInvoices.map((b) => (
                      <option key={b.invoiceId} value={b.invoiceId}>
                        {b.invoiceReference} · {b.supplier} · {b.currency}{" "}
                        {b.outstandingPayable} due
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Payment date
                  <input
                    name="paidOn"
                    aria-label="Payment date"
                    type="date"
                    required
                  />
                </label>
                <label>
                  Scheduled due date (optional)
                  <input
                    name="dueDate"
                    aria-label="Scheduled due date (optional)"
                    type="date"
                  />
                </label>
                <label>
                  Supplier payment mode
                  <select
                    name="paymentMode"
                    aria-label="Supplier payment mode"
                    defaultValue="NEFT"
                  >
                    {[
                      "NEFT",
                      "RTGS",
                      "IMPS",
                      "UPI",
                      "CHEQUE",
                      "DD",
                      "BANK_TRANSFER",
                    ].map((m) => (
                      <option key={m} value={m}>
                        {m}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Supplier UTR / Bank reference
                  <input
                    name="instrumentReference"
                    aria-label="Supplier UTR / Bank reference"
                    required
                    maxLength={120}
                  />
                </label>
                <label>
                  Payment amount
                  <input
                    name="amount"
                    aria-label="Payment amount"
                    required
                    inputMode="decimal"
                  />
                </label>
                <label>
                  Treasury account note
                  <input
                    name="accountNote"
                    aria-label="Treasury account note"
                    required
                    maxLength={800}
                  />
                </label>
                <label>
                  Supplier payment advice document
                  <select
                    name="document"
                    aria-label="Supplier payment advice document"
                    required
                    defaultValue=""
                  >
                    <option value="" disabled>
                      Select document
                    </option>
                    {data.documents.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.name} · R{d.revision}
                      </option>
                    ))}
                  </select>
                </label>
                <button type="submit">Record supplier payment</button>
              </fieldset>
            </form>
          )}

          <h3>Supplier payment ledger</h3>
          {!data.payments.length && <p>No supplier payment tranches yet.</p>}
          {data.payments.map((p) => (
            <SupplierPaymentCard
              key={p.id}
              p={p}
              viewer={data.viewer}
              base={base}
              busy={busy}
              onDecide={(e) => decidePayment(p, e)}
            />
          ))}
        </>
      )}
    </section>
  );
}

function SupplierPaymentCard({
  p,
  viewer,
  base,
  busy,
  onDecide,
}: {
  p: Payment;
  viewer: string;
  base: string;
  busy: boolean;
  onDecide: (e: FormEvent<HTMLFormElement>) => void;
}) {
  const [action, setAction] = useState(
    p.status === "recorded"
      ? "clear"
      : p.status === "cleared"
        ? "request_void"
        : "void",
  );
  const choices: { value: string; label: string }[] = [];
  if (p.status === "recorded" && p.actor !== viewer) {
    choices.push(
      { value: "clear", label: "Clear settlement" },
      { value: "return", label: "Return payment" },
    );
  } else if (p.status === "cleared") {
    choices.push({ value: "request_void", label: "Request void" });
  } else if (p.status === "void_requested" && p.lastActor !== viewer) {
    choices.push(
      { value: "void", label: "Approve void" },
      { value: "decline_void", label: "Decline void" },
    );
  }
  return (
    <article aria-label={p.instrumentReference} className="report">
      <h4>
        {p.instrumentReference} · {statusLabels[p.status]}
      </h4>
      <p>
        {p.invoiceReference} (PO-{p.orderNumber} · {p.supplier}) · Tranche #
        {p.trancheNumber} · {p.paymentMode} ·{" "}
        <strong>
          {p.currency} {p.amount}
        </strong>{" "}
        · Paid {p.paidOn}
        {p.settledOn && ` · Settled ${p.settledOn}`}
      </p>
      <p>
        Prepared by {p.preparer} · Note: {p.accountNote}
      </p>
      <p>
        <a
          href={`${base}/documents/${p.document}/${p.documentRevision}`}
          target="_blank"
          rel="noreferrer"
          aria-label={`${p.instrumentReference} payment advice`}
        >
          {p.documentName} · R{p.documentRevision} ↗
        </a>
      </p>
      {choices.length > 0 && (
        <form onSubmit={onDecide}>
          <fieldset disabled={busy}>
            <legend>Supplier settlement review</legend>
            <label>
              Supplier settlement action
              <select
                name="action"
                aria-label="Supplier settlement action"
                value={action}
                onChange={(e) => setAction(e.target.value)}
              >
                {choices.map((c) => (
                  <option key={c.value} value={c.value}>
                    {c.label}
                  </option>
                ))}
              </select>
            </label>
            {action === "clear" && (
              <label>
                Bank settlement date
                <input
                  name="settledOn"
                  aria-label="Bank settlement date"
                  type="date"
                  required
                />
              </label>
            )}
            <label>
              Settlement review reason
              <input
                name="reason"
                aria-label="Settlement review reason"
                required
                maxLength={1600}
              />
            </label>
            <button type="submit">Record supplier payment decision</button>
          </fieldset>
        </form>
      )}
    </article>
  );
}
