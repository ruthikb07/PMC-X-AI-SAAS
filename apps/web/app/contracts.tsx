"use client";
import { useEffect, useRef, useState, type FormEvent } from "react";
import type { Request } from "./rfqs";

type Amendment = {
  id: string;
  amendmentNumber: number;
  reference: string;
  valueDelta: string;
  newCompletionOn: string | null;
  newRetentionPercent: string | null;
  newRetentionCap: string | null;
  reason: string;
  document: string;
  documentRevision: number;
  documentName: string;
  actor: string;
  preparer: string;
  submittedAt: string;
  status: "submitted" | "approved" | "returned";
  reviewer: string | null;
  reviewReason: string | null;
};
type ContractRecord = {
  id: string;
  reference: string;
  title: string;
  contractor: string;
  contractorRevision: number;
  contractorName: string;
  package: string;
  packageName: string;
  currency: string;
  contractValue: string;
  approvedValueDelta: string;
  effectiveContractValue: string;
  commencementOn: string;
  completionOn: string;
  effectiveCompletionOn: string;
  defectLiabilityDays: number;
  retentionPercent: string;
  effectiveRetentionPercent: string;
  retentionCap: string;
  effectiveRetentionCap: string;
  deductionPercent: string;
  deductionBasis: string;
  advanceLimit: string;
  scope: string;
  document: string;
  documentRevision: number;
  documentName: string;
  actor: string;
  preparer: string;
  version: number;
  lastActor: string | null;
  status: "submitted" | "active" | "returned" | "suspended" | "closed";
  approvedAmendmentsCount: number;
  issuedOrdersTotal: string;
  amendments: Amendment[];
};
type Register = {
  viewer: string;
  contractors: {
    id: string;
    code: string;
    revision: number;
    name: string;
    trade: string;
  }[];
  packages: { id: string; name: string }[];
  documents: { id: string; name: string; revision: number }[];
  contracts: ContractRecord[];
};

const statusLabels: Record<ContractRecord["status"], string> = {
  submitted: "Submitted",
  active: "Active",
  returned: "Returned",
  suspended: "Suspended",
  closed: "Closed",
};

export default function Contracts({
  project,
  request,
}: {
  project: string;
  request: Request;
}) {
  const base = "/v1/projects/" + project;
  const url = base + "/contracts";
  const [data, setData] = useState<Register | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [creating, setCreating] = useState(false);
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
      const msg = action ? await action() : "Contract register refreshed.";
      setData(await request<Register>(url));
      setCreating(false);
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

  function submitContract(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!data) return;
    const f = new FormData(e.currentTarget);
    const contractor = data.contractors.find(
      (c) => c.id === String(f.get("contractor") ?? ""),
    );
    const doc = data.documents.find(
      (d) => d.id === String(f.get("document") ?? ""),
    );
    if (!contractor || !doc) return;
    const payload = {
      reference: String(f.get("reference") ?? ""),
      title: String(f.get("title") ?? ""),
      contractor: contractor.id,
      contractorRevision: contractor.revision,
      package: String(f.get("package") ?? ""),
      currency: String(f.get("currency") ?? "INR"),
      contractValue: String(f.get("contractValue") ?? ""),
      commencementOn: String(f.get("commencementOn") ?? ""),
      completionOn: String(f.get("completionOn") ?? ""),
      defectLiabilityDays: Number(f.get("defectLiabilityDays") ?? "365"),
      retentionPercent: String(f.get("retentionPercent") ?? "5"),
      retentionCap: String(f.get("retentionCap") ?? "0"),
      deductionPercent: String(f.get("deductionPercent") ?? "0"),
      deductionBasis: String(f.get("deductionBasis") ?? ""),
      advanceLimit: String(f.get("advanceLimit") ?? "0"),
      scope: String(f.get("scope") ?? ""),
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
      return "Contractor contract submitted for approval.";
    });
  }

  function decideContract(
    contract: ContractRecord,
    e: FormEvent<HTMLFormElement>,
  ) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const payload = {
      expectedVersion: contract.version,
      action: String(f.get("action") ?? ""),
      reason: String(f.get("reason") ?? ""),
    };
    const key = JSON.stringify([contract.id, payload]);
    if (pending.current?.key !== key) {
      pending.current = { key, operation: crypto.randomUUID() };
    }
    const op = pending.current.operation;
    void run(async () => {
      await request(`${url}/${contract.id}/events`, {
        operation: op,
        ...payload,
      });
      return "Contract lifecycle decision recorded.";
    });
  }

  function submitAmendment(
    contract: ContractRecord,
    e: FormEvent<HTMLFormElement>,
  ) {
    e.preventDefault();
    if (!data) return;
    const f = new FormData(e.currentTarget);
    const doc = data.documents.find(
      (d) => d.id === String(f.get("document") ?? ""),
    );
    if (!doc) return;
    const payload = {
      expectedAmendmentNumber: contract.amendments[0]?.amendmentNumber ?? 0,
      reference: String(f.get("reference") ?? ""),
      valueDelta: String(f.get("valueDelta") ?? "0"),
      newCompletionOn: String(f.get("newCompletionOn") ?? "") || null,
      newRetentionPercent: String(f.get("newRetentionPercent") ?? "") || null,
      newRetentionCap: String(f.get("newRetentionCap") ?? "") || null,
      reason: String(f.get("reason") ?? ""),
      document: doc.id,
      documentRevision: doc.revision,
    };
    const key = JSON.stringify(["amd", contract.id, payload]);
    if (pending.current?.key !== key) {
      pending.current = { key, operation: crypto.randomUUID() };
    }
    const op = pending.current.operation;
    void run(async () => {
      await request(`${url}/${contract.id}/amendments`, {
        operation: op,
        ...payload,
      });
      return "Contract amendment submitted for review.";
    });
  }

  function reviewAmendment(aid: string, e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const payload = {
      decision: String(f.get("decision") ?? "approved"),
      reason: String(f.get("reason") ?? ""),
    };
    const key = JSON.stringify(["amd-rev", aid, payload]);
    if (pending.current?.key !== key) {
      pending.current = { key, operation: crypto.randomUUID() };
    }
    const op = pending.current.operation;
    void run(async () => {
      await request(`${url}/amendments/${aid}/review`, {
        operation: op,
        ...payload,
      });
      return "Contract amendment review recorded.";
    });
  }

  const canCreate = Boolean(
    data?.contractors.length && data?.packages.length && data?.documents.length,
  );

  return (
    <section className="panel boq" aria-label="Contractor contracts">
      <h2>Contractor contracts</h2>
      {error && <p role="alert">{error}</p>}
      {notice && <p role="status">{notice}</p>}
      <button type="button" disabled={busy} onClick={() => void run()}>
        Refresh contracts
      </button>
      {!data && !error && <p role="status">Loading contracts…</p>}
      {data && (
        <>
          {!canCreate && (
            <p>
              Add an active contractor, work package, and issued signed contract
              document before registering a contract.
            </p>
          )}
          {canCreate && !creating && (
            <button
              type="button"
              disabled={busy}
              onClick={() => setCreating(true)}
            >
              Register contract agreement
            </button>
          )}

          {creating && (
            <form onSubmit={submitContract}>
              <fieldset disabled={busy}>
                <legend>New contractor contract agreement</legend>
                <label>
                  Contract reference
                  <input
                    name="reference"
                    aria-label="Contract reference"
                    required
                    maxLength={64}
                  />
                </label>
                <label>
                  Contract title
                  <input
                    name="title"
                    aria-label="Contract title"
                    required
                    maxLength={200}
                  />
                </label>
                <label>
                  Contractor
                  <select
                    name="contractor"
                    aria-label="Contractor"
                    required
                    defaultValue=""
                  >
                    <option value="" disabled>
                      Choose contractor
                    </option>
                    {data.contractors.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name} ({c.code})
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Work package
                  <select
                    name="package"
                    aria-label="Work package"
                    required
                    defaultValue=""
                  >
                    <option value="" disabled>
                      Choose package
                    </option>
                    {data.packages.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Contract currency
                  <select
                    name="currency"
                    aria-label="Contract currency"
                    defaultValue="INR"
                  >
                    {["INR", "AED", "USD", "GBP", "EUR"].map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Contract sum
                  <input
                    name="contractValue"
                    aria-label="Contract sum"
                    required
                    inputMode="decimal"
                  />
                </label>
                <label>
                  Commencement date
                  <input
                    name="commencementOn"
                    aria-label="Commencement date"
                    type="date"
                    required
                  />
                </label>
                <label>
                  Completion date
                  <input
                    name="completionOn"
                    aria-label="Completion date"
                    type="date"
                    required
                  />
                </label>
                <label>
                  Defect liability period (days)
                  <input
                    name="defectLiabilityDays"
                    aria-label="Defect liability period (days)"
                    type="number"
                    min="0"
                    max="3650"
                    defaultValue="365"
                    required
                  />
                </label>
                <label>
                  Retention (%)
                  <input
                    name="retentionPercent"
                    aria-label="Retention (%)"
                    defaultValue="5"
                    required
                  />
                </label>
                <label>
                  Retention cap
                  <input
                    name="retentionCap"
                    aria-label="Retention cap"
                    defaultValue="0.00"
                    required
                  />
                </label>
                <label>
                  Agreed deduction (%)
                  <input
                    name="deductionPercent"
                    aria-label="Agreed deduction (%)"
                    defaultValue="0"
                    required
                  />
                </label>
                <label>
                  Deduction clause & basis
                  <input
                    name="deductionBasis"
                    aria-label="Deduction clause & basis"
                    required
                    maxLength={1000}
                  />
                </label>
                <label>
                  Mobilization advance limit
                  <input
                    name="advanceLimit"
                    aria-label="Mobilization advance limit"
                    defaultValue="0.00"
                    required
                  />
                </label>
                <label>
                  Signed contract agreement document
                  <select
                    name="document"
                    aria-label="Signed contract agreement document"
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
                  Contract scope
                  <textarea
                    name="scope"
                    aria-label="Contract scope"
                    required
                    maxLength={2000}
                  />
                </label>
                <button type="submit">Submit contract agreement</button>
                <button
                  type="button"
                  className="quiet"
                  onClick={() => setCreating(false)}
                >
                  Cancel
                </button>
              </fieldset>
            </form>
          )}

          <h3>Contract register</h3>
          {!data.contracts.length && <p>No contractor contracts registered.</p>}
          {data.contracts.map((c) => {
            const actions: { value: string; label: string }[] = [];
            if (c.status === "submitted" && c.actor !== data.viewer) {
              actions.push(
                { value: "approve", label: "Approve contract" },
                { value: "return", label: "Return contract" },
              );
            } else if (c.status === "active") {
              actions.push(
                { value: "suspend", label: "Suspend contract" },
                { value: "close", label: "Close contract" },
              );
            } else if (
              c.status === "suspended" &&
              c.lastActor !== data.viewer
            ) {
              actions.push({
                value: "reinstate",
                label: "Reinstate contract",
              });
            }
            return (
              <article key={c.id} aria-label={c.reference} className="report">
                <h4>
                  {c.reference} · {c.title} · {statusLabels[c.status]}
                </h4>
                <p>
                  {c.contractorName} · {c.packageName} · Effective Value{" "}
                  <strong>
                    {c.currency} {c.effectiveContractValue}
                  </strong>{" "}
                  (Original {c.contractValue}, Amendments {c.approvedValueDelta}
                  ) · Issued WOs {c.currency} {c.issuedOrdersTotal}
                </p>
                <p>
                  Dates {c.commencementOn} to {c.effectiveCompletionOn} · DLP{" "}
                  {c.defectLiabilityDays} days · Retention{" "}
                  {c.effectiveRetentionPercent}% (Cap {c.currency}{" "}
                  {c.effectiveRetentionCap}) · Deduction {c.deductionPercent}% (
                  {c.deductionBasis})
                </p>
                <p>
                  <a
                    href={`${base}/documents/${c.document}/${c.documentRevision}`}
                    target="_blank"
                    rel="noreferrer"
                    aria-label={`${c.reference} signed agreement`}
                  >
                    {c.documentName} · R{c.documentRevision} ↗
                  </a>
                </p>

                {actions.length > 0 && (
                  <form onSubmit={(e) => decideContract(c, e)}>
                    <fieldset disabled={busy}>
                      <legend>Contract decision</legend>
                      <label>
                        Contract action
                        <select name="action" aria-label="Contract action">
                          {actions.map((a) => (
                            <option key={a.value} value={a.value}>
                              {a.label}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label>
                        Contract decision reason
                        <input
                          name="reason"
                          aria-label="Contract decision reason"
                          required
                          maxLength={1600}
                        />
                      </label>
                      <button type="submit">Record contract decision</button>
                    </fieldset>
                  </form>
                )}

                {c.status === "active" &&
                  !c.amendments.some((a) => a.status === "submitted") &&
                  data.documents.length > 0 && (
                    <details>
                      <summary>Submit contract amendment</summary>
                      <form onSubmit={(e) => submitAmendment(c, e)}>
                        <fieldset disabled={busy}>
                          <label>
                            Amendment reference
                            <input
                              name="reference"
                              aria-label="Amendment reference"
                              required
                              maxLength={64}
                            />
                          </label>
                          <label>
                            Contract value delta ({c.currency})
                            <input
                              name="valueDelta"
                              aria-label="Contract value delta"
                              defaultValue="0.00"
                              required
                            />
                          </label>
                          <label>
                            Revised completion date (optional)
                            <input
                              name="newCompletionOn"
                              aria-label="Revised completion date"
                              type="date"
                            />
                          </label>
                          <label>
                            Revised retention % (optional)
                            <input
                              name="newRetentionPercent"
                              aria-label="Revised retention %"
                            />
                          </label>
                          <label>
                            Revised retention cap (optional)
                            <input
                              name="newRetentionCap"
                              aria-label="Revised retention cap"
                            />
                          </label>
                          <label>
                            Amendment document
                            <select
                              name="document"
                              aria-label="Amendment document"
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
                            Amendment justification
                            <input
                              name="reason"
                              aria-label="Amendment justification"
                              required
                              maxLength={1600}
                            />
                          </label>
                          <button type="submit">Submit amendment</button>
                        </fieldset>
                      </form>
                    </details>
                  )}

                {c.amendments.map((a) => (
                  <div key={a.id}>
                    <p>
                      Amendment #{a.amendmentNumber} ({a.reference}) ·{" "}
                      {a.status} · Delta {c.currency} {a.valueDelta}
                      {a.newCompletionOn &&
                        ` · Completion ${a.newCompletionOn}`}
                      {a.newRetentionPercent &&
                        ` · Retention ${a.newRetentionPercent}%`}
                      {" · "}
                      {a.reason}
                    </p>
                    {a.status === "submitted" && a.actor !== data.viewer && (
                      <form onSubmit={(e) => reviewAmendment(a.id, e)}>
                        <fieldset disabled={busy}>
                          <label>
                            Amendment decision
                            <select
                              name="decision"
                              aria-label="Amendment decision"
                              defaultValue="approved"
                            >
                              <option value="approved">
                                Approve amendment
                              </option>
                              <option value="returned">Return amendment</option>
                            </select>
                          </label>
                          <label>
                            Amendment review reason
                            <input
                              name="reason"
                              aria-label="Amendment review reason"
                              required
                            />
                          </label>
                          <button type="submit">
                            Record amendment decision
                          </button>
                        </fieldset>
                      </form>
                    )}
                  </div>
                ))}
              </article>
            );
          })}
        </>
      )}
    </section>
  );
}
