"use client";
import { useEffect, useState } from "react";
import type { Request } from "./rfqs";

type StageRow = {
  currency: string;
  boqRevision: number | null;
  boqTotal: string;
  estimateRevision: number | null;
  estimateTotal: string;
  budgetRevision: number | null;
  budgetTotal: string;
  workOrdersOriginal: string;
  workOrdersEffective: string;
  purchaseOrdersTotal: string;
  totalCommitments: string;
  approvedMeasurementsBoqValue: string;
  acceptedBillsGross: string;
  certifiedIpcGross: string;
  certifiedIpcTax: string;
  certifiedIpcRecoveries: string;
  certifiedIpcWithheld: string;
  certifiedIpcNet: string;
  contractorPendingPaid: string;
  contractorClearedPaid: string;
  retentionWithheld: string;
  retentionReleased: string;
  retentionClearedPaid: string;
  matchedSupplierInvoices: string;
  supplierClearedPaid: string;
  supplierOutstanding: string;
  postedExpenditureTotal: string;
  postedExpenditureFromBills: string;
  postedExpenditureFromInvoices: string;
  postedDirectExpenditure: string;
  clearedDirectExpenditure: string;
  receivableGross: string;
  customerReceiptsCleared: string;
  receivableOutstanding: string;
  netProjectCash: string;
};
type Discrepancy = {
  category: string;
  message: string;
  reference: string;
  currency: string;
  amount: string;
};
type Report = {
  asOf: string;
  stages: StageRow[];
  discrepancies: Discrepancy[];
};

export default function FinancialReconciliation({
  project,
  request,
}: {
  project: string;
  request: Request;
}) {
  const url = `/v1/projects/${project}/financial-reconciliation`;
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
    <section className="panel boq" aria-label="Financial reconciliation">
      <h2>Project financial reconciliation</h2>
      <button type="button" onClick={() => setRefresh((n) => n + 1)}>
        Refresh reconciliation
      </button>
      {error && <p role="alert">{error}</p>}
      {!error && !report && <p role="status">Loading reconciliation…</p>}
      {report && (
        <>
          <h3>End-to-end commercial chain</h3>
          {!report.stages.length ? (
            <p>No commercial ledger activity recorded yet.</p>
          ) : (
            <div
              className="boq-ledger"
              role="region"
              aria-label="Scroll financial reconciliation"
              tabIndex={0}
            >
              <table aria-label="Financial reconciliation by currency">
                <thead>
                  <tr>
                    <th>Currency</th>
                    <th>BOQ</th>
                    <th>Estimate</th>
                    <th>Budget</th>
                    <th>Commitments (WO+PO)</th>
                    <th>Approved Measurements</th>
                    <th>Accepted RA Bills</th>
                    <th>Certified IPC Net</th>
                    <th>Contractor Cleared</th>
                    <th>Retention Held / Paid</th>
                    <th>Matched Supplier Inv</th>
                    <th>Supplier Cleared</th>
                    <th>Posted Accruals (Direct)</th>
                    <th>Cleared Direct Payments</th>
                    <th>Customer Invoiced</th>
                    <th>Customer Receipts</th>
                    <th>Net Project Cash</th>
                  </tr>
                </thead>
                <tbody>
                  {report.stages.map((s) => (
                    <tr key={s.currency}>
                      <th scope="row">{s.currency}</th>
                      <td>
                        {s.boqTotal}
                        {s.boqRevision ? ` (R${s.boqRevision})` : ""}
                      </td>
                      <td>
                        {s.estimateTotal}
                        {s.estimateRevision ? ` (R${s.estimateRevision})` : ""}
                      </td>
                      <td>
                        {s.budgetTotal}
                        {s.budgetRevision ? ` (R${s.budgetRevision})` : ""}
                      </td>
                      <td>{s.totalCommitments}</td>
                      <td>{s.approvedMeasurementsBoqValue}</td>
                      <td>{s.acceptedBillsGross}</td>
                      <td>{s.certifiedIpcNet}</td>
                      <td>{s.contractorClearedPaid}</td>
                      <td>
                        {s.retentionWithheld} / {s.retentionClearedPaid}
                      </td>
                      <td>{s.matchedSupplierInvoices}</td>
                      <td>{s.supplierClearedPaid}</td>
                      <td>
                        {s.postedExpenditureTotal} ({s.postedDirectExpenditure})
                      </td>
                      <td>{s.clearedDirectExpenditure}</td>
                      <td>{s.receivableGross}</td>
                      <td>{s.customerReceiptsCleared}</td>
                      <td>
                        <strong>{s.netProjectCash}</strong>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <h3>Reconciliation exceptions & open items</h3>
          {!report.discrepancies.length ? (
            <p>
              No unposted, uncertified, or unpaid reconciliation exceptions.
            </p>
          ) : (
            <div
              className="boq-ledger"
              role="region"
              aria-label="Scroll reconciliation discrepancies"
              tabIndex={0}
            >
              <table aria-label="Reconciliation exceptions">
                <thead>
                  <tr>
                    <th>Category</th>
                    <th>Reference</th>
                    <th>Currency</th>
                    <th>Amount</th>
                    <th>Finding</th>
                  </tr>
                </thead>
                <tbody>
                  {report.discrepancies.map((d, idx) => (
                    <tr key={`${d.category}-${d.reference}-${idx}`}>
                      <th scope="row">{d.category}</th>
                      <td>{d.reference}</td>
                      <td>{d.currency}</td>
                      <td>{d.amount}</td>
                      <td>{d.message}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </section>
  );
}
