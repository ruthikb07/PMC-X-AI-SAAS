"use client";
import { useEffect, useRef, useState, type FormEvent } from "react";
import type { Request } from "./rfqs";

type ContractorMetric = {
  contractorId: string;
  code: string;
  revision: number;
  name: string;
  trade: string;
  active: boolean;
  currencyTotals: {
    currency: string;
    effectiveOrderValue: string;
    netVariationDelta: string;
    certifiedNetPayable: string;
    clearedPaid: string;
  }[];
  quantitiesByUnit: { unit: string; planned: string; approved: string }[];
  issuedOrdersCount: number;
  originalOrderValue: string | null;
  effectiveOrderValue: string | null;
  approvedVariationsCount: number;
  netVariationDelta: string | null;
  acceptedBillsCount: number;
  returnedBillsCount: number;
  reversedBillsCount: number;
  effectiveBilledGross: string | null;
  certifiedIpcsCount: number;
  certifiedNetPayable: string | null;
  clearedPaid: string | null;
  tasksTotal: number;
  tasksOverdue: number;
  plannedQty: string | null;
  approvedQty: string | null;
  inspectionsTotal: number;
  inspectionsRecorded: number;
  inspectionsReturned: number;
  defectsTotal: number;
  ncrTotal: number;
  ncrOpen: number;
  safetyObservationsCount: number;
  safetyIncidentsCount: number;
  scheduleScore: string | null;
  qualityScore: string | null;
  commercialScore: string | null;
  compositeScore: string | null;
};
type PerformanceReview = {
  id: string;
  contractorId: string;
  contractorName: string;
  contractorRevision: number;
  metricsSnapshot: { method?: string };
  periodFrom: string;
  periodTo: string;
  scheduleScore: string | null;
  qualityScore: string | null;
  commercialScore: string | null;
  compositeScore: string | null;
  summary: string;
  document: string;
  documentRevision: number;
  documentName: string;
  actor: string;
  preparer: string;
  submittedAt: string;
  version: number;
  status: "submitted" | "approved" | "returned";
  reviewReason: string | null;
  reviewer: string | null;
};
type SharedSource = {
  kind: string;
  id: string;
  label: string;
  day: string;
  orderId: string | null;
  revision: number;
  orders: { id: string; reference: string; contractor: string }[];
};
type Register = {
  sharedSources: SharedSource[];
  viewer: string;
  formula: string;
  documents: { id: string; name: string; revision: number }[];
  contractors: ContractorMetric[];
  reviews: PerformanceReview[];
};

function checkedRegister(value: Register): Register {
  if (
    !value ||
    !Array.isArray(value.contractors) ||
    !Array.isArray(value.documents) ||
    !Array.isArray(value.reviews) ||
    !Array.isArray(value.sharedSources) ||
    !value.contractors.every(
      (contractor) =>
        contractor &&
        Array.isArray(contractor.currencyTotals) &&
        Array.isArray(contractor.quantitiesByUnit),
    ) ||
    !value.sharedSources.every(
      (source) => source && Array.isArray(source.orders),
    )
  ) {
    throw new Error(
      "The server returned an incompatible scorecard. Refresh after the server update.",
    );
  }
  return value;
}

const statusLabels: Record<PerformanceReview["status"], string> = {
  submitted: "Submitted",
  approved: "Approved",
  returned: "Returned",
};

export default function ContractorPerformance({
  project,
  request,
}: {
  project: string;
  request: Request;
}) {
  const base = "/v1/projects/" + project;
  const url = base + "/contractor-performance";
  const [data, setData] = useState<Register | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const pending = useRef<{ key: string; operation: string } | null>(null);

  useEffect(() => {
    let live = true;
    setData(null);
    setError("");
    request<Register>(url)
      .then((v) => {
        if (live) setData(checkedRegister(v));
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
      const msg = action
        ? await action()
        : "Contractor performance metrics refreshed.";
      setData(checkedRegister(await request<Register>(url)));
      pending.current = null;
      setNotice(msg);
    } catch (e) {
      setData(null);
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  function assignSource(
    source: SharedSource,
    event: FormEvent<HTMLFormElement>,
  ) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const payload = {
      kind: source.kind,
      source: source.id,
      expectedRevision: source.revision,
      order: form.get("order"),
      reason: form.get("reason"),
    };
    const key = JSON.stringify(payload);
    if (pending.current?.key !== key)
      pending.current = { key, operation: crypto.randomUUID() };
    const operation = pending.current.operation;
    void run(async () => {
      await request(url + "/assignments", { ...payload, operation });
      return "Work order attribution saved.";
    });
  }

  function submitReview(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!data) return;
    const f = new FormData(e.currentTarget);
    const contractor = data.contractors.find(
      (c) => c.contractorId === String(f.get("contractor") ?? ""),
    );
    const doc = data.documents.find(
      (d) => d.id === String(f.get("document") ?? ""),
    );
    if (!contractor || !doc) return;
    const payload = {
      contractor: contractor.contractorId,
      contractorRevision: contractor.revision,
      periodFrom: String(f.get("periodFrom") ?? ""),
      periodTo: String(f.get("periodTo") ?? ""),
      summary: String(f.get("summary") ?? ""),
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
      return "Contractor performance snapshot submitted for review.";
    });
  }

  function decideReview(rev: PerformanceReview, e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const payload = {
      expectedVersion: rev.version,
      action: String(f.get("action") ?? "approve"),
      reason: String(f.get("reason") ?? ""),
    };
    const key = JSON.stringify([rev.id, payload]);
    if (pending.current?.key !== key) {
      pending.current = { key, operation: crypto.randomUUID() };
    }
    const op = pending.current.operation;
    void run(async () => {
      await request(`${url}/${rev.id}/events`, { operation: op, ...payload });
      return "Contractor performance evaluation decision recorded.";
    });
  }

  return (
    <section className="panel boq" aria-label="Contractor performance">
      <h2>Contractor performance</h2>
      {error && <p role="alert">{error}</p>}
      {notice && <p role="status">{notice}</p>}
      <button type="button" disabled={busy} onClick={() => void run()}>
        Refresh contractor performance
      </button>
      {!data && !error && <p role="status">Loading contractor performance…</p>}
      {data && (
        <>
          <p>{data.formula}</p>
          <h3>Live source-linked contractor scorecard</h3>
          {data.contractors.length ? (
            <div
              className="boq-ledger"
              role="region"
              aria-label="Scroll contractor performance scorecard"
              tabIndex={0}
            >
              <table aria-label="Contractor performance metrics">
                <thead>
                  <tr>
                    <th>Contractor</th>
                    <th>Issued WOs (Effective)</th>
                    <th>Variations</th>
                    <th>RA Bills (Acc/Ret/Rev)</th>
                    <th>IPC Net / Paid</th>
                    <th>Tasks (Overdue)</th>
                    <th>Inspections (Rec/Ret)</th>
                    <th>Open NCRs / Incidents</th>
                    <th>Schedule</th>
                    <th>Quality</th>
                    <th>Commercial</th>
                    <th>Composite</th>
                  </tr>
                </thead>
                <tbody>
                  {data.contractors.map((c) => (
                    <tr key={c.contractorId}>
                      <th scope="row">
                        {c.name} ({c.code})
                      </th>
                      <td>
                        {c.issuedOrdersCount}
                        {c.currencyTotals.map((row) => (
                          <div key={row.currency}>
                            {row.currency} {row.effectiveOrderValue}
                          </div>
                        ))}
                      </td>
                      <td>
                        {c.approvedVariationsCount}
                        {c.currencyTotals.map((row) => (
                          <div key={row.currency}>
                            {row.currency} {row.netVariationDelta}
                          </div>
                        ))}
                      </td>
                      <td>
                        {c.acceptedBillsCount} / {c.returnedBillsCount} /{" "}
                        {c.reversedBillsCount}
                      </td>
                      <td>
                        {c.currencyTotals.map((row) => (
                          <div key={row.currency}>
                            {row.currency} {row.certifiedNetPayable} /{" "}
                            {row.clearedPaid}
                          </div>
                        ))}
                      </td>
                      <td>
                        {c.tasksTotal} ({c.tasksOverdue})
                        {c.quantitiesByUnit.map((row) => (
                          <div key={row.unit}>
                            {row.approved} / {row.planned} {row.unit}
                          </div>
                        ))}
                      </td>
                      <td>
                        {c.inspectionsRecorded} / {c.inspectionsReturned}
                      </td>
                      <td>
                        {c.ncrOpen} / {c.safetyIncidentsCount}
                      </td>
                      <td>{c.scheduleScore ?? "Insufficient evidence"}</td>
                      <td>{c.qualityScore ?? "Insufficient evidence"}</td>
                      <td>{c.commercialScore ?? "Insufficient evidence"}</td>
                      <td>
                        <strong>
                          {c.compositeScore ?? "Insufficient evidence"}
                        </strong>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p>Register a contractor to track source-linked performance.</p>
          )}

          {data.sharedSources.length > 0 && (
            <details>
              <summary>Assign field evidence on shared work packages</summary>
              {data.sharedSources.map((source) => (
                <form
                  key={source.kind + source.id + source.revision}
                  onSubmit={(event) => assignSource(source, event)}
                >
                  <fieldset disabled={busy}>
                    <legend>
                      {source.kind} · {source.label} · {source.day}
                    </legend>
                    <label>
                      Responsible work order
                      <select
                        name="order"
                        defaultValue={source.orderId ?? ""}
                        required
                      >
                        <option value="" disabled>
                          Select work order
                        </option>
                        {source.orders.map((order) => (
                          <option key={order.id} value={order.id}>
                            {order.contractor} · {order.reference}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      Attribution reason
                      <input name="reason" required maxLength={1600} />
                    </label>
                    <button>Save attribution</button>
                  </fieldset>
                </form>
              ))}
            </details>
          )}
          {data.contractors.length > 0 && data.documents.length > 0 && (
            <form onSubmit={submitReview}>
              <fieldset disabled={busy}>
                <legend>Record contractor performance evaluation</legend>
                <label>
                  Evaluated contractor
                  <select
                    name="contractor"
                    aria-label="Evaluated contractor"
                    required
                    defaultValue=""
                  >
                    <option value="" disabled>
                      Select contractor
                    </option>
                    {data.contractors.map((c) => (
                      <option key={c.contractorId} value={c.contractorId}>
                        {c.name} · Score{" "}
                        {c.compositeScore ?? "Insufficient evidence"}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Evaluation period start
                  <input
                    name="periodFrom"
                    aria-label="Evaluation period start"
                    type="date"
                    required
                  />
                </label>
                <label>
                  Evaluation period end
                  <input
                    name="periodTo"
                    aria-label="Evaluation period end"
                    type="date"
                    required
                  />
                </label>
                <label>
                  Evaluation evidence document
                  <select
                    name="document"
                    aria-label="Evaluation evidence document"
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
                  Performance review summary
                  <textarea
                    name="summary"
                    aria-label="Performance review summary"
                    required
                    maxLength={1600}
                  />
                </label>
                <button type="submit">Submit performance review</button>
              </fieldset>
            </form>
          )}

          <h3>Persisted evaluation snapshots</h3>
          {!data.reviews.length && (
            <p>No contractor performance reviews recorded yet.</p>
          )}
          {data.reviews.map((rev) => (
            <article
              key={rev.id}
              aria-label={`${rev.contractorName} ${rev.periodFrom}`}
              className="report"
            >
              <h4>
                {rev.contractorName} · {rev.periodFrom} to {rev.periodTo} ·{" "}
                {statusLabels[rev.status]}
              </h4>
              <p>
                {rev.metricsSnapshot.method === "dated-v2"
                  ? "Selected period"
                  : "Historical all-time snapshot"}{" "}
                · Composite{" "}
                <strong>{rev.compositeScore ?? "Insufficient evidence"}</strong>{" "}
                (Schedule {rev.scheduleScore ?? "Insufficient evidence"} ·
                Quality {rev.qualityScore ?? "Insufficient evidence"} ·
                Commercial {rev.commercialScore ?? "Insufficient evidence"})
              </p>
              <p>
                Prepared by {rev.preparer} · Summary: {rev.summary}
              </p>
              <p>
                <a
                  href={`${base}/documents/${rev.document}/${rev.documentRevision}`}
                  target="_blank"
                  rel="noreferrer"
                  aria-label={`${rev.contractorName} performance evidence`}
                >
                  {rev.documentName} · R{rev.documentRevision} ↗
                </a>
              </p>
              {rev.reviewer && (
                <p>
                  {statusLabels[rev.status]} by {rev.reviewer} ·{" "}
                  {rev.reviewReason}
                </p>
              )}
              {rev.status === "submitted" && rev.actor !== data.viewer && (
                <form onSubmit={(e) => decideReview(rev, e)}>
                  <fieldset disabled={busy}>
                    <legend>Review performance snapshot</legend>
                    <label>
                      Performance decision
                      <select
                        name="action"
                        aria-label="Performance decision"
                        defaultValue="approve"
                      >
                        <option value="approve">Approve evaluation</option>
                        <option value="return">Return evaluation</option>
                      </select>
                    </label>
                    <label>
                      Evaluation review reason
                      <input
                        name="reason"
                        aria-label="Evaluation review reason"
                        required
                        maxLength={1600}
                      />
                    </label>
                    <button type="submit">Record performance decision</button>
                  </fieldset>
                </form>
              )}
            </article>
          ))}
        </>
      )}
    </section>
  );
}
