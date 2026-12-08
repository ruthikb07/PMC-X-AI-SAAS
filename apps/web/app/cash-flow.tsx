"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import type { Request } from "./rfqs";

type Period = {
  month: string;
  currency: string;
  committed: string;
  certified: string;
  scheduled: string;
  cleared: string;
  supplierCleared: string;
  retentionCleared: string;
  directExpenditure: string;
  totalClearedOutflows: string;
  received: string;
  expectedCollections: string;
  netCleared: string;
};
type Totals = Omit<Period, "month"> & {
  budget: string | null;
  budgetRevision: number | null;
  outstanding: string;
  unscheduled: string;
  supplierPayable: string;
  supplierScheduled: string;
  supplierOutstanding: string;
  retentionPayable: string;
  retentionScheduled: string;
  retentionOutstanding: string;
  directOutstanding: string;
  totalOutstandingPayables: string;
};

const sourceLabels = {
  budget: "Approved budget",
  work_order: "Issued work order",
  variation: "Approved variation",
  purchase_delivery: "Purchase delivery",
  purchase_charges: "Purchase charges",
  certificate: "Certified payable",
  scheduled_tranche: "Scheduled payment",
  cleared_tranche: "Cleared payment",
  supplier_invoice: "Matched supplier invoice",
  scheduled_supplier_payment: "Scheduled supplier payment",
  cleared_supplier_payment: "Cleared supplier payment",
  undated_supplier_payable: "Supplier payable without due date",
  retention_release: "Approved retention release",
  scheduled_retention_payout: "Scheduled retention payout",
  cleared_retention_payout: "Cleared retention payout",
  undated_retention_payout: "Retention release without due date",
  direct_expenditure: "Cleared direct expense payment",
  undated_direct_payable: "Outstanding direct expense",
  expected_collection: "Outstanding customer invoice",
  customer_receipt: "Cleared customer receipt",
  undated_payable: "Payable without a due date",
};
type Source = {
  kind: keyof typeof sourceLabels;
  id: string;
  reference: string;
  currency: string;
  amount: string;
  date: string | null;
  document: string | null;
  documentRevision: number | null;
};
type Report = {
  asOf: string;
  currencies: Totals[];
  periods: Period[];
  sources: Source[];
};

function ProjectTotals({ row }: { row: Totals }) {
  const amounts = [
    ["Approved budget", row.budget],
    ["Committed", row.committed],
    ["Certified payable", row.certified],
    ["Cleared payments", row.cleared],
    ["Matched supplier payable", row.supplierPayable],
    ["Cleared supplier payments", row.supplierCleared],
    ["Approved retention payable", row.retentionPayable],
    ["Cleared retention payouts", row.retentionCleared],
    ["Cleared direct expense payments", row.directExpenditure],
    ["Outstanding direct expenses", row.directOutstanding],
    ["Total cleared outflows", row.totalClearedOutflows],
    ["Cleared customer receipts", row.received],
    ["Net cleared cash", row.netCleared],
    ["Outstanding customer invoices", row.expectedCollections],
    ["Outstanding payable", row.outstanding],
    ["Outstanding supplier payable", row.supplierOutstanding],
    ["Outstanding retention payout", row.retentionOutstanding],
    ["Total outstanding payables", row.totalOutstandingPayables],
    ["Scheduled against outstanding", row.scheduled],
    ["Outstanding without due dates", row.unscheduled],
  ] as const;
  return (
    <article
      aria-label={row.currency + " project totals"}
      className="cash-flow-totals"
    >
      <h4>{row.currency}</h4>
      <dl>
        {amounts.map(([label, amount]) => (
          <div key={label}>
            <dt>
              {label}
              {label === "Approved budget" &&
                row.budgetRevision != null &&
                " · R" + row.budgetRevision}
            </dt>
            <dd>
              {amount === null
                ? "No approved budget"
                : row.currency + " " + amount}
            </dd>
          </div>
        ))}
      </dl>
    </article>
  );
}

export default function CashFlow({
  project,
  request,
}: {
  project: string;
  request: Request;
}) {
  const base = "/v1/projects/" + project;
  const [currency, setCurrency] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [query, setQuery] = useState("");
  const [refresh, setRefresh] = useState(0);
  const [report, setReport] = useState<Report | null>(null);
  const [error, setError] = useState("");
  const [period, setPeriod] = useState<Pick<
    Period,
    "month" | "currency"
  > | null>(null);
  const details = useRef<HTMLDetailsElement>(null);

  useEffect(() => {
    let current = true;
    setReport(null);
    setError("");
    setPeriod(null);
    request<Report>(base + "/cash-flow" + (query ? "?" + query : ""))
      .then((result) => {
        if (current) setReport(result);
      })
      .catch((err: Error) => {
        if (current) setError(err.message);
      });
    return () => {
      current = false;
    };
  }, [base, request, query, refresh]);

  function apply(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const filters = new URLSearchParams();
    if (currency) filters.set("currency", currency);
    if (from) filters.set("from", from);
    if (to) filters.set("to", to);
    setQuery(filters.toString());
    setRefresh((n) => n + 1);
  }

  function showPeriod(row: Period) {
    setPeriod({ month: row.month, currency: row.currency });
    if (details.current) {
      details.current.open = true;
      details.current.querySelector("summary")?.focus();
    }
  }

  const sources = report?.sources.filter(
    (source) =>
      !period ||
      (source.kind !== "budget" &&
        source.currency === period.currency &&
        source.date?.slice(0, 7) === period.month),
  );
  return (
    <section className="panel boq cash-flow" aria-label="Project cash flow">
      <h2>Cash flow</h2>
      <form className="cash-flow-filters" onSubmit={apply}>
        <label>
          Cash flow currency
          <select
            aria-label="Cash flow currency"
            value={currency}
            onChange={(e) => setCurrency(e.target.value)}
          >
            <option value="">All currencies</option>
            {["AED", "EUR", "GBP", "INR", "USD"].map((code) => (
              <option key={code}>{code}</option>
            ))}
          </select>
        </label>
        <label>
          From month
          <input
            type="month"
            value={from}
            max={to || undefined}
            onChange={(e) => setFrom(e.target.value)}
          />
        </label>
        <label>
          Through month
          <input
            type="month"
            value={to}
            min={from || undefined}
            onChange={(e) => setTo(e.target.value)}
          />
        </label>
        <button type="submit">Apply filters</button>
      </form>
      <button type="button" onClick={() => setRefresh((n) => n + 1)}>
        Refresh cash flow
      </button>
      {error && <p role="alert">{error}</p>}
      {!error && !report && <p role="status">Loading cash flow…</p>}
      {report && (
        <>
          <section aria-label="Project totals">
            <h3>Project totals</h3>
            <p>
              Balances through {new Date(report.asOf).toLocaleString()}. Month
              filters apply to the ledger below.
            </p>
            {report.currencies.length ? (
              report.currencies.map((row) => (
                <ProjectTotals key={row.currency} row={row} />
              ))
            ) : (
              <p>No financial records for the selected currency.</p>
            )}
          </section>
          <section aria-label="Monthly reconciliation">
            <h3>Monthly reconciliation</h3>
            <p>
              Commitments use order issue, variation approval and planned
              delivery dates. Scheduled payments use recorded due dates. Cleared
              outflows include cleared contractor disbursements, cleared
              supplier payments, cleared retention payouts and cleared direct
              expense payments. Outstanding customer invoices use their due
              dates. Net cleared cash is customer receipts less total cleared
              outflows.
            </p>
            {report.periods.length ? (
              <div
                className="boq-ledger"
                role="region"
                aria-label="Scroll monthly cash flow"
                tabIndex={0}
              >
                <table aria-label="Monthly cash flow">
                  <thead>
                    <tr>
                      {[
                        "Month",
                        "Currency",
                        "Commitments",
                        "Certified payable",
                        "Scheduled payments",
                        "Cleared payments",
                        "Expected collections",
                        "Cleared receipts",
                        "Net cleared cash",
                        "Sources",
                      ].map((h) => (
                        <th key={h} scope="col">
                          {h}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {report.periods.map((row) => (
                      <tr key={row.month + row.currency}>
                        <th scope="row">{row.month}</th>
                        <td>{row.currency}</td>
                        <td>{row.committed}</td>
                        <td>{row.certified}</td>
                        <td>{row.scheduled}</td>
                        <td>{row.cleared}</td>
                        <td>{row.expectedCollections}</td>
                        <td>{row.received}</td>
                        <td>{row.netCleared}</td>
                        <td>
                          <button
                            type="button"
                            aria-label={
                              "Show sources for " +
                              row.month +
                              " " +
                              row.currency
                            }
                            onClick={() => showPeriod(row)}
                          >
                            Sources
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p>No dated financial activity in this period.</p>
            )}
          </section>
          <details className="boq-import" ref={details}>
            <summary>Cash flow sources</summary>
            {period && (
              <p>
                {period.month} · {period.currency}{" "}
                <button type="button" onClick={() => setPeriod(null)}>
                  Show all sources
                </button>
              </p>
            )}
            {sources?.length ? (
              <div
                className="boq-ledger"
                role="region"
                aria-label="Scroll cash flow sources"
                tabIndex={0}
              >
                <table aria-label="Cash flow source records">
                  <thead>
                    <tr>
                      {[
                        "Record",
                        "Reference",
                        "Date",
                        "Amount",
                        "Evidence",
                      ].map((h) => (
                        <th key={h} scope="col">
                          {h}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {sources.map((source, i) => (
                      <tr
                        key={[source.kind, source.id, source.date, i].join("/")}
                      >
                        <td>{sourceLabels[source.kind]}</td>
                        <th scope="row">{source.reference}</th>
                        <td>
                          {source.date ??
                            (source.kind === "budget"
                              ? "Project-wide"
                              : "Unscheduled")}
                        </td>
                        <td>
                          {source.currency} {source.amount}
                        </td>
                        <td>
                          {source.document &&
                          source.documentRevision != null ? (
                            <a
                              href={
                                base +
                                "/documents/" +
                                source.document +
                                "/" +
                                source.documentRevision
                              }
                              target="_blank"
                              rel="noreferrer"
                              aria-label={
                                source.reference +
                                " evidence revision " +
                                source.documentRevision
                              }
                            >
                              Revision {source.documentRevision}
                            </a>
                          ) : (
                            "—"
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p>No source records in this selection.</p>
            )}
          </details>
        </>
      )}
    </section>
  );
}
