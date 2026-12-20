"use client";
import { NextStep } from "./components/next-step";
import { useEffect, useRef, useState, type FormEvent } from "react";
import type { Request } from "./rfqs";

type BoqBaselineItem = {
  code: string;
  description: string;
  unit: string;
  quantity: string;
  rate: string;
  costCode: string | null;
  costCodeRevision: number | null;
  latestRateAnalysisRevision: number | null;
  analysedRate: string | null;
};
type BoqBaseline = {
  revision: number;
  currency: string;
  total: string;
  items: BoqBaselineItem[];
};
type EstimateLine = {
  code: string;
  description: string;
  unit: string;
  quantity: string;
  rate: string;
  amount: string;
  costCode?: string;
  costCodeRevision?: number;
  rateAnalysisRevision?: number;
};
type EstimateRecord = {
  id: string;
  revision: number;
  boqRevision: number;
  currency: string;
  title: string;
  basis: string;
  indirectPercent: string;
  contingencyPercent: string;
  directTotal: string;
  indirectAmount: string;
  contingencyAmount: string;
  grandTotal: string;
  lines: EstimateLine[];
  document: string;
  documentRevision: number;
  documentName: string;
  actor: string;
  preparer: string;
  submittedAt: string;
  status: "submitted" | "approved" | "returned";
  reviewer: string | null;
  reviewReason: string | null;
  reviewedAt: string | null;
};
type Register = {
  viewer: string;
  boqBaselines: BoqBaseline[];
  codes: { code: string; revision: number; name: string }[];
  documents: { id: string; name: string; revision: number }[];
  approvedBudget: { revision: number; currency: string; total: string } | null;
  estimates: EstimateRecord[];
};

type DraftLine = {
  code: string;
  description: string;
  unit: string;
  quantity: string;
  rate: string;
  costCode: string;
  costCodeRevision: number | null;
  rateAnalysisRevision: number | null;
  analysedRate: string | null;
};

const statusLabels: Record<EstimateRecord["status"], string> = {
  submitted: "Submitted",
  approved: "Approved",
  returned: "Returned",
};

export default function Estimates({
  project,
  request,
}: {
  project: string;
  request: Request;
}) {
  const base = "/v1/projects/" + project;
  const url = base + "/estimates";
  const [data, setData] = useState<Register | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [editing, setEditing] = useState(false);
  const [boqRev, setBoqRev] = useState<number>(0);
  const [draftLines, setDraftLines] = useState<DraftLine[]>([]);
  const pending = useRef<{ key: string; operation: string } | null>(null);

  useEffect(() => {
    let live = true;
    request<Register>(url)
      .then((v) => {
        if (!live) return;
        setData(v);
        if (v.boqBaselines.length) {
          const b = v.boqBaselines[0];
          setBoqRev(b.revision);
          setDraftLines(
            b.items.map((it) => ({
              code: it.code,
              description: it.description,
              unit: it.unit,
              quantity: it.quantity,
              rate: it.analysedRate ?? it.rate,
              costCode: it.costCode ?? "",
              costCodeRevision: it.costCodeRevision,
              rateAnalysisRevision: it.analysedRate
                ? it.latestRateAnalysisRevision
                : null,
              analysedRate: it.analysedRate,
            })),
          );
        }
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
      const msg = action ? await action() : "Project estimates refreshed.";
      const refreshed = await request<Register>(url);
      setData(refreshed);
      setEditing(false);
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

  function selectBaseline(rev: number) {
    setBoqRev(rev);
    const b = data?.boqBaselines.find((x) => x.revision === rev);
    if (!b) return;
    setDraftLines(
      b.items.map((it) => ({
        code: it.code,
        description: it.description,
        unit: it.unit,
        quantity: it.quantity,
        rate: it.analysedRate ?? it.rate,
        costCode: it.costCode ?? "",
        costCodeRevision: it.costCodeRevision,
        rateAnalysisRevision: it.analysedRate
          ? it.latestRateAnalysisRevision
          : null,
        analysedRate: it.analysedRate,
      })),
    );
  }

  function submitEstimate(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!data || !draftLines.length) return;
    const f = new FormData(e.currentTarget);
    const docId = String(f.get("document") ?? "");
    const doc = data.documents.find((d) => d.id === docId);
    if (!doc) return;
    const expectedRevision = data.estimates[0]?.revision ?? 0;
    const payload = {
      expectedRevision,
      boqRevision: boqRev,
      title: String(f.get("title") ?? ""),
      basis: String(f.get("basis") ?? ""),
      indirectPercent: String(f.get("indirectPercent") ?? "0"),
      contingencyPercent: String(f.get("contingencyPercent") ?? "0"),
      document: doc.id,
      documentRevision: doc.revision,
      lines: draftLines.map((l) => ({
        code: l.code,
        description: l.description,
        unit: l.unit,
        quantity: l.quantity,
        rate: l.rate,
        costCode: l.costCode || null,
        costCodeRevision: l.costCode ? l.costCodeRevision : null,
        rateAnalysisRevision: l.rateAnalysisRevision,
      })),
    };
    const key = JSON.stringify(payload);
    if (pending.current?.key !== key) {
      pending.current = { key, operation: crypto.randomUUID() };
    }
    const op = pending.current.operation;
    void run(async () => {
      await request(url, { operation: op, ...payload });
      return "Project estimate revision submitted for review.";
    });
  }

  function reviewEstimate(estId: string, e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const payload = {
      decision: String(f.get("decision") ?? "approved"),
      reason: String(f.get("reason") ?? ""),
    };
    const key = JSON.stringify([estId, payload]);
    if (pending.current?.key !== key) {
      pending.current = { key, operation: crypto.randomUUID() };
    }
    const op = pending.current.operation;
    void run(async () => {
      await request(url + "/" + estId + "/review", {
        operation: op,
        ...payload,
      });
      return "Project estimate review recorded.";
    });
  }

  const latest = data?.estimates[0];
  const approvedLatest = data?.estimates.find((e) => e.status === "approved");
  const hasPending = latest?.status === "submitted";
  const canCreate = Boolean(
    data?.boqBaselines.length && data?.documents.length && !hasPending,
  );

  return (
    <section className="panel boq" aria-label="Project estimates">
      <h2>Project cost estimates</h2>
      {error && <p role="alert">{error}</p>}
      {notice && <p role="status">{notice}</p>}
      <button type="button" disabled={busy} onClick={() => void run()}>
        Refresh estimates
      </button>
      {!data && !error && <p role="status">Loading estimates…</p>}
      {data && (
        <>
          <section aria-label="Estimate baseline summary">
            {approvedLatest ? (
              <p>
                Approved estimate R{approvedLatest.revision} ·{" "}
                {approvedLatest.currency} {approvedLatest.grandTotal} (Direct{" "}
                {approvedLatest.directTotal} + Indirect{" "}
                {approvedLatest.indirectAmount} + Contingency{" "}
                {approvedLatest.contingencyAmount})
              </p>
            ) : (
              <p>No approved project estimate yet.</p>
            )}
            {data.approvedBudget && (
              <p>
                Latest approved budget R{data.approvedBudget.revision} ·{" "}
                {data.approvedBudget.currency} {data.approvedBudget.total}
              </p>
            )}
            {!data.boqBaselines.length && (
              <p>
                Approve a BOQ baseline before preparing a project estimate.{" "}
                <NextStep to="Commercial" />
              </p>
            )}
            {!data.documents.length && (
              <p>
                Issue a supporting basis document in Drawings first.{" "}
                <NextStep to="Drawings" />
              </p>
            )}
            {hasPending && (
              <p>
                Estimate R{latest?.revision} is awaiting independent review.
              </p>
            )}
            {canCreate && !editing && (
              <button
                type="button"
                disabled={busy}
                onClick={() => setEditing(true)}
              >
                Prepare estimate revision
              </button>
            )}
          </section>

          {editing && (
            <form onSubmit={submitEstimate}>
              <fieldset disabled={busy}>
                <legend>
                  New estimate revision R{(latest?.revision ?? 0) + 1}
                </legend>
                <label>
                  Approved BOQ baseline
                  <select
                    aria-label="Approved BOQ baseline"
                    value={boqRev}
                    onChange={(e) => selectBaseline(Number(e.target.value))}
                  >
                    {data.boqBaselines.map((b) => (
                      <option key={b.revision} value={b.revision}>
                        BOQ R{b.revision} · {b.currency} {b.total}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Estimate title
                  <input
                    name="title"
                    aria-label="Estimate title"
                    required
                    maxLength={200}
                    defaultValue={`Project Estimate R${(latest?.revision ?? 0) + 1}`}
                  />
                </label>
                <label>
                  Indirect / overhead (%)
                  <input
                    name="indirectPercent"
                    aria-label="Indirect / overhead (%)"
                    type="text"
                    inputMode="decimal"
                    defaultValue="10.000"
                    required
                  />
                </label>
                <label>
                  Contingency (%)
                  <input
                    name="contingencyPercent"
                    aria-label="Contingency (%)"
                    type="text"
                    inputMode="decimal"
                    defaultValue="5.000"
                    required
                  />
                </label>
                <label>
                  Supporting estimate document
                  <select
                    name="document"
                    aria-label="Supporting estimate document"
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
                  Estimation basis & assumptions
                  <textarea
                    name="basis"
                    aria-label="Estimation basis & assumptions"
                    required
                    maxLength={1600}
                  />
                </label>

                <div
                  className="boq-ledger"
                  role="region"
                  aria-label="Scroll estimate line inputs"
                  tabIndex={0}
                >
                  <table aria-label="Estimate line items">
                    <thead>
                      <tr>
                        <th>Code</th>
                        <th>Description</th>
                        <th>Unit</th>
                        <th>Quantity</th>
                        <th>Estimate Rate</th>
                        <th>Cost Code</th>
                        <th>Rate Analysis</th>
                      </tr>
                    </thead>
                    <tbody>
                      {draftLines.map((l, idx) => (
                        <tr key={l.code}>
                          <td>{l.code}</td>
                          <td>{l.description}</td>
                          <td>{l.unit}</td>
                          <td>
                            <input
                              aria-label={`Estimate qty ${l.code}`}
                              value={l.quantity}
                              onChange={(e) =>
                                setDraftLines((prev) =>
                                  prev.map((r, i) =>
                                    i === idx
                                      ? { ...r, quantity: e.target.value }
                                      : r,
                                  ),
                                )
                              }
                            />
                          </td>
                          <td>
                            <input
                              aria-label={`Estimate rate ${l.code}`}
                              value={l.rate}
                              onChange={(e) =>
                                setDraftLines((prev) =>
                                  prev.map((r, i) =>
                                    i === idx
                                      ? { ...r, rate: e.target.value }
                                      : r,
                                  ),
                                )
                              }
                            />
                          </td>
                          <td>
                            <select
                              aria-label={`Estimate cost code ${l.code}`}
                              value={l.costCode}
                              onChange={(e) => {
                                const codeRow = data.codes.find(
                                  (c) => c.code === e.target.value,
                                );
                                setDraftLines((prev) =>
                                  prev.map((r, i) =>
                                    i === idx
                                      ? {
                                          ...r,
                                          costCode: codeRow?.code ?? "",
                                          costCodeRevision:
                                            codeRow?.revision ?? null,
                                        }
                                      : r,
                                  ),
                                );
                              }}
                            >
                              <option value="">Unmapped</option>
                              {data.codes.map((c) => (
                                <option key={c.code} value={c.code}>
                                  {c.code} · {c.name}
                                </option>
                              ))}
                            </select>
                          </td>
                          <td>
                            {l.rateAnalysisRevision
                              ? `RA R${l.rateAnalysisRevision}`
                              : "BOQ rate"}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <button type="submit">Submit estimate</button>
                <button
                  type="button"
                  className="quiet"
                  onClick={() => setEditing(false)}
                >
                  Cancel
                </button>
              </fieldset>
            </form>
          )}

          <h3>Estimate revision register</h3>
          {!data.estimates.length && <p>No project estimates recorded yet.</p>}
          {data.estimates.map((est) => (
            <article
              key={est.id}
              aria-label={`Estimate R${est.revision}`}
              className="report"
            >
              <h4>
                R{est.revision} · {est.title} · {statusLabels[est.status]}
              </h4>
              <p>
                BOQ R{est.boqRevision} · {est.currency} Direct {est.directTotal}{" "}
                + Indirect ({est.indirectPercent}%) {est.indirectAmount} +
                Contingency ({est.contingencyPercent}%) {est.contingencyAmount}{" "}
                ={" "}
                <strong>
                  {est.currency} {est.grandTotal}
                </strong>
              </p>
              <p>
                Prepared by {est.preparer} · Basis: {est.basis}
              </p>
              <p>
                <a
                  href={`${base}/documents/${est.document}/${est.documentRevision}`}
                  target="_blank"
                  rel="noreferrer"
                  aria-label={`Estimate R${est.revision} basis document`}
                >
                  {est.documentName} · Revision {est.documentRevision} ↗
                </a>
              </p>
              {est.reviewer && (
                <p>
                  {statusLabels[est.status]} by {est.reviewer} ·{" "}
                  {est.reviewReason}
                </p>
              )}
              {est.status === "submitted" && est.actor !== data.viewer && (
                <form onSubmit={(e) => reviewEstimate(est.id, e)}>
                  <fieldset disabled={busy}>
                    <legend>Review estimate R{est.revision}</legend>
                    <label>
                      Estimate decision
                      <select
                        name="decision"
                        aria-label="Estimate decision"
                        defaultValue="approved"
                      >
                        <option value="approved">Approve estimate</option>
                        <option value="returned">Return estimate</option>
                      </select>
                    </label>
                    <label>
                      Review reason
                      <input
                        name="reason"
                        aria-label="Review reason"
                        required
                        maxLength={1600}
                      />
                    </label>
                    <button type="submit">Record estimate decision</button>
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
