"use client";
import { NextStep } from "./components/next-step";
import { useEffect, useRef, useState, type FormEvent } from "react";
type Request = <T>(url: string, body?: unknown) => Promise<T>;
type Ledger = {
  viewer?: string;
  bills: {
    bill: string;
    reference: string;
    work_order: string;
    currency: string;
    retained: string;
    released: string;
    outstanding: string;
    order_outstanding: string;
  }[];
  documents: { id: string; name: string; revision: number }[];
  allDocuments?: { id: string; name: string; revision: number }[];
  entries: {
    id: string;
    bill_id: string;
    work_order: string;
    currency: string;
    created_at: string;
    reviewed_at: string | null;
    reference: string;
    amount: string;
    restores: string | null;
    document: string;
    document_id: string;
    revision: number;
    reason: string;
    own: boolean;
    requester: string;
    status: string;
    reviewer: string | null;
    review_reason: string | null;
    restorable: string | null;
  }[];
  payoutBalances?: {
    billId: string;
    billReference: string;
    orderId: string;
    workOrder: string;
    currency: string;
    retained: string;
    approvedReleased: string;
    remainingHeld: string;
    pendingPayout: string;
    clearedPayout: string;
    activePayout: string;
    payableReleasedBalance: string;
    unsettledReleasedBalance: string;
  }[];
  deductionRegister?: {
    orderId: string;
    orderReference: string;
    contractor: string;
    currency: string;
    acceptedGross: string;
    totalRetentionWithheld: string;
    totalRetentionReleased: string;
    totalRetentionPaid: string;
    billAgreedDeductions: string;
    certifiedContractDeduction: string;
    certifiedAdvanceRecovery: string;
    certifiedTds: string;
    certifiedGstTds: string;
    certifiedLabourCess: string;
    certifiedWithheldHolds: string;
  }[];
  payouts?: {
    id: string;
    billId: string;
    billReference: string;
    workOrder: string;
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
  }[];
};
export default function Retention({
  project,
  request,
}: {
  project: string;
  request: Request;
}) {
  const base = "/v1/projects/" + project,
    url = base + "/retention";
  const [ledger, setLedger] = useState<Ledger | null>(null),
    [notice, setNotice] = useState(""),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const pending = useRef(new Map<string, string>());
  useEffect(() => {
    let active = true;
    request<Ledger>(url)
      .then((data) => {
        if (active) setLedger(data);
      })
      .catch((e) => {
        if (active) setError(e.message);
      });
    return () => {
      active = false;
    };
  }, [url, request]);
  async function perform(action?: () => Promise<unknown>, message = "") {
    setBusy(true);
    setNotice("");
    setError("");
    try {
      await action?.();
      setLedger(await request<Ledger>(url));
      setNotice(message);
    } catch (e) {
      if ([401, 403, 404].includes((e as { status?: number }).status ?? 0))
        setLedger(null);
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  function form(bill: string, restores?: string) {
    if (!ledger?.documents.length)
      return (
        <p>
          Issue the supporting document in Drawings to record a request.{" "}
          <NextStep to="Drawings" />
        </p>
      );
    const title = restores
      ? "Request restoration"
      : "Request retention release";
    function submit(e: FormEvent<HTMLFormElement>) {
      e.preventDefault();
      const form = e.currentTarget,
        fields = Object.fromEntries(new FormData(form));
      const doc = ledger?.documents.find((d) => d.id === fields.document);
      if (!doc) return;
      const body = { ...fields, bill, restores, revision: doc.revision },
        key = JSON.stringify(body),
        operation = pending.current.get(key) ?? crypto.randomUUID();
      pending.current.set(key, operation);
      void perform(async () => {
        await request(url, { ...body, operation });
        pending.current.delete(key);
        form.reset();
      }, "Retention request recorded.");
    }
    return (
      <details>
        <summary>{title}</summary>
        <form onSubmit={submit}>
          <fieldset disabled={busy}>
            <legend>{title}</legend>
            <label>
              Amount
              <input
                name="amount"
                inputMode="decimal"
                pattern="[0-9]+(\.[0-9]{1,2})?"
                required
              />
            </label>
            <label>
              Supporting document
              <select name="document" required defaultValue="">
                <option value="" disabled>
                  Select issued revision
                </option>
                {ledger.documents.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name} · Revision {d.revision}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Contractual basis
              <textarea name="reason" maxLength={1000} required />
            </label>
            <button>Submit request</button>
          </fieldset>
        </form>
      </details>
    );
  }
  return (
    <section className="panel boq">
      <h2>Contract retention</h2>
      <button disabled={busy} onClick={() => void perform()}>
        Refresh retention
      </button>
      {error && <p role="alert">{error}</p>}
      {notice && <p role="status">{notice}</p>}
      {!ledger && !error && <p role="status">Loading retention balances…</p>}
      {ledger && (
        <>
          <h3>Held on accepted bills</h3>
          {!ledger.bills.length && <p>No accepted bills carry retention.</p>}
          {ledger.bills.map((b, index) => (
            <article key={b.bill}>
              {ledger.bills[index - 1]?.work_order !== b.work_order && (
                <p>
                  Held on {b.work_order} · {b.currency} {b.order_outstanding}
                </p>
              )}
              <h3>
                {b.work_order} · {b.reference}
              </h3>
              <p>
                Retained · {b.currency} {b.retained}
              </p>
              <p>
                Released · {b.currency} {b.released}
              </p>
              <p>
                Outstanding · {b.currency} {b.outstanding}
              </p>
              {b.outstanding !== "0.00" && form(b.bill)}
            </article>
          ))}
          <h3>Release history</h3>
          {!ledger.entries.length && <p>No retention requests recorded.</p>}
          {ledger.entries.map((r) => (
            <article key={r.id} id={"retention-" + r.id}>
              <h3>
                {r.reference} · {r.restores ? "Restoration" : "Release"} ·{" "}
                {r.status}
              </h3>
              <p>
                {r.work_order} · {r.currency} {r.amount} · {r.reason}
              </p>
              <p>
                Requested by {r.requester} ·{" "}
                {new Date(r.created_at).toLocaleString()}
                {r.reviewer && " · Reviewed by " + r.reviewer}
                {r.reviewed_at &&
                  " · " + new Date(r.reviewed_at).toLocaleString()}
              </p>
              {r.restores && (
                <p>
                  <a href={"#retention-" + r.restores}>
                    Original retention release
                  </a>
                </p>
              )}
              <a
                href={base + "/documents/" + r.document_id + "/" + r.revision}
                target="_blank"
                rel="noreferrer"
              >
                {r.document} · Revision {r.revision}
              </a>
              {r.review_reason && <p>{r.review_reason}</p>}
              {r.restorable && r.restorable !== "0.00" && (
                <>
                  <p>Available to restore · {r.restorable}</p>
                  {form(r.bill_id, r.id)}
                </>
              )}
              {r.status === "pending" &&
                (r.own ? (
                  <p>Awaiting a different project manager.</p>
                ) : (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      const v = Object.fromEntries(
                        new FormData(e.currentTarget),
                      );
                      void perform(
                        () => request(url + "/" + r.id + "/review", v),
                        "Retention decision recorded.",
                      );
                    }}
                  >
                    <fieldset disabled={busy}>
                      <legend>Independent review</legend>
                      <label>
                        Retention decision
                        <select name="decision" required defaultValue="">
                          <option disabled value="">
                            Choose decision
                          </option>
                          <option value="approved">Approve</option>
                          <option value="declined">Decline</option>
                        </select>
                      </label>
                      <label>
                        Review basis
                        <input name="reason" required maxLength={1000} />
                      </label>
                      <button>Record retention decision</button>
                    </fieldset>
                  </form>
                ))}
            </article>
          ))}
          {!!ledger.deductionRegister?.length && (
            <>
              <h3>Project deductions & withholding register</h3>
              <div
                className="boq-ledger"
                role="region"
                aria-label="Scroll project deduction register"
                tabIndex={0}
              >
                <table aria-label="Project deductions and withholdings">
                  <thead>
                    <tr>
                      <th>Work Order</th>
                      <th>Contractor</th>
                      <th>Currency</th>
                      <th>Retention Held</th>
                      <th>Approved Released</th>
                      <th>Retention Paid</th>
                      <th>Contract Deduction</th>
                      <th>Advance Recovery</th>
                      <th>TDS / GST-TDS / Cess</th>
                      <th>IPC Withheld</th>
                    </tr>
                  </thead>
                  <tbody>
                    {ledger.deductionRegister.map((d) => (
                      <tr key={d.orderId}>
                        <th scope="row">{d.orderReference}</th>
                        <td>{d.contractor}</td>
                        <td>{d.currency}</td>
                        <td>{d.totalRetentionWithheld}</td>
                        <td>{d.totalRetentionReleased}</td>
                        <td>{d.totalRetentionPaid}</td>
                        <td>{d.certifiedContractDeduction}</td>
                        <td>{d.certifiedAdvanceRecovery}</td>
                        <td>
                          {d.certifiedTds} / {d.certifiedGstTds} /{" "}
                          {d.certifiedLabourCess}
                        </td>
                        <td>{d.certifiedWithheldHolds}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
          {!!ledger.payoutBalances?.some(
            (b) => Number(b.payableReleasedBalance) > 0,
          ) &&
            !!ledger.allDocuments?.length && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const f = new FormData(e.currentTarget);
                  const doc = ledger.allDocuments?.find(
                    (d) => d.id === String(f.get("document") ?? ""),
                  );
                  if (!doc) return;
                  const body = {
                    bill: String(f.get("bill") ?? ""),
                    paidOn: String(f.get("paidOn") ?? ""),
                    dueDate: String(f.get("dueDate") ?? "") || null,
                    paymentMode: String(f.get("paymentMode") ?? "NEFT"),
                    instrumentReference: String(
                      f.get("instrumentReference") ?? "",
                    ),
                    amount: String(f.get("amount") ?? ""),
                    accountNote: String(f.get("accountNote") ?? ""),
                    document: doc.id,
                    documentRevision: doc.revision,
                  };
                  const key = JSON.stringify(["ret-payout", body]);
                  const operation =
                    pending.current.get(key) ?? crypto.randomUUID();
                  pending.current.set(key, operation);
                  void perform(async () => {
                    await request(url + "/payouts", { ...body, operation });
                    pending.current.delete(key);
                  }, "Retention cash payout tranche recorded.");
                }}
              >
                <fieldset disabled={busy}>
                  <legend>Disburse approved retention release</legend>
                  <label>
                    Bill with approved release
                    <select
                      name="bill"
                      aria-label="Bill with approved release"
                      required
                      defaultValue=""
                    >
                      <option value="" disabled>
                        Select bill
                      </option>
                      {ledger.payoutBalances
                        .filter((b) => Number(b.payableReleasedBalance) > 0)
                        .map((b) => (
                          <option key={b.billId} value={b.billId}>
                            {b.workOrder} · {b.billReference} · {b.currency}{" "}
                            {b.payableReleasedBalance} payable
                          </option>
                        ))}
                    </select>
                  </label>
                  <label>
                    Retention payout date
                    <input
                      name="paidOn"
                      aria-label="Retention payout date"
                      type="date"
                      required
                    />
                  </label>
                  <label>
                    Payout due date (optional)
                    <input
                      name="dueDate"
                      aria-label="Payout due date (optional)"
                      type="date"
                    />
                  </label>
                  <label>
                    Retention payout mode
                    <select
                      name="paymentMode"
                      aria-label="Retention payout mode"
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
                    Retention UTR / Bank reference
                    <input
                      name="instrumentReference"
                      aria-label="Retention UTR / Bank reference"
                      required
                      maxLength={120}
                    />
                  </label>
                  <label>
                    Retention payout amount
                    <input
                      name="amount"
                      aria-label="Retention payout amount"
                      required
                      inputMode="decimal"
                    />
                  </label>
                  <label>
                    Retention account note
                    <input
                      name="accountNote"
                      aria-label="Retention account note"
                      required
                      maxLength={800}
                    />
                  </label>
                  <label>
                    Retention payout advice
                    <select
                      name="document"
                      aria-label="Retention payout advice"
                      required
                      defaultValue=""
                    >
                      <option value="" disabled>
                        Select document
                      </option>
                      {ledger.allDocuments.map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.name} · R{d.revision}
                        </option>
                      ))}
                    </select>
                  </label>
                  <button type="submit">Record retention payout</button>
                </fieldset>
              </form>
            )}
          {!!ledger.payouts?.length && (
            <>
              <h3>Retention cash payouts</h3>
              {ledger.payouts.map((p) => {
                const choices: { value: string; label: string }[] = [];
                if (p.status === "recorded" && p.actor !== ledger.viewer) {
                  choices.push(
                    { value: "clear", label: "Clear payout" },
                    { value: "return", label: "Return payout" },
                  );
                } else if (p.status === "cleared") {
                  choices.push({
                    value: "request_void",
                    label: "Request void",
                  });
                } else if (
                  p.status === "void_requested" &&
                  p.lastActor !== ledger.viewer
                ) {
                  choices.push(
                    { value: "void", label: "Approve void" },
                    { value: "decline_void", label: "Decline void" },
                  );
                }
                return (
                  <article
                    key={p.id}
                    aria-label={`Retention payout ${p.instrumentReference}`}
                  >
                    <h4>
                      {p.instrumentReference} · {p.status}
                    </h4>
                    <p>
                      {p.workOrder} · {p.billReference} · Tranche #
                      {p.trancheNumber} · {p.paymentMode} · {p.currency}{" "}
                      {p.amount} · Paid {p.paidOn}
                      {p.settledOn && ` · Settled ${p.settledOn}`}
                    </p>
                    <a
                      href={`${base}/documents/${p.document}/${p.documentRevision}`}
                      target="_blank"
                      rel="noreferrer"
                    >
                      {p.documentName} · R{p.documentRevision} ↗
                    </a>
                    {choices.length > 0 && (
                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          const f = new FormData(e.currentTarget);
                          const action = String(f.get("action") ?? "");
                          const body = {
                            expectedVersion: p.version,
                            action,
                            settledOn:
                              action === "clear"
                                ? String(f.get("settledOn") ?? "") || null
                                : null,
                            reason: String(f.get("reason") ?? ""),
                          };
                          const key = JSON.stringify([
                            "ret-payout-ev",
                            p.id,
                            body,
                          ]);
                          const operation =
                            pending.current.get(key) ?? crypto.randomUUID();
                          pending.current.set(key, operation);
                          void perform(async () => {
                            await request(`${url}/payouts/${p.id}/events`, {
                              ...body,
                              operation,
                            });
                            pending.current.delete(key);
                          }, "Retention payout decision recorded.");
                        }}
                      >
                        <fieldset disabled={busy}>
                          <legend>Retention payout decision</legend>
                          <label>
                            Payout action
                            <select name="action" aria-label="Payout action">
                              {choices.map((c) => (
                                <option key={c.value} value={c.value}>
                                  {c.label}
                                </option>
                              ))}
                            </select>
                          </label>
                          {choices.some((c) => c.value === "clear") && (
                            <label>
                              Bank settlement date
                              <input
                                name="settledOn"
                                aria-label="Bank settlement date"
                                type="date"
                              />
                            </label>
                          )}
                          <label>
                            Payout decision reason
                            <input
                              name="reason"
                              aria-label="Payout decision reason"
                              required
                              maxLength={1600}
                            />
                          </label>
                          <button type="submit">
                            Record retention payout decision
                          </button>
                        </fieldset>
                      </form>
                    )}
                  </article>
                );
              })}
            </>
          )}
        </>
      )}
    </section>
  );
}
