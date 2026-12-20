"use client";
import { NextStep } from "./components/next-step";
import { useEffect, useRef, useState, type FormEvent } from "react";
import type { Request } from "./rfqs";

type OrderSummary = {
  orderId: string;
  orderReference: string;
  contractor: string;
  currency: string;
  effectiveOrderValue: string;
  acceptedBillsGross: string;
  certifiedIpcNet: string;
  clearedIpcPaid: string;
  retentionHeld: string;
  retentionReleased: string;
  pendingBills: number;
  pendingVariations: number;
  pendingCertificates: number;
  hasActiveFinalAccount: boolean;
};
type FinalAccount = {
  id: string;
  orderId: string;
  orderReference: string;
  contractor: string;
  reference: string;
  closeoutOn: string;
  currency: string;
  effectiveOrderValue: string;
  acceptedBillsGross: string;
  certifiedIpcNet: string;
  clearedIpcPaid: string;
  retentionHeld: string;
  retentionReleased: string;
  finalRetentionRelease: string;
  liquidatedDamages: string;
  otherAdjustments: string;
  finalNetPayable: string;
  document: string;
  documentRevision: number;
  documentName: string;
  note: string;
  actor: string;
  preparer: string;
  version: number;
  lastActor: string | null;
  status: "submitted" | "returned" | "certified" | "void_requested" | "voided";
  certifierName: string | null;
};
type Register = {
  viewer: string;
  documents: { id: string; name: string; revision: number }[];
  eligibleOrders: OrderSummary[];
  accounts: FinalAccount[];
};

const statusLabels: Record<FinalAccount["status"], string> = {
  submitted: "Submitted",
  returned: "Returned",
  certified: "Certified",
  void_requested: "Void requested",
  voided: "Voided",
};

export default function FinalAccounts({
  project,
  request,
}: {
  project: string;
  request: Request;
}) {
  const base = "/v1/projects/" + project;
  const url = base + "/final-accounts";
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
      const msg = action ? await action() : "Final accounts refreshed.";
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

  function submitAccount(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!data) return;
    const f = new FormData(e.currentTarget);
    const doc = data.documents.find(
      (d) => d.id === String(f.get("document") ?? ""),
    );
    if (!doc) return;
    const payload = {
      order: String(f.get("order") ?? ""),
      reference: String(f.get("reference") ?? ""),
      closeoutOn: String(f.get("closeoutOn") ?? ""),
      finalRetentionRelease: String(f.get("finalRetentionRelease") ?? "0"),
      liquidatedDamages: String(f.get("liquidatedDamages") ?? "0"),
      otherAdjustments: String(f.get("otherAdjustments") ?? "0"),
      document: doc.id,
      documentRevision: doc.revision,
      note: String(f.get("note") ?? ""),
    };
    const key = JSON.stringify(payload);
    if (pending.current?.key !== key) {
      pending.current = { key, operation: crypto.randomUUID() };
    }
    const op = pending.current.operation;
    void run(async () => {
      await request(url, { operation: op, ...payload });
      return "Final account settlement submitted for certification.";
    });
  }

  function decideAccount(acc: FinalAccount, e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const payload = {
      expectedVersion: acc.version,
      action: String(f.get("action") ?? ""),
      reason: String(f.get("reason") ?? ""),
    };
    const key = JSON.stringify([acc.id, payload]);
    if (pending.current?.key !== key) {
      pending.current = { key, operation: crypto.randomUUID() };
    }
    const op = pending.current.operation;
    void run(async () => {
      await request(`${url}/${acc.id}/events`, { operation: op, ...payload });
      return "Final account decision recorded.";
    });
  }

  const readyOrders =
    data?.eligibleOrders.filter(
      (o) =>
        !o.hasActiveFinalAccount &&
        o.pendingBills === 0 &&
        o.pendingVariations === 0 &&
        o.pendingCertificates === 0,
    ) ?? [];

  return (
    <section className="panel boq" aria-label="Contractor final accounts">
      <h2>Contractor final accounts</h2>
      {error && <p role="alert">{error}</p>}
      {notice && <p role="status">{notice}</p>}
      <button type="button" disabled={busy} onClick={() => void run()}>
        Refresh final accounts
      </button>
      {!data && !error && <p role="status">Loading final accounts…</p>}
      {data && (
        <>
          <h3>Work order closeout readiness</h3>
          {data.eligibleOrders.length ? (
            <div
              className="boq-ledger"
              role="region"
              aria-label="Scroll closeout readiness"
              tabIndex={0}
            >
              <table aria-label="Work order closeout readiness">
                <thead>
                  <tr>
                    <th>Work Order</th>
                    <th>Contractor</th>
                    <th>Currency</th>
                    <th>Effective Order</th>
                    <th>Accepted RA Bills</th>
                    <th>Certified IPC Net</th>
                    <th>Cleared Paid</th>
                    <th>Retention Held / Released</th>
                    <th>Closeout Status</th>
                  </tr>
                </thead>
                <tbody>
                  {data.eligibleOrders.map((o) => {
                    const blockers =
                      o.pendingBills +
                      o.pendingVariations +
                      o.pendingCertificates;
                    return (
                      <tr key={o.orderId}>
                        <th scope="row">{o.orderReference}</th>
                        <td>{o.contractor}</td>
                        <td>{o.currency}</td>
                        <td>{o.effectiveOrderValue}</td>
                        <td>{o.acceptedBillsGross}</td>
                        <td>{o.certifiedIpcNet}</td>
                        <td>{o.clearedIpcPaid}</td>
                        <td>
                          {o.retentionHeld} / {o.retentionReleased}
                        </td>
                        <td>
                          {o.hasActiveFinalAccount
                            ? "Final account active"
                            : blockers > 0
                              ? `${blockers} pending review(s)`
                              : "Ready"}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            <p>
              Issue a work order before preparing a final account.{" "}
              <NextStep to="Work orders" />
            </p>
          )}

          {readyOrders.length > 0 && data.documents.length > 0 && (
            <form onSubmit={submitAccount}>
              <fieldset disabled={busy}>
                <legend>Submit final account bill</legend>
                <label>
                  Work order for final account
                  <select
                    name="order"
                    aria-label="Work order for final account"
                    required
                    defaultValue=""
                  >
                    <option value="" disabled>
                      Select ready work order
                    </option>
                    {readyOrders.map((o) => (
                      <option key={o.orderId} value={o.orderId}>
                        {o.orderReference} · {o.contractor} ({o.currency})
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Final account reference
                  <input
                    name="reference"
                    aria-label="Final account reference"
                    required
                    maxLength={64}
                  />
                </label>
                <label>
                  Closeout date
                  <input
                    name="closeoutOn"
                    aria-label="Closeout date"
                    type="date"
                    required
                  />
                </label>
                <label>
                  Final retention release
                  <input
                    name="finalRetentionRelease"
                    aria-label="Final retention release"
                    defaultValue="0.00"
                    required
                  />
                </label>
                <label>
                  Liquidated damages / back-charge
                  <input
                    name="liquidatedDamages"
                    aria-label="Liquidated damages / back-charge"
                    defaultValue="0.00"
                    required
                  />
                </label>
                <label>
                  Other closeout adjustment
                  <input
                    name="otherAdjustments"
                    aria-label="Other closeout adjustment"
                    defaultValue="0.00"
                    required
                  />
                </label>
                <label>
                  Closeout statement document
                  <select
                    name="document"
                    aria-label="Closeout statement document"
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
                <label>
                  Closeout settlement note
                  <textarea
                    name="note"
                    aria-label="Closeout settlement note"
                    required
                    maxLength={1600}
                  />
                </label>
                <button type="submit">Submit final account</button>
              </fieldset>
            </form>
          )}

          <h3>Final account register</h3>
          {!data.accounts.length && (
            <p>No contractor final accounts submitted yet.</p>
          )}
          {data.accounts.map((acc) => {
            const choices: { value: string; label: string }[] = [];
            if (acc.status === "submitted" && acc.actor !== data.viewer) {
              choices.push(
                { value: "certify", label: "Certify final account" },
                { value: "return", label: "Return final account" },
              );
            } else if (acc.status === "certified") {
              choices.push({ value: "request_void", label: "Request void" });
            } else if (
              acc.status === "void_requested" &&
              acc.lastActor !== data.viewer
            ) {
              choices.push(
                { value: "void", label: "Approve void" },
                { value: "decline_void", label: "Decline void" },
              );
            }
            return (
              <article
                key={acc.id}
                aria-label={acc.reference}
                className="report"
              >
                <h4>
                  {acc.reference} · {statusLabels[acc.status]}
                </h4>
                <p>
                  {acc.orderReference} ({acc.contractor}) · Closeout{" "}
                  {acc.closeoutOn} · Effective Order {acc.currency}{" "}
                  {acc.effectiveOrderValue} · Billed {acc.acceptedBillsGross} ·
                  IPC Net {acc.certifiedIpcNet} · Cleared {acc.clearedIpcPaid}
                </p>
                <p>
                  Retention Held {acc.retentionHeld} · Prior Released{" "}
                  {acc.retentionReleased} · Final Release{" "}
                  {acc.finalRetentionRelease} · LD {acc.liquidatedDamages} ·
                  Adjustments {acc.otherAdjustments} ·{" "}
                  <strong>
                    Final Net Payable {acc.currency} {acc.finalNetPayable}
                  </strong>
                </p>
                <p>
                  Prepared by {acc.preparer}
                  {acc.certifierName && ` · Certified by ${acc.certifierName}`}
                  {" · "}
                  <a
                    href={`${base}/documents/${acc.document}/${acc.documentRevision}`}
                    target="_blank"
                    rel="noreferrer"
                    aria-label={`${acc.reference} closeout document`}
                  >
                    {acc.documentName} · R{acc.documentRevision} ↗
                  </a>
                </p>
                {choices.length > 0 && (
                  <form onSubmit={(e) => decideAccount(acc, e)}>
                    <fieldset disabled={busy}>
                      <legend>Final account decision</legend>
                      <label>
                        Final account action
                        <select name="action" aria-label="Final account action">
                          {choices.map((c) => (
                            <option key={c.value} value={c.value}>
                              {c.label}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label>
                        Final account decision reason
                        <input
                          name="reason"
                          aria-label="Final account decision reason"
                          required
                          maxLength={1600}
                        />
                      </label>
                      <button type="submit">
                        Record final account decision
                      </button>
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
