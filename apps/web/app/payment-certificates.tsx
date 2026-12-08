"use client";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { downloadExport } from "./export-download";
import type { Request } from "./rfqs";

type EligibleBill = {
  billId: string;
  orderId: string;
  billReference: string;
  orderReference: string;
  contractor: string;
  currency: string;
  priorBillCount: number;
  previousGross: string;
  currentGross: string;
  cumulativeGross: string;
  contractRetention: string;
  contractDeduction: string;
  nextCertificateNumber: number;
};

type Supersedable = {
  id: string;
  billId: string;
  reference: string;
  certificateNumber: number;
  status: string;
};

type Quote = {
  billId: string;
  orderId: string;
  billReference: string;
  orderReference: string;
  contractor: string;
  currency: string;
  certificateNumber: number;
  supersedesId: string | null;
  periodFrom: string;
  periodTo: string;
  grossCertified: string;
  taxPercent: string;
  taxAmount: string;
  grossIncludingTax: string;
  contractRetention: string;
  contractDeduction: string;
  advanceRecovery: string;
  tdsPercent: string;
  tdsAmount: string;
  gstTdsPercent: string;
  gstTdsAmount: string;
  labourCessPercent: string;
  labourCessAmount: string;
  totalRecoveries: string;
  withheldAmount: string;
  withheldReason: string | null;
  netPayable: string;
  previewToken: string;
};

type CertEvent = {
  version: number;
  action: "certify" | "return" | "request_void" | "void" | "decline_void";
  reason: string;
  actor: string;
  name: string;
  at: string;
};

type Certificate = {
  id: string;
  orderId: string;
  orderReference: string;
  contractor: string;
  billId: string;
  billReference: string;
  supersedesId: string | null;
  supersedesReference: string | null;
  certificateNumber: number;
  reference: string;
  periodFrom: string;
  periodTo: string;
  currency: string;
  grossCertified: string;
  taxPercent: string;
  taxAmount: string;
  grossIncludingTax: string;
  contractRetention: string;
  contractDeduction: string;
  advanceRecovery: string;
  tdsPercent: string;
  tdsAmount: string;
  gstTdsPercent: string;
  gstTdsAmount: string;
  labourCessPercent: string;
  labourCessAmount: string;
  totalRecoveries: string;
  withheldAmount: string;
  withheldReason: string | null;
  netPayable: string;
  document: string;
  documentRevision: number;
  documentName: string;
  note: string;
  actor: string;
  preparer: string;
  submittedAt: string;
  version: number;
  lastActor: string | null;
  status: "submitted" | "certified" | "returned" | "void_requested" | "voided";
  certifiedBy: string | null;
  certifierName: string | null;
  certifiedAt: string | null;
  certifiedCeiling: string | null;
  limitRevision: number | null;
  events: CertEvent[];
};

type Register = {
  viewer: string;
  owner: boolean;
  managers: { id: string; name: string }[];
  limits: {
    reviewer: string;
    reviewerName: string;
    currency: string;
    revision: number;
    ceiling: string;
    reason: string;
  }[];
  documents: { id: string; revision: number; name: string }[];
  eligibleBills: EligibleBill[];
  supersedable: Supersedable[];
  certificates: Certificate[];
  reconciliation: {
    uncertifiedByCurrency: {
      currency: string;
      billCount: number;
      gross: string;
      retention: string;
      deduction: string;
    }[];
    certifiedByCurrency: {
      currency: string;
      certificateCount: number;
      grossCertified: string;
      taxAmount: string;
      grossIncludingTax: string;
      totalRecoveries: string;
      withheldAmount: string;
      netPayable: string;
    }[];
  };
};

const statuses: Record<Certificate["status"], string> = {
  submitted: "Submitted",
  certified: "Certified",
  returned: "Returned",
  void_requested: "Void requested",
  voided: "Voided",
};

const eventLabels: Record<CertEvent["action"], string> = {
  certify: "Certified",
  return: "Returned",
  request_void: "Void requested",
  void: "Voided",
  decline_void: "Void declined",
};

const currencies = ["INR", "USD", "EUR", "GBP", "AED"];

function Breakdown({
  currency,
  row,
}: {
  currency: string;
  row: {
    grossCertified: string;
    taxPercent: string;
    taxAmount: string;
    grossIncludingTax: string;
    contractRetention: string;
    contractDeduction: string;
    advanceRecovery: string;
    tdsPercent: string;
    tdsAmount: string;
    gstTdsPercent: string;
    gstTdsAmount: string;
    labourCessPercent: string;
    labourCessAmount: string;
    totalRecoveries: string;
    withheldAmount: string;
    withheldReason: string | null;
    netPayable: string;
  };
}) {
  return (
    <div className="boq-ledger">
      <table aria-label="Certificate financial breakdown">
        <tbody>
          <tr>
            <th scope="row">Gross certified value</th>
            <td>
              {currency} {row.grossCertified}
            </td>
          </tr>
          <tr>
            <th scope="row">GST / Tax before retention ({row.taxPercent}%)</th>
            <td>
              {currency} {row.taxAmount}
            </td>
          </tr>
          <tr>
            <th scope="row">Gross certified including tax</th>
            <td>
              {currency} {row.grossIncludingTax}
            </td>
          </tr>
          <tr>
            <th scope="row">Contract retention</th>
            <td>
              -{currency} {row.contractRetention}
            </td>
          </tr>
          <tr>
            <th scope="row">Agreed contract deduction</th>
            <td>
              -{currency} {row.contractDeduction}
            </td>
          </tr>
          <tr>
            <th scope="row">Advance recovery</th>
            <td>
              -{currency} {row.advanceRecovery}
            </td>
          </tr>
          <tr>
            <th scope="row">Income-tax TDS ({row.tdsPercent}%)</th>
            <td>
              -{currency} {row.tdsAmount}
            </td>
          </tr>
          <tr>
            <th scope="row">GST TDS ({row.gstTdsPercent}%)</th>
            <td>
              -{currency} {row.gstTdsAmount}
            </td>
          </tr>
          <tr>
            <th scope="row">BOCW labour cess ({row.labourCessPercent}%)</th>
            <td>
              -{currency} {row.labourCessAmount}
            </td>
          </tr>
          <tr>
            <th scope="row">Total contractual & statutory recoveries</th>
            <td>
              -{currency} {row.totalRecoveries}
            </td>
          </tr>
          <tr>
            <th scope="row">
              Withheld hold
              {row.withheldReason ? " (" + row.withheldReason + ")" : ""}
            </th>
            <td>
              -{currency} {row.withheldAmount}
            </td>
          </tr>
          <tr>
            <th scope="row">Net payable certified</th>
            <td>
              <strong>
                {currency} {row.netPayable}
              </strong>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  );
}

export default function PaymentCertificates({
  project,
  request,
}: {
  project: string;
  request: Request;
}) {
  const base = "/v1/projects/" + project;
  const url = base + "/payment-certificates";
  const [register, setRegister] = useState<Register | null>(null);
  const [billId, setBillId] = useState("");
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
        if (requestNumber.current === number) {
          setRegister(result);
          setBillId((current) =>
            result.eligibleBills.some((b) => b.billId === current)
              ? current
              : (result.eligibleBills[0]?.billId ?? ""),
          );
        }
      })
      .catch((err) => {
        if (requestNumber.current === number) setError(err.message);
      });
    return () => {
      ++requestNumber.current;
    };
  }, [url, request]);

  async function refresh() {
    const result = await request<Register>(url);
    setRegister(result);
    setBillId((current) =>
      result.eligibleBills.some((b) => b.billId === current)
        ? current
        : (result.eligibleBills[0]?.billId ?? ""),
    );
  }

  async function mutate(
    path: string,
    payload: Record<string, unknown>,
    done: string,
  ) {
    if (lock.current) return false;
    lock.current = true;
    setBusy(true);
    setMessage("");
    setError("");
    try {
      const signature = JSON.stringify([path, payload]);
      if (retry.current?.signature !== signature) {
        retry.current = { signature, operation: crypto.randomUUID() };
      }
      await request(path, {
        ...payload,
        operation: retry.current.operation,
      });
      retry.current = null;
      await refresh();
      setMessage(done);
      return true;
    } catch (err) {
      if ([401, 403, 404].includes((err as { status?: number }).status ?? 0)) {
        setRegister(null);
      }
      setError((err as Error).message);
      return false;
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }

  function buildDraftFields(form: FormData, bill: EligibleBill) {
    const docValue = String(form.get("document") ?? "");
    const [document, rev] = docValue.split("/");
    const supersedesRaw = String(form.get("supersedes") ?? "").trim();
    const withheldAmount =
      String(form.get("withheldAmount") ?? "0").trim() || "0";
    const withheldReasonRaw = String(form.get("withheldReason") ?? "").trim();
    return {
      pricing: {
        bill: bill.billId,
        supersedes: supersedesRaw || null,
        periodFrom: String(form.get("periodFrom") ?? ""),
        periodTo: String(form.get("periodTo") ?? ""),
        taxPercent: String(form.get("taxPercent") ?? "0").trim() || "0",
        advanceRecovery:
          String(form.get("advanceRecovery") ?? "0").trim() || "0",
        tdsPercent: String(form.get("tdsPercent") ?? "0").trim() || "0",
        gstTdsPercent: String(form.get("gstTdsPercent") ?? "0").trim() || "0",
        labourCessPercent:
          String(form.get("labourCessPercent") ?? "0").trim() || "0",
        withheldAmount,
        withheldReason: withheldReasonRaw || null,
      },
      submissionMeta: {
        reference: String(form.get("reference") ?? "").trim(),
        document,
        documentRevision: Number(rev),
        note: String(form.get("note") ?? "").trim(),
      },
    };
  }

  async function onSubmitDraft(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!selectedBill || lock.current) return;
    const formEl = e.currentTarget;
    const { pricing, submissionMeta } = buildDraftFields(
      new FormData(formEl),
      selectedBill,
    );
    if (!quote) {
      lock.current = true;
      setBusy(true);
      setMessage("");
      setError("");
      try {
        setQuote(await request<Quote>(url + "/preview", pricing));
      } catch (err) {
        setError((err as Error).message);
      } finally {
        lock.current = false;
        setBusy(false);
      }
      return;
    }
    const ok = await mutate(
      url,
      {
        ...pricing,
        ...submissionMeta,
        previewToken: quote.previewToken,
      },
      "Payment certificate submitted for independent certification.",
    );
    if (ok) {
      setQuote(null);
      formEl.reset();
    }
  }

  const selectedBill =
    register?.eligibleBills.find((b) => b.billId === billId) ?? null;
  const supersedableForBill =
    register?.supersedable.filter((s) => s.billId === billId) ?? [];

  return (
    <section className="panel boq">
      <div className="record-actions">
        <div>
          <h2>Payment certification</h2>
          <p className="hint">
            Certify accepted contractor RA bills with tax, contractual
            recoveries, statutory deductions, and hold tracking. Certification
            authority ceilings check gross certified value including tax (or net
            payable if higher). Cash disbursements remain separate.
          </p>
        </div>
        <button
          type="button"
          className="quiet"
          disabled={busy}
          onClick={() => {
            setError("");
            setMessage("");
            void downloadExport(
              base + "/exports/commercial.xlsx",
              "commercial-ledger.xlsx",
            ).catch((err) => setError((err as Error).message));
          }}
        >
          Download Commercial Workbook (.xlsx)
        </button>
        <button
          type="button"
          className="quiet"
          disabled={busy}
          onClick={() => {
            setError("");
            setMessage("");
            void refresh().catch((err) => setError(err.message));
          }}
        >
          Refresh certificates
        </button>
      </div>
      {error && <p role="alert">{error}</p>}
      {message && <p role="status">{message}</p>}
      {register && (
        <>
          <div className="cards">
            <article>
              <h3>Uncertified accepted RA bills</h3>
              {!register.reconciliation.uncertifiedByCurrency.length ? (
                <p>No uncertified accepted contractor RA bills pending.</p>
              ) : (
                <ul>
                  {register.reconciliation.uncertifiedByCurrency.map((row) => (
                    <li key={row.currency}>
                      {row.currency} · {row.billCount} bills · Gross {row.gross}{" "}
                      · Retention {row.retention} · Deduction {row.deduction}
                    </li>
                  ))}
                </ul>
              )}
            </article>
            <article>
              <h3>Certified payable summary</h3>
              {!register.reconciliation.certifiedByCurrency.length ? (
                <p>No active certified payment certificates yet.</p>
              ) : (
                <ul>
                  {register.reconciliation.certifiedByCurrency.map((row) => (
                    <li key={row.currency}>
                      {row.currency} · {row.certificateCount} certificates ·
                      Gross incl. tax {row.grossIncludingTax} · Recoveries{" "}
                      {row.totalRecoveries} · Withheld {row.withheldAmount} ·{" "}
                      <strong>Net payable {row.netPayable}</strong>
                    </li>
                  ))}
                </ul>
              )}
            </article>
          </div>

          {register.owner && (
            <details>
              <summary>Certification approval limits</summary>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const fields = new FormData(e.currentTarget);
                  const reviewer = String(fields.get("reviewer") ?? "");
                  const currency = String(fields.get("currency") ?? "");
                  const existing = register.limits
                    .filter(
                      (l) => l.reviewer === reviewer && l.currency === currency,
                    )
                    .reduce((max, l) => Math.max(max, l.revision), 0);
                  void mutate(
                    url + "/limits",
                    {
                      reviewer,
                      currency,
                      ceiling: String(fields.get("ceiling") ?? "").trim(),
                      expectedRevision: existing,
                      reason: String(fields.get("reason") ?? "").trim(),
                    },
                    "Certification authority ceiling updated.",
                  ).then((ok) => {
                    if (ok) (e.target as HTMLFormElement).reset();
                  });
                }}
              >
                <label>
                  Certification reviewer
                  <select
                    required
                    aria-label="Certification reviewer"
                    name="reviewer"
                    defaultValue=""
                  >
                    <option value="" disabled>
                      Select manager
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
                    required
                    aria-label="Authority currency"
                    name="currency"
                    defaultValue="INR"
                  >
                    {currencies.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Certification ceiling
                  <input
                    required
                    aria-label="Certification ceiling"
                    name="ceiling"
                    placeholder="0.00"
                  />
                </label>
                <label>
                  Authority reason
                  <input
                    required
                    aria-label="Authority reason"
                    name="reason"
                    placeholder="Delegated commercial certification mandate"
                  />
                </label>
                <button disabled={busy}>Save certification limit</button>
              </form>
              {register.limits.length > 0 && (
                <ul>
                  {register.limits.map((l) => (
                    <li key={l.reviewer + "/" + l.currency + "/" + l.revision}>
                      {l.reviewerName} · {l.currency} {l.ceiling} · R
                      {l.revision} · {l.reason}
                    </li>
                  ))}
                </ul>
              )}
            </details>
          )}

          <div className="panel">
            <h3>Prepare interim payment certificate</h3>
            {!register.eligibleBills.length ? (
              <p>
                No eligible accepted contractor RA bills are awaiting
                certification.
              </p>
            ) : !register.documents.length ? (
              <p>
                Issue at least one supporting document revision before drafting
                a payment certificate.
              </p>
            ) : (
              <form onSubmit={(e) => void onSubmitDraft(e)}>
                <label>
                  Accepted RA bill
                  <select
                    aria-label="Accepted RA bill"
                    value={billId}
                    disabled={busy}
                    onChange={(e) => {
                      setBillId(e.target.value);
                      setQuote(null);
                      setError("");
                      setMessage("");
                    }}
                  >
                    {register.eligibleBills.map((b) => (
                      <option key={b.billId} value={b.billId}>
                        {b.orderReference} · {b.billReference} · {b.contractor}{" "}
                        · {b.currency} {b.currentGross} (IPC #
                        {b.nextCertificateNumber})
                      </option>
                    ))}
                  </select>
                </label>
                {selectedBill && (
                  <p className="hint">
                    Source bill {selectedBill.billReference} on{" "}
                    {selectedBill.orderReference} · Gross{" "}
                    {selectedBill.currency} {selectedBill.currentGross} ·
                    Contract retention {selectedBill.contractRetention} · Agreed
                    deduction {selectedBill.contractDeduction} · Next IPC #
                    {selectedBill.nextCertificateNumber}
                  </p>
                )}
                {supersedableForBill.length > 0 && (
                  <label>
                    Supersedes prior certificate
                    <select
                      aria-label="Supersedes prior certificate"
                      name="supersedes"
                      defaultValue=""
                      onChange={() => setQuote(null)}
                    >
                      <option value="">None (new certification)</option>
                      {supersedableForBill.map((s) => (
                        <option key={s.id} value={s.id}>
                          IPC #{s.certificateNumber} · {s.reference} ({s.status}
                          )
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                <label>
                  Certificate reference
                  <input
                    required
                    aria-label="Certificate reference"
                    name="reference"
                    placeholder="IPC-WO-001-01"
                    onChange={() => setQuote(null)}
                  />
                </label>
                <label>
                  Period start
                  <input
                    required
                    type="date"
                    aria-label="Period start"
                    name="periodFrom"
                    onChange={() => setQuote(null)}
                  />
                </label>
                <label>
                  Period end
                  <input
                    required
                    type="date"
                    aria-label="Period end"
                    name="periodTo"
                    onChange={() => setQuote(null)}
                  />
                </label>
                <label>
                  GST / Tax (%)
                  <input
                    required
                    aria-label="GST / Tax (%)"
                    name="taxPercent"
                    defaultValue="0"
                    onChange={() => setQuote(null)}
                  />
                </label>
                <label>
                  Advance recovery ({selectedBill?.currency ?? ""})
                  <input
                    required
                    aria-label="Advance recovery"
                    name="advanceRecovery"
                    defaultValue="0"
                    onChange={() => setQuote(null)}
                  />
                </label>
                <label>
                  Income-tax TDS (%)
                  <input
                    required
                    aria-label="Income-tax TDS (%)"
                    name="tdsPercent"
                    defaultValue="0"
                    onChange={() => setQuote(null)}
                  />
                </label>
                <label>
                  GST TDS (%)
                  <input
                    required
                    aria-label="GST TDS (%)"
                    name="gstTdsPercent"
                    defaultValue="0"
                    onChange={() => setQuote(null)}
                  />
                </label>
                <label>
                  Labour cess (%)
                  <input
                    required
                    aria-label="Labour cess (%)"
                    name="labourCessPercent"
                    defaultValue="0"
                    onChange={() => setQuote(null)}
                  />
                </label>
                <label>
                  Withheld hold ({selectedBill?.currency ?? ""})
                  <input
                    required
                    aria-label="Withheld hold"
                    name="withheldAmount"
                    defaultValue="0"
                    onChange={() => setQuote(null)}
                  />
                </label>
                <label>
                  Withhold reason
                  <input
                    aria-label="Withhold reason"
                    name="withheldReason"
                    placeholder="Required if withholding amount > 0"
                    onChange={() => setQuote(null)}
                  />
                </label>
                <label>
                  Supporting certificate document
                  <select
                    required
                    aria-label="Supporting certificate document"
                    name="document"
                    defaultValue=""
                  >
                    <option value="" disabled>
                      Select document revision
                    </option>
                    {register.documents.map((d) => (
                      <option
                        key={d.id + "/" + d.revision}
                        value={d.id + "/" + d.revision}
                      >
                        {d.name} · R{d.revision}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Certification note
                  <input
                    required
                    aria-label="Certification note"
                    name="note"
                    placeholder="Verified bill measurements and statutory deductions"
                  />
                </label>
                {quote && (
                  <div className="panel">
                    <h4>
                      Preview IPC #{quote.certificateNumber} ·{" "}
                      {quote.billReference}
                    </h4>
                    <Breakdown currency={quote.currency} row={quote} />
                    <button
                      type="button"
                      className="quiet"
                      disabled={busy}
                      onClick={() => setQuote(null)}
                    >
                      Edit figures
                    </button>
                  </div>
                )}
                <button disabled={busy}>
                  {quote ? "Submit for certification" : "Preview certificate"}
                </button>
              </form>
            )}
          </div>

          <h3>Payment certificate register</h3>
          {!register.certificates.length ? (
            <p>No payment certificates have been drafted on this project.</p>
          ) : (
            <div className="cards">
              {register.certificates.map((c) => {
                const ownDraft = c.actor === register.viewer;
                const ownVoidRequest = c.lastActor === register.viewer;
                return (
                  <article key={c.id}>
                    <h4>
                      {c.reference} · {statuses[c.status]}
                    </h4>
                    <p>
                      IPC #{c.certificateNumber} · {c.orderReference} · Bill{" "}
                      {c.billReference} · {c.contractor}
                    </p>
                    <p>
                      Period {c.periodFrom} to {c.periodTo} · Prepared by{" "}
                      {c.preparer}
                      {c.certifierName
                        ? " · Certified by " +
                          c.certifierName +
                          (c.certifiedCeiling
                            ? " (ceiling " +
                              c.currency +
                              " " +
                              c.certifiedCeiling +
                              " R" +
                              c.limitRevision +
                              ")"
                            : "")
                        : ""}
                    </p>
                    {c.supersedesReference && (
                      <p>Supersedes {c.supersedesReference}</p>
                    )}
                    <p>{c.note}</p>
                    <p>
                      <a
                        href={
                          base +
                          "/documents/" +
                          c.document +
                          "/" +
                          c.documentRevision
                        }
                        target="_blank"
                        rel="noreferrer"
                      >
                        {c.reference} supporting evidence
                      </a>{" "}
                      ({c.documentName} · R{c.documentRevision}){" "}
                      <button
                        type="button"
                        className="quiet"
                        disabled={busy}
                        onClick={() => {
                          setError("");
                          setMessage("");
                          void downloadExport(
                            base +
                              "/payment-certificates/" +
                              c.id +
                              "/export.pdf",
                            c.reference + ".pdf",
                          ).catch((err) => setError((err as Error).message));
                        }}
                      >
                        Download IPC PDF
                      </button>
                    </p>
                    <Breakdown currency={c.currency} row={c} />
                    {c.events.length > 0 && (
                      <details>
                        <summary>
                          Certificate history ({c.events.length})
                        </summary>
                        <ul>
                          {c.events.map((ev) => (
                            <li key={ev.version}>
                              {ev.version}. {eventLabels[ev.action]} · {ev.name}{" "}
                              · {ev.reason}
                            </li>
                          ))}
                        </ul>
                      </details>
                    )}
                    {c.status === "submitted" && !ownDraft && (
                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          const fields = new FormData(e.currentTarget);
                          void mutate(
                            url + "/" + c.id + "/events",
                            {
                              action: fields.get("action"),
                              reason: String(fields.get("reason") ?? "").trim(),
                              expectedVersion: c.version,
                            },
                            "Certificate review decision recorded.",
                          ).then((ok) => {
                            if (ok) (e.target as HTMLFormElement).reset();
                          });
                        }}
                      >
                        <label>
                          Certificate decision
                          <select
                            aria-label="Certificate decision"
                            name="action"
                            defaultValue="certify"
                          >
                            <option value="certify">Certify payable</option>
                            <option value="return">Return for revision</option>
                          </select>
                        </label>
                        <label>
                          Decision reason
                          <input
                            required
                            aria-label="Decision reason"
                            name="reason"
                            placeholder="Basis for certifying or returning"
                          />
                        </label>
                        <button disabled={busy}>
                          Record certification decision
                        </button>
                      </form>
                    )}
                    {c.status === "certified" && (
                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          const fields = new FormData(e.currentTarget);
                          void mutate(
                            url + "/" + c.id + "/events",
                            {
                              action: "request_void",
                              reason: String(fields.get("reason") ?? "").trim(),
                              expectedVersion: c.version,
                            },
                            "Certificate void request recorded.",
                          ).then((ok) => {
                            if (ok) (e.target as HTMLFormElement).reset();
                          });
                        }}
                      >
                        <label>
                          Void request reason
                          <input
                            required
                            aria-label="Void request reason"
                            name="reason"
                            placeholder="Explain why this certificate must be voided"
                          />
                        </label>
                        <button disabled={busy}>Request void</button>
                      </form>
                    )}
                    {c.status === "void_requested" && !ownVoidRequest && (
                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          const fields = new FormData(e.currentTarget);
                          void mutate(
                            url + "/" + c.id + "/events",
                            {
                              action: fields.get("action"),
                              reason: String(fields.get("reason") ?? "").trim(),
                              expectedVersion: c.version,
                            },
                            "Certificate void decision recorded.",
                          ).then((ok) => {
                            if (ok) (e.target as HTMLFormElement).reset();
                          });
                        }}
                      >
                        <label>
                          Void decision
                          <select
                            aria-label="Void decision"
                            name="action"
                            defaultValue="void"
                          >
                            <option value="void">Confirm void</option>
                            <option value="decline_void">Decline void</option>
                          </select>
                        </label>
                        <label>
                          Void review reason
                          <input
                            required
                            aria-label="Void review reason"
                            name="reason"
                            placeholder="Basis for void confirmation or refusal"
                          />
                        </label>
                        <button disabled={busy}>Record void decision</button>
                      </form>
                    )}
                  </article>
                );
              })}
            </div>
          )}
        </>
      )}
    </section>
  );
}
