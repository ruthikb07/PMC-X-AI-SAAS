"use client";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { downloadExport } from "./export-download";
import type { Request } from "./rfqs";

type Balance = {
  certificateId: string;
  orderId: string;
  orderReference: string;
  contractor: string;
  billId: string;
  billReference: string;
  certificateNumber: number;
  certificateReference: string;
  periodFrom: string;
  periodTo: string;
  currency: string;
  grossCertified: string;
  taxAmount: string;
  grossIncludingTax: string;
  totalRecoveries: string;
  withheldAmount: string;
  certifiedPayable: string;
  certificateStatus: string;
  pendingDisbursement: string;
  clearedPaid: string;
  activeDisbursed: string;
  outstandingPayable: string;
  settledOutstanding: string;
  pastDueInFlight: string;
};

type DisbursementEvent = {
  version: number;
  action: "clear" | "return" | "request_void" | "void" | "decline_void";
  settledOn: string | null;
  reason: string;
  actor: string;
  name: string;
  at: string;
};

type Disbursement = {
  id: string;
  certificateId: string;
  certificateReference: string;
  certificateNumber: number;
  orderReference: string;
  contractor: string;
  billReference: string;
  trancheNumber: number;
  disbursedOn: string;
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
  recordedAt: string;
  version: number;
  lastActor: string | null;
  status: "recorded" | "cleared" | "returned" | "void_requested" | "voided";
  settledOn: string | null;
  clearedByName: string | null;
  clearedAt: string | null;
  overdue: boolean;
  events: DisbursementEvent[];
};

type CurrencyReconciliation = {
  currency: string;
  uncertifiedBills: number;
  uncertifiedGross: string;
  certifiedCount: number;
  certifiedPayable: string;
  pendingDisbursement: string;
  clearedPaid: string;
  outstandingPayable: string;
  pastDueInFlight: string;
};

type Register = {
  viewer: string;
  documents: { id: string; revision: number; name: string }[];
  certificateBalances: Balance[];
  disbursements: Disbursement[];
  reconciliation: { byCurrency: CurrencyReconciliation[] };
};

const statuses: Record<Disbursement["status"], string> = {
  recorded: "Recorded (in-flight)",
  cleared: "Cleared",
  returned: "Returned",
  void_requested: "Void requested",
  voided: "Voided",
};

const eventLabels: Record<DisbursementEvent["action"], string> = {
  clear: "Cleared",
  return: "Returned",
  request_void: "Void requested",
  void: "Voided",
  decline_void: "Void declined",
};

const modes = [
  "NEFT",
  "RTGS",
  "IMPS",
  "UPI",
  "CHEQUE",
  "DD",
  "BANK_TRANSFER",
] as const;

export default function PaymentDisbursements({
  project,
  request,
}: {
  project: string;
  request: Request;
}) {
  const base = "/v1/projects/" + project;
  const url = base + "/payment-disbursements";
  const [register, setRegister] = useState<Register | null>(null);
  const [certificateId, setCertificateId] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const lock = useRef(false);
  const requestNumber = useRef(0);
  const retry = useRef<{ signature: string; operation: string } | null>(null);

  function pickPayable(balances: Balance[], current: string) {
    const eligible = balances.filter(
      (b) =>
        b.certificateStatus === "certified" &&
        /[1-9]/.test(b.outstandingPayable),
    );
    if (eligible.some((b) => b.certificateId === current)) return current;
    return eligible[0]?.certificateId ?? "";
  }

  useEffect(() => {
    const number = ++requestNumber.current;
    request<Register>(url)
      .then((result) => {
        if (requestNumber.current === number) {
          setRegister(result);
          setCertificateId((curr) =>
            pickPayable(result.certificateBalances, curr),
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
    setCertificateId((curr) => pickPayable(result.certificateBalances, curr));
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

  const payableCertificates =
    register?.certificateBalances.filter(
      (b) =>
        b.certificateStatus === "certified" &&
        /[1-9]/.test(b.outstandingPayable),
    ) ?? [];
  const selectedBalance =
    payableCertificates.find((b) => b.certificateId === certificateId) ?? null;

  return (
    <section className="panel boq">
      <div className="record-actions">
        <div>
          <h2>Payment tracking</h2>
          <p className="hint">
            Record partial or full bank/UTR disbursements against certified
            contractor payment certificates without mutating certified payable
            ledgers or duplicating recognized accrued expenditures.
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
          Refresh disbursements
        </button>
      </div>
      {error && <p role="alert">{error}</p>}
      {message && <p role="status">{message}</p>}

      {register && (
        <>
          <div className="cards">
            {!register.reconciliation.byCurrency.length ? (
              <article>
                <h3>Payable vs. paid reconciliation</h3>
                <p>No certified certificates or uncertified RA bills yet.</p>
              </article>
            ) : (
              register.reconciliation.byCurrency.map((row) => (
                <article key={row.currency}>
                  <h3>{row.currency} · Payable vs. paid reconciliation</h3>
                  <ul>
                    <li>
                      Uncertified accepted RA bills ({row.uncertifiedBills}) ·{" "}
                      {row.currency} {row.uncertifiedGross}
                    </li>
                    <li>
                      Certified payable ({row.certifiedCount} IPCs) ·{" "}
                      {row.currency} {row.certifiedPayable}
                    </li>
                    <li>
                      In-flight pending clearing · {row.currency}{" "}
                      {row.pendingDisbursement}
                      {/[1-9]/.test(row.pastDueInFlight)
                        ? " (Overdue in-flight: " +
                          row.currency +
                          " " +
                          row.pastDueInFlight +
                          ")"
                        : ""}
                    </li>
                    <li>
                      Cleared paid · {row.currency} {row.clearedPaid}
                    </li>
                    <li>
                      <strong>
                        Remaining unpaid balance · {row.currency}{" "}
                        {row.outstandingPayable}
                      </strong>
                    </li>
                  </ul>
                </article>
              ))
            )}
          </div>

          <div className="panel">
            <h3>Certified certificate balances</h3>
            {!register.certificateBalances.length ? (
              <p>No certified contractor payment certificates exist yet.</p>
            ) : (
              <div className="boq-ledger">
                <table aria-label="Certified certificate balances">
                  <thead>
                    <tr>
                      {[
                        "Certificate",
                        "Order",
                        "Contractor",
                        "Certified net",
                        "Pending",
                        "Cleared paid",
                        "Outstanding",
                        "IPC PDF",
                      ].map((h) => (
                        <th scope="col" key={h}>
                          {h}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {register.certificateBalances.map((b) => (
                      <tr key={b.certificateId}>
                        <th scope="row">
                          IPC #{b.certificateNumber} · {b.certificateReference}
                        </th>
                        <td>{b.orderReference}</td>
                        <td>{b.contractor}</td>
                        <td>
                          {b.currency} {b.certifiedPayable}
                        </td>
                        <td>
                          {b.currency} {b.pendingDisbursement}
                        </td>
                        <td>
                          {b.currency} {b.clearedPaid}
                        </td>
                        <td>
                          <strong>
                            {b.currency} {b.outstandingPayable}
                          </strong>
                        </td>
                        <td>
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
                                  b.certificateId +
                                  "/export.pdf",
                                b.certificateReference + ".pdf",
                              ).catch((err) =>
                                setError((err as Error).message),
                              );
                            }}
                          >
                            Download IPC PDF
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <div className="panel">
            <h3>Record payment disbursement tranche</h3>
            {!payableCertificates.length ? (
              <p>
                All certified payment certificates are settled or none have
                remaining payable balance.
              </p>
            ) : !register.documents.length ? (
              <p>
                Issue at least one supporting payment advice document revision
                before recording a disbursement.
              </p>
            ) : (
              <form
                onSubmit={(e: FormEvent<HTMLFormElement>) => {
                  e.preventDefault();
                  if (!selectedBalance) return;
                  const formEl = e.currentTarget;
                  const fields = new FormData(formEl);
                  const [document, rev] = String(
                    fields.get("document") ?? "",
                  ).split("/");
                  const dueRaw = String(fields.get("dueDate") ?? "").trim();
                  void mutate(
                    url,
                    {
                      certificate: selectedBalance.certificateId,
                      disbursedOn: String(fields.get("disbursedOn") ?? ""),
                      dueDate: dueRaw || null,
                      paymentMode: String(fields.get("paymentMode") ?? "NEFT"),
                      instrumentReference: String(
                        fields.get("instrumentReference") ?? "",
                      ).trim(),
                      amount: String(fields.get("amount") ?? "").trim(),
                      accountNote: String(
                        fields.get("accountNote") ?? "",
                      ).trim(),
                      document,
                      documentRevision: Number(rev),
                    },
                    "Payment disbursement tranche recorded.",
                  ).then((ok) => {
                    if (ok) formEl.reset();
                  });
                }}
              >
                <label>
                  Certified payment certificate
                  <select
                    aria-label="Certified payment certificate"
                    value={certificateId}
                    disabled={busy}
                    onChange={(e) => {
                      setCertificateId(e.target.value);
                      setError("");
                      setMessage("");
                    }}
                  >
                    {payableCertificates.map((b) => (
                      <option key={b.certificateId} value={b.certificateId}>
                        IPC #{b.certificateNumber} · {b.certificateReference} ·{" "}
                        {b.contractor} · Outstanding {b.currency}{" "}
                        {b.outstandingPayable}
                      </option>
                    ))}
                  </select>
                </label>
                {selectedBalance && (
                  <p className="hint">
                    {selectedBalance.orderReference} · Bill{" "}
                    {selectedBalance.billReference} · Certified payable{" "}
                    {selectedBalance.currency}{" "}
                    {selectedBalance.certifiedPayable} · Already pending/paid{" "}
                    {selectedBalance.currency} {selectedBalance.activeDisbursed}{" "}
                    · Remaining {selectedBalance.currency}{" "}
                    {selectedBalance.outstandingPayable}
                  </p>
                )}
                <label>
                  Disbursement date
                  <input
                    required
                    type="date"
                    aria-label="Disbursement date"
                    name="disbursedOn"
                  />
                </label>
                <label>
                  Scheduled due date
                  <input
                    type="date"
                    aria-label="Scheduled due date"
                    name="dueDate"
                  />
                </label>
                <label>
                  Payment mode
                  <select
                    required
                    aria-label="Payment mode"
                    name="paymentMode"
                    defaultValue="NEFT"
                  >
                    {modes.map((m) => (
                      <option key={m} value={m}>
                        {m}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Bank / UTR / Cheque reference
                  <input
                    required
                    aria-label="Bank / UTR / Cheque reference"
                    name="instrumentReference"
                    placeholder="UTR-HDFC-20261208-001"
                  />
                </label>
                <label>
                  Disbursement amount ({selectedBalance?.currency ?? ""})
                  <input
                    required
                    aria-label="Disbursement amount"
                    name="amount"
                    key={selectedBalance?.certificateId}
                    defaultValue={selectedBalance?.outstandingPayable ?? ""}
                  />
                </label>
                <label>
                  Account / Treasury note
                  <input
                    required
                    aria-label="Account / Treasury note"
                    name="accountNote"
                    placeholder="Escrow project account settlement batch"
                  />
                </label>
                <label>
                  Payment advice document
                  <select
                    required
                    aria-label="Payment advice document"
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
                <button disabled={busy}>Record disbursement tranche</button>
              </form>
            )}
          </div>

          <h3>Disbursement register</h3>
          {!register.disbursements.length ? (
            <p>No payment disbursements have been recorded on this project.</p>
          ) : (
            <div className="cards">
              {register.disbursements.map((d) => {
                const ownRecord = d.actor === register.viewer;
                const ownVoidRequest = d.lastActor === register.viewer;
                return (
                  <article key={d.id}>
                    <h4>
                      {d.instrumentReference} · {statuses[d.status]}
                    </h4>
                    <p>
                      {d.paymentMode} ·{" "}
                      <strong>
                        {d.currency} {d.amount}
                      </strong>{" "}
                      · Tranche #{d.trancheNumber} on {d.certificateReference} (
                      {d.contractor})
                    </p>
                    <p>
                      Disbursed {d.disbursedOn}
                      {d.dueDate ? " · Due " + d.dueDate : ""}
                      {d.overdue ? " · OVERDUE" : ""}
                      {d.settledOn ? " · Settled " + d.settledOn : ""} ·
                      Recorded by {d.preparer}
                      {d.clearedByName
                        ? " · Verified by " + d.clearedByName
                        : ""}
                    </p>
                    <p>{d.accountNote}</p>
                    <p>
                      <a
                        href={
                          base +
                          "/documents/" +
                          d.document +
                          "/" +
                          d.documentRevision
                        }
                        target="_blank"
                        rel="noreferrer"
                      >
                        {d.instrumentReference} payment advice
                      </a>{" "}
                      ({d.documentName} · R{d.documentRevision})
                    </p>
                    {d.events.length > 0 && (
                      <details>
                        <summary>
                          Disbursement history ({d.events.length})
                        </summary>
                        <ul>
                          {d.events.map((ev) => (
                            <li key={ev.version}>
                              {ev.version}. {eventLabels[ev.action]}
                              {ev.settledOn
                                ? " (" + ev.settledOn + ")"
                                : ""} · {ev.name} · {ev.reason}
                            </li>
                          ))}
                        </ul>
                      </details>
                    )}
                    {d.status === "recorded" && !ownRecord && (
                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          const fields = new FormData(e.currentTarget);
                          const action = String(
                            fields.get("action") ?? "clear",
                          );
                          const settled = String(
                            fields.get("settledOn") ?? "",
                          ).trim();
                          void mutate(
                            url + "/" + d.id + "/events",
                            {
                              action,
                              settledOn: action === "clear" ? settled : null,
                              reason: String(fields.get("reason") ?? "").trim(),
                              expectedVersion: d.version,
                            },
                            "Disbursement verification recorded.",
                          ).then((ok) => {
                            if (ok) (e.target as HTMLFormElement).reset();
                          });
                        }}
                      >
                        <label>
                          Settlement decision
                          <select
                            aria-label="Settlement decision"
                            name="action"
                            defaultValue="clear"
                          >
                            <option value="clear">Clear bank settlement</option>
                            <option value="return">
                              Return / mark bounced
                            </option>
                          </select>
                        </label>
                        <label>
                          Bank settlement date
                          <input
                            type="date"
                            aria-label="Bank settlement date"
                            name="settledOn"
                            defaultValue={d.disbursedOn}
                          />
                        </label>
                        <label>
                          Settlement reason
                          <input
                            required
                            aria-label="Settlement reason"
                            name="reason"
                            placeholder="Bank statement reconciliation reference"
                          />
                        </label>
                        <button disabled={busy}>
                          Record settlement decision
                        </button>
                      </form>
                    )}
                    {d.status === "cleared" && (
                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          const fields = new FormData(e.currentTarget);
                          void mutate(
                            url + "/" + d.id + "/events",
                            {
                              action: "request_void",
                              settledOn: null,
                              reason: String(fields.get("reason") ?? "").trim(),
                              expectedVersion: d.version,
                            },
                            "Disbursement void request recorded.",
                          ).then((ok) => {
                            if (ok) (e.target as HTMLFormElement).reset();
                          });
                        }}
                      >
                        <label>
                          Disbursement void reason
                          <input
                            required
                            aria-label="Disbursement void reason"
                            name="reason"
                            placeholder="Explain reversal or erroneous entry"
                          />
                        </label>
                        <button disabled={busy}>
                          Request disbursement void
                        </button>
                      </form>
                    )}
                    {d.status === "void_requested" && !ownVoidRequest && (
                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          const fields = new FormData(e.currentTarget);
                          void mutate(
                            url + "/" + d.id + "/events",
                            {
                              action: String(fields.get("action") ?? "void"),
                              settledOn: null,
                              reason: String(fields.get("reason") ?? "").trim(),
                              expectedVersion: d.version,
                            },
                            "Disbursement void decision recorded.",
                          ).then((ok) => {
                            if (ok) (e.target as HTMLFormElement).reset();
                          });
                        }}
                      >
                        <label>
                          Disbursement void decision
                          <select
                            aria-label="Disbursement void decision"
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
                        <button disabled={busy}>
                          Record disbursement void decision
                        </button>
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
