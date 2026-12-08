"use client";
import { useEffect, useState } from "react";
import type { Request } from "./rfqs";

type CurrencyProfitability = {
  currency: string;
  estimateRevision: number | null;
  estimateTotal: string | null;
  budgetRevision: number | null;
  budgetTotal: string | null;
  committedCost: string;
  actualCost: string;
  certifiedContractorGross: string;
  certifiedContractorTax: string;
  matchedSupplierNet: string;
  matchedSupplierTax: string;
  clearedCashOutflows: string;
  billedRevenueNet: string;
  billedRevenueTax: string;
  billedRevenueGross: string;
  collectedCash: string;
  forecastRevision: number | null;
  forecastEac: string | null;
  forecastEtc: string | null;
  actualMargin: string;
  actualMarginPercent: string | null;
  cashMargin: string;
  forecastMargin: string | null;
  forecastMarginPercent: string | null;
  forecastBudgetVariance: string | null;
};
type Report = {
  asOf: string;
  basis: {
    earnedRevenueBasis: string;
    taxTreatment: string;
    actualCostBasis: string;
    forecastBasis: string;
  };
  currencies: CurrencyProfitability[];
};

export default function Profitability({
  project,
  request,
}: {
  project: string;
  request: Request;
}) {
  const url = `/v1/projects/${project}/profitability`;
  const [report, setReport] = useState<Report | null>(null);
  const [error, setError] = useState("");
  const [refresh, setRefresh] = useState(0);

  useEffect(() => {
    let live = true;
    setError("");
    request<Report>(url)
      .then((v) => {
        if (live) setReport(v);
      })
      .catch((e: Error) => {
        if (live) setError(e.message);
      });
    return () => {
      live = false;
    };
  }, [url, request, refresh]);

  return (
    <section className="panel boq" aria-label="Project profitability">
      <h2>Project profitability</h2>
      <button type="button" onClick={() => setRefresh((n) => n + 1)}>
        Refresh profitability
      </button>
      {error && <p role="alert">{error}</p>}
      {!error && !report && <p role="status">Loading profitability…</p>}
      {report && (
        <>
          <section aria-label="Accounting basis">
            <h3>Accounting & margin basis</h3>
            <dl>
              <div>
                <dt>Earned revenue</dt>
                <dd>{report.basis.earnedRevenueBasis}</dd>
              </div>
              <div>
                <dt>Tax segregation</dt>
                <dd>{report.basis.taxTreatment}</dd>
              </div>
              <div>
                <dt>Actual cost</dt>
                <dd>{report.basis.actualCostBasis}</dd>
              </div>
              <div>
                <dt>Forecast EAC</dt>
                <dd>{report.basis.forecastBasis}</dd>
              </div>
            </dl>
          </section>

          {!report.currencies.length ? (
            <p>No commercial or revenue records recorded yet.</p>
          ) : (
            report.currencies.map((row) => (
              <article
                key={row.currency}
                aria-label={`${row.currency} profitability`}
                className="report"
              >
                <h3>{row.currency} · Actual vs Forecast Margins</h3>
                <div
                  className="boq-ledger"
                  role="region"
                  aria-label={`Scroll ${row.currency} profitability metrics`}
                  tabIndex={0}
                >
                  <table aria-label={`${row.currency} profitability breakdown`}>
                    <tbody>
                      <tr>
                        <th scope="row">
                          Earned / Billed Revenue (Net of Tax)
                        </th>
                        <td>
                          {row.currency} {row.billedRevenueNet}
                        </td>
                        <th scope="row">Output Tax Billed (Separate)</th>
                        <td>
                          {row.currency} {row.billedRevenueTax}
                        </td>
                      </tr>
                      <tr>
                        <th scope="row">Actual Posted Cost (Cost Codes)</th>
                        <td>
                          {row.currency} {row.actualCost}
                        </td>
                        <th scope="row">Actual Gross Margin</th>
                        <td>
                          <strong>
                            {row.currency} {row.actualMargin}
                            {row.actualMarginPercent !== null &&
                              ` (${row.actualMarginPercent}%)`}
                          </strong>
                        </td>
                      </tr>
                      <tr>
                        <th scope="row">Collected Cash Receipts</th>
                        <td>
                          {row.currency} {row.collectedCash}
                        </td>
                        <th scope="row">Cleared Cash Outflows / Cash Margin</th>
                        <td>
                          {row.currency} {row.clearedCashOutflows} /{" "}
                          <strong>
                            {row.currency} {row.cashMargin}
                          </strong>
                        </td>
                      </tr>
                      <tr>
                        <th scope="row">Certified IPC Gross / Input Tax</th>
                        <td>
                          {row.currency} {row.certifiedContractorGross} /{" "}
                          {row.certifiedContractorTax}
                        </td>
                        <th scope="row">Matched Supplier Net / Input Tax</th>
                        <td>
                          {row.currency} {row.matchedSupplierNet} /{" "}
                          {row.matchedSupplierTax}
                        </td>
                      </tr>
                      <tr>
                        <th scope="row">Approved Estimate / Approved Budget</th>
                        <td>
                          {row.estimateTotal
                            ? `${row.currency} ${row.estimateTotal} (R${row.estimateRevision})`
                            : "None"}{" "}
                          /{" "}
                          {row.budgetTotal
                            ? `${row.currency} ${row.budgetTotal} (R${row.budgetRevision})`
                            : "None"}
                        </td>
                        <th scope="row">Committed Cost</th>
                        <td>
                          {row.currency} {row.committedCost}
                        </td>
                      </tr>
                      <tr>
                        <th scope="row">Approved Forecast EAC</th>
                        <td>
                          {row.forecastEac
                            ? `${row.currency} ${row.forecastEac} (R${row.forecastRevision})`
                            : "No approved forecast"}
                        </td>
                        <th scope="row">
                          Forecast Margin (Separate from Actual)
                        </th>
                        <td>
                          {row.forecastMargin !== null ? (
                            <strong>
                              {row.currency} {row.forecastMargin}
                              {row.forecastMarginPercent !== null &&
                                ` (${row.forecastMarginPercent}%)`}
                            </strong>
                          ) : (
                            "No approved forecast"
                          )}
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              </article>
            ))
          )}
        </>
      )}
    </section>
  );
}
