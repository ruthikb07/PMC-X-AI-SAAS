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
  issuedOrdersCount: number;
  originalOrderValue: string;
  effectiveOrderValue: string;
  approvedVariationsCount: number;
  netVariationDelta: string;
  acceptedBillsCount: number;
  returnedBillsCount: number;
  reversedBillsCount: number;
  effectiveBilledGross: string;
  certifiedIpcsCount: number;
  certifiedNetPayable: string;
  clearedPaid: string;
  tasksTotal: number;
  tasksOverdue: number;
  plannedQty: string;
  approvedQty: string;
  inspectionsTotal: number;
  inspectionsRecorded: number;
  inspectionsReturned: number;
  defectsTotal: number;
  ncrTotal: number;
  ncrOpen: number;
  safetyObservationsCount: number;
  safetyIncidentsCount: number;
  scheduleScore: string;
  qualityScore: string;
  commercialScore: string;
  compositeScore: string;
};
type PerformanceReview = {
  id: string;
  contractorId: string;
  contractorName: string;
  contractorRevision: number;
  periodFrom: string;
  periodTo: string;
  scheduleScore: string;
  qualityScore: string;
  commercialScore: string;
  compositeScore: string;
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
type Register = {
  viewer: string;
  formula: string;
  documents: { id: string; name: string; revision: number }[];
  contractors: ContractorMetric[];
  reviews: PerformanceReview[];
};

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
      const msg = action
        ? await action()
        : "Contractor performance metrics refreshed.";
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
                        {c.issuedOrdersCount} ({c.effectiveOrderValue})
                      </td>
                      <td>
                        {c.approvedVariationsCount} ({c.netVariationDelta})
                      </td>
                      <td>
                        {c.acceptedBillsCount} / {c.returnedBillsCount} /{" "}
                        {c.reversedBillsCount}
                      </td>
                      <td>
                        {c.certifiedNetPayable} / {c.clearedPaid}
                      </td>
                      <td>
                        {c.tasksTotal} ({c.tasksOverdue})
                      </td>
                      <td>
                        {c.inspectionsRecorded} / {c.inspectionsReturned}
                      </td>
                      <td>
                        {c.ncrOpen} / {c.safetyIncidentsCount}
                      </td>
                      <td>{c.scheduleScore}</td>
                      <td>{c.qualityScore}</td>
                      <td>{c.commercialScore}</td>
                      <td>
                        <strong>{c.compositeScore}</strong>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p>Register a contractor to track source-linked performance.</p>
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
                        {c.name} · Score {c.compositeScore}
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
                Composite <strong>{rev.compositeScore}</strong> (Schedule{" "}
                {rev.scheduleScore} · Quality {rev.qualityScore} · Commercial{" "}
                {rev.commercialScore})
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
