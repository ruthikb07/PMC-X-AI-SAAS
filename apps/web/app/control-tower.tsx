"use client";
import { useCallback, useEffect, useState } from "react";
import type { Request } from "./rfqs";
import { downloadExport } from "./export-download";

type KpiMeta = {
  key: string;
  label: string;
  formula: string;
  dateBasis: string;
  sourceRecords: string;
  correctionRule: string;
  missingDataRule: string;
};

type CurrencyRow = {
  currency: string;
  budgetTotal: string | null;
  committedCost: string;
  actualCost: string;
  budgetVariance: string | null;
  forecastEac: string | null;
  forecastEtc: string | null;
  forecastVariance: string | null;
  billedRevenueNet: string;
  collectedCash: string;
  clearedOutflows: string;
  netCashFlow: string;
  actualMargin: string;
  forecastMargin: string | null;
  poCommitted: string;
  supplierOutstanding: string;
};

type ProjectCurrencyDetail = CurrencyRow & {
  estimateRevision: number | null;
  estimateTotal: string | null;
  budgetRevision: number | null;
  forecastRevision: number | null;
  hasApprovedForecast: boolean;
  missingForecastReason: string | null;
};

type ProjectNode = {
  id: string;
  name: string;
  healthStatus: "healthy" | "watch" | "critical";
  healthReasons: string[];
  tasksTotal: number;
  overdueTasks: number;
  reportsPending: number;
  inspectionsOpen: number;
  ncrsOpen: number;
  defectsOpen: number;
  incidentsOpen: number;
  activePermits: number;
  openRfis: number;
  shortages: number;
  pastDueDisbursements: number;
  activityCount: number;
  baselineVersion: number | null;
  baselineFinish: string | null;
  forecastFinish: string | null;
  finishVarianceDays: number | null;
  currencies: ProjectCurrencyDetail[];
};

type ProcurementItem = {
  projectId: string;
  projectName: string;
  currency: string;
  requisitionCount: number;
  issuedPoCount: number;
  poCommitted: string;
  matchedInvoiceTotal: string;
  supplierOutstanding: string;
  onTimeLines: number;
  lateLines: number;
  overdueLines: number;
  onTimePercent: string | null;
  reorderAlerts: number;
};

type ContractorItem = {
  projectId: string;
  projectName: string;
  contractorId: string;
  code: string;
  name: string;
  trade: string;
  currency: string;
  effectiveOrderValue: string;
  approvedVariationsCount: number;
  reversedBillsCount: number;
  certifiedNetPayable: string;
  clearedPaid: string;
  tasksOverdue: number;
  ncrOpen: number;
  defectsTotal: number;
  scheduleScore: string | null;
  qualityScore: string | null;
  commercialScore: string | null;
  compositeScore: string | null;
};

type ControlTowerData = {
  asOf: string;
  companyName: string;
  filtersSummary: string;
  availableProjects: { id: string; name: string }[];
  kpiDictionary: KpiMeta[];
  currencyTotals: CurrencyRow[];
  projects: ProjectNode[];
  procurementAnalytics: ProcurementItem[];
  contractorAnalytics: ContractorItem[];
};

type DrillTab =
  | "Budgets"
  | "Cost forecasts"
  | "Profitability"
  | "Schedule"
  | "Purchase orders"
  | "Contractor performance"
  | "Inspections"
  | "Cash flow";

export default function ControlTower({
  project,
  request,
  openProjectTab,
}: {
  project: string;
  request: Request;
  openProjectTab: (projectId: string, tab: DrillTab) => void;
}) {
  const [filterProject, setFilterProject] = useState("");
  const [filterCurrency, setFilterCurrency] = useState("all");
  const [filterHealth, setFilterHealth] = useState("all");
  const [filterFrom, setFilterFrom] = useState("");
  const [filterTo, setFilterTo] = useState("");
  const [data, setData] = useState<ControlTowerData | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const queryString = (() => {
    const params = new URLSearchParams();
    if (filterProject) params.set("projectId", filterProject);
    if (filterCurrency !== "all") params.set("currency", filterCurrency);
    if (filterHealth !== "all") params.set("healthStatus", filterHealth);
    if (filterFrom) params.set("from", filterFrom);
    if (filterTo) params.set("to", filterTo);
    const s = params.toString();
    return s ? `?${s}` : "";
  })();

  const base = `/v1/projects/${project}/control-tower`;

  const load = useCallback(async () => {
    setBusy(true);
    setError("");
    try {
      const res = await request<ControlTowerData>(base + queryString);
      setData(res);
    } catch (e) {
      setData(null);
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }, [base, queryString, request]);

  useEffect(() => {
    void load();
  }, [load]);

  async function triggerExport(kind: "xlsx" | "pdf") {
    setError("");
    try {
      await downloadExport(
        `${base}/export.${kind}${queryString}`,
        `control-tower-report.${kind}`,
      );
    } catch (e) {
      setError((e as Error).message);
    }
  }

  return (
    <section
      className="panel boq safety-register"
      aria-label="Multi-project executive control tower"
    >
      <div className="section-head">
        <h2>Executive Control Tower &amp; Analytics</h2>
        <div className="record-actions">
          <button type="button" disabled={busy} onClick={() => void load()}>
            Refresh control tower
          </button>
          <button
            type="button"
            disabled={busy || !data}
            onClick={() => void triggerExport("xlsx")}
          >
            Export Control Tower Excel (.xlsx)
          </button>
          <button
            type="button"
            disabled={busy || !data}
            onClick={() => void triggerExport("pdf")}
          >
            Export Control Tower PDF (.pdf)
          </button>
        </div>
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          void load();
        }}
        aria-label="Control tower filters"
      >
        <label>
          Filter by project
          <select
            aria-label="Filter by project"
            value={filterProject}
            onChange={(e) => setFilterProject(e.target.value)}
          >
            <option value="">All authorized projects</option>
            {(data?.availableProjects ?? []).map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          Filter by currency
          <select
            aria-label="Filter by currency"
            value={filterCurrency}
            onChange={(e) => setFilterCurrency(e.target.value)}
          >
            <option value="all">All currencies</option>
            {["INR", "USD", "EUR", "GBP", "AED"].map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </label>
        <label>
          Filter by health
          <select
            aria-label="Filter by health"
            value={filterHealth}
            onChange={(e) => setFilterHealth(e.target.value)}
          >
            <option value="all">All health statuses</option>
            <option value="healthy">Healthy</option>
            <option value="watch">Watch</option>
            <option value="critical">Critical</option>
          </select>
        </label>
        <label>
          Transaction from date
          <input
            aria-label="Transaction from date"
            type="date"
            value={filterFrom}
            onChange={(e) => setFilterFrom(e.target.value)}
          />
        </label>
        <label>
          Transaction to date
          <input
            aria-label="Transaction to date"
            type="date"
            value={filterTo}
            onChange={(e) => setFilterTo(e.target.value)}
          />
        </label>
        <button type="submit" disabled={busy}>
          Apply filters
        </button>
      </form>

      {error && <p role="alert">{error}</p>}
      {!data && !error && <p role="status">Loading control tower metrics…</p>}

      {data && (
        <>
          <p role="note">
            Scope: {data.filtersSummary} · As of{" "}
            {new Date(data.asOf).toLocaleString()}
          </p>

          <h3>Per-Currency Executive &amp; Financial Forecast Rollup</h3>
          {!data.currencyTotals.length ? (
            <p>No financial data matches the selected filter criteria.</p>
          ) : (
            <div style={{ overflowX: "auto" }}>
              <table aria-label="Control tower currency totals">
                <thead>
                  <tr>
                    <th>Currency</th>
                    <th>Budget</th>
                    <th>Committed</th>
                    <th>Actual Cost</th>
                    <th>Budget Var</th>
                    <th>Forecast EAC</th>
                    <th>Forecast Var</th>
                    <th>Earned Net</th>
                    <th>Actual Margin</th>
                    <th>Forecast Margin</th>
                    <th>Net Cash</th>
                  </tr>
                </thead>
                <tbody>
                  {data.currencyTotals.map((cur) => (
                    <tr key={cur.currency}>
                      <td>{cur.currency}</td>
                      <td>{cur.budgetTotal ?? "Unavailable"}</td>
                      <td>{cur.committedCost}</td>
                      <td>{cur.actualCost}</td>
                      <td>{cur.budgetVariance ?? "Unavailable"}</td>
                      <td>{cur.forecastEac ?? "Missing"}</td>
                      <td>{cur.forecastVariance ?? "N/A"}</td>
                      <td>{cur.billedRevenueNet}</td>
                      <td>{cur.actualMargin}</td>
                      <td>{cur.forecastMargin ?? "Missing"}</td>
                      <td>{cur.netCashFlow}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <h3>
            Portfolio Health, Schedule Variance &amp; Forecast Drill-Downs
          </h3>
          {!data.projects.length && (
            <p>No authorized projects match filters.</p>
          )}
          {data.projects.map((p) => (
            <article
              key={p.id}
              className="safety-entry"
              aria-label={"Control tower project " + p.name}
            >
              <h4>
                {p.name} · Health: {p.healthStatus.toUpperCase()}
              </h4>
              <p>
                {p.healthReasons.length
                  ? `Health triggers: ${p.healthReasons.join("; ")}`
                  : "All monitored schedule, budget, safety and stock checks clear."}
              </p>
              <p>
                Operational: Tasks {p.tasksTotal} ({p.overdueTasks} overdue) ·
                Pending reports {p.reportsPending} · Open inspections{" "}
                {p.inspectionsOpen} · Open NCRs {p.ncrsOpen} · Open defects{" "}
                {p.defectsOpen} · Incidents {p.incidentsOpen} · Stock alerts{" "}
                {p.shortages}
              </p>
              <p>
                Schedule:{" "}
                {p.baselineFinish
                  ? `Baseline v${p.baselineVersion} (${p.baselineFinish})`
                  : "No baseline"}{" "}
                ·{" "}
                {p.forecastFinish
                  ? `CPM forecast (${p.forecastFinish})`
                  : "No forecast"}{" "}
                · Variance:{" "}
                {p.finishVarianceDays === null
                  ? "Unavailable"
                  : `${p.finishVarianceDays} calendar days`}
              </p>
              {p.currencies.map((c) => (
                <p key={c.currency}>
                  <strong>{c.currency}</strong>: Budget{" "}
                  {c.budgetTotal ?? "Unavailable"} · Actual {c.actualCost} (Var{" "}
                  {c.budgetVariance ?? "Unavailable"}) · Forecast EAC{" "}
                  {c.forecastEac ?? c.missingForecastReason} · Earned Net{" "}
                  {c.billedRevenueNet} · Actual Margin {c.actualMargin} ·
                  Forecast Margin {c.forecastMargin ?? "Unavailable"} · Net Cash{" "}
                  {c.netCashFlow}
                </p>
              ))}
              <div className="record-actions">
                <button
                  type="button"
                  onClick={() => openProjectTab(p.id, "Cost forecasts")}
                >
                  Open {p.name} forecasts
                </button>
                <button
                  type="button"
                  onClick={() => openProjectTab(p.id, "Profitability")}
                >
                  Open {p.name} profitability
                </button>
                <button
                  type="button"
                  onClick={() => openProjectTab(p.id, "Schedule")}
                >
                  Open {p.name} schedule
                </button>
                <button
                  type="button"
                  onClick={() => openProjectTab(p.id, "Cash flow")}
                >
                  Open {p.name} cash flow
                </button>
              </div>
            </article>
          ))}

          <h3>Procurement Analytics</h3>
          {!data.procurementAnalytics.length ? (
            <p>No procurement records match active filters.</p>
          ) : (
            <div style={{ overflowX: "auto" }}>
              <table aria-label="Control tower procurement analytics">
                <thead>
                  <tr>
                    <th>Project</th>
                    <th>Currency</th>
                    <th>Requisitions</th>
                    <th>Issued POs</th>
                    <th>PO Committed</th>
                    <th>Supplier Matched</th>
                    <th>Supplier Outstanding</th>
                    <th>On-Time Lines</th>
                    <th>Late Lines</th>
                    <th>Overdue Lines</th>
                    <th>On-Time %</th>
                    <th>Stock Alerts</th>
                  </tr>
                </thead>
                <tbody>
                  {data.procurementAnalytics.map((row) => (
                    <tr key={row.projectId + "-" + row.currency}>
                      <td>{row.projectName}</td>
                      <td>{row.currency}</td>
                      <td>{row.requisitionCount}</td>
                      <td>{row.issuedPoCount}</td>
                      <td>{row.poCommitted}</td>
                      <td>{row.matchedInvoiceTotal}</td>
                      <td>{row.supplierOutstanding}</td>
                      <td>{row.onTimeLines}</td>
                      <td>{row.lateLines}</td>
                      <td>{row.overdueLines}</td>
                      <td>{row.onTimePercent ?? "N/A"}</td>
                      <td>{row.reorderAlerts}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <h3>Contractor Performance Analytics</h3>
          {!data.contractorAnalytics.length ? (
            <p>No contractor performance records match active filters.</p>
          ) : (
            <div style={{ overflowX: "auto" }}>
              <table aria-label="Control tower contractor performance">
                <thead>
                  <tr>
                    <th>Project</th>
                    <th>Code</th>
                    <th>Contractor</th>
                    <th>Currency</th>
                    <th>Effective order (current)</th>
                    <th>Cleared paid (current)</th>
                    <th>Overdue Tasks</th>
                    <th>Open NCRs</th>
                    <th>Composite Score</th>
                  </tr>
                </thead>
                <tbody>
                  {data.contractorAnalytics.map((c) => (
                    <tr
                      key={
                        c.projectId + "-" + c.contractorId + "-" + c.currency
                      }
                    >
                      <td>{c.projectName}</td>
                      <td>{c.code}</td>
                      <td>{c.name}</td>
                      <td>{c.currency}</td>
                      <td>{c.effectiveOrderValue}</td>
                      <td>{c.clearedPaid}</td>
                      <td>{c.tasksOverdue}</td>
                      <td>{c.ncrOpen}</td>
                      <td>{c.compositeScore ?? "Insufficient evidence"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <details className="safety-entry">
            <summary>KPI Formula Dictionary &amp; Governance Rules</summary>
            {data.kpiDictionary.map((k) => (
              <p key={k.key}>
                <strong>{k.label}</strong>
                <br />
                Formula: {k.formula}
                <br />
                Date basis: {k.dateBasis} · Sources: {k.sourceRecords}
                <br />
                Corrections: {k.correctionRule} · Missing data:{" "}
                {k.missingDataRule}
              </p>
            ))}
          </details>
        </>
      )}
    </section>
  );
}
