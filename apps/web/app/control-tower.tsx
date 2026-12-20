"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import type { Request } from "./rfqs";
import { toCents } from "../../../packages/contracts/money";
import MetricStrip from "./components/metric-strip";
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

function CashPosition({ row }: { row: CurrencyRow }) {
  const movements = [
    {
      label: "Cleared receipts",
      value: row.collectedCash,
      className: "receipts",
    },
    {
      label: "Cleared outflows",
      value: row.clearedOutflows,
      className: "outflows",
    },
  ];
  const peak = movements.reduce((max, item) => {
    const cents = toCents(item.value);
    return cents > max ? cents : max;
  }, 0n);
  return (
    <figure
      className="cash-position"
      aria-label={row.currency + " cash position"}
    >
      <figcaption>{row.currency} cash position</figcaption>
      {movements.map((item) => (
        <div key={item.label}>
          <div className="cash-label">
            <span>{item.label}</span>
            <strong>{item.value}</strong>
          </div>
          <div className="cash-track" aria-hidden="true">
            <span
              className={item.className}
              style={{
                width: (peak ? (toCents(item.value) * 100n) / peak : 0n) + "%",
              }}
            />
          </div>
        </div>
      ))}
    </figure>
  );
}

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
  filters: { currency: string };
  availableProjects: { id: string; name: string }[];
  kpiDictionary: KpiMeta[];
  currencyTotals: CurrencyRow[];
  projects: ProjectNode[];
  procurementAnalytics: ProcurementItem[];
  contractorAnalytics: ContractorItem[];
};

type DrillTab =
  | "Reports"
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
  const [result, setResult] = useState<{
    url: string;
    report: ControlTowerData | null;
    error: string;
  } | null>(null);
  const [projectOptions, setProjectOptions] = useState<{
    anchor: string;
    projects: ControlTowerData["availableProjects"];
  } | null>(null);
  const [exportError, setExportError] = useState("");
  const sequence = useRef(0);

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

  const url = base + queryString;
  // A filter edit changes the requested URL before the loading effect runs.
  // Never show (or offer an export for) totals from a different request.
  const current = result?.url === url ? result : null;
  const busy = !current;
  const data = current?.report;
  const error = current?.error || exportError;
  const options =
    projectOptions?.anchor === project ? projectOptions.projects : [];

  const load = useCallback(async () => {
    const id = ++sequence.current;
    setResult(null);
    setExportError("");
    try {
      const report = await request<ControlTowerData>(url);
      if (id !== sequence.current) return;
      setProjectOptions({
        anchor: project,
        projects: report.availableProjects,
      });
      setResult({ url, report, error: "" });
    } catch (e) {
      if (id !== sequence.current) return;
      setProjectOptions(null);
      setResult({ url, report: null, error: (e as Error).message });
    }
  }, [url, project, request]);

  useEffect(() => {
    void load();
    return () => {
      sequence.current++;
    };
  }, [load]);

  async function triggerExport(kind: "xlsx" | "pdf") {
    if (!data) return;
    const id = sequence.current;
    setExportError("");
    try {
      await downloadExport(
        `${base}/export.${kind}${queryString}`,
        `control-tower-report.${kind}`,
      );
    } catch (e) {
      if (id === sequence.current) setExportError((e as Error).message);
    }
  }

  return (
    <section
      className="panel boq safety-register tower"
      aria-label="Multi-project executive control tower"
    >
      <div className="tower-toolbar">
        <h2>Project health and costs</h2>
        <div className="tower-actions">
          <button
            type="button"
            aria-label="Refresh control tower"
            disabled={busy}
            onClick={() => void load()}
          >
            Refresh
          </button>
          {(["xlsx", "pdf"] as const).map((kind) => {
            const label = kind === "xlsx" ? "Excel" : "PDF";
            return (
              <button
                type="button"
                className="quiet"
                key={kind}
                aria-label={`Export Control Tower ${label} (.${kind})`}
                title={`Download ${label} report`}
                disabled={busy || !data}
                onClick={() => void triggerExport(kind)}
              >
                <svg
                  aria-hidden="true"
                  width="17"
                  height="17"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5" />
                </svg>
                {label}
              </button>
            );
          })}
        </div>
      </div>

      <div
        className="tower-filters"
        role="group"
        aria-label="Control tower filters"
      >
        <label>
          Project
          <select
            aria-label="Filter by project"
            value={filterProject}
            onChange={(e) => setFilterProject(e.target.value)}
          >
            <option value="">All projects</option>
            {filterProject && !options.some((p) => p.id === filterProject) && (
              <option value={filterProject}>
                Selected project unavailable
              </option>
            )}
            {options.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          Currency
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
          Health
          <select
            aria-label="Filter by health"
            value={filterHealth}
            onChange={(e) => setFilterHealth(e.target.value)}
          >
            <option value="all">All statuses</option>
            <option value="healthy">Healthy</option>
            <option value="watch">Watch</option>
            <option value="critical">Critical</option>
          </select>
        </label>
        <label>
          From date
          <input
            aria-label="Transaction from date"
            type="date"
            value={filterFrom}
            onChange={(e) => setFilterFrom(e.target.value)}
          />
        </label>
        <label>
          To date
          <input
            aria-label="Transaction to date"
            type="date"
            value={filterTo}
            onChange={(e) => setFilterTo(e.target.value)}
          />
        </label>
      </div>

      <div className="tower-status">
        {busy ? (
          <span role="status">Updating results for these filters…</span>
        ) : data ? (
          <span role="note">
            {data.projects.length}{" "}
            {data.projects.length === 1 ? "project" : "projects"} ·{" "}
            {data.filters.currency === "all"
              ? "All currencies"
              : data.filters.currency}{" "}
            · Updated{" "}
            <time dateTime={data.asOf}>
              {new Date(data.asOf).toLocaleString()}
            </time>
          </span>
        ) : null}
        {queryString && (
          <button
            type="button"
            className="quiet"
            onClick={() => {
              setFilterProject("");
              setFilterCurrency("all");
              setFilterHealth("all");
              setFilterFrom("");
              setFilterTo("");
            }}
          >
            Clear filters
          </button>
        )}
      </div>

      {error && <p role="alert">{error}</p>}

      {data && (
        <>
          {data.currencyTotals.map((row) => (
            <MetricStrip
              key={row.currency}
              label={row.currency + " financial indicators"}
              items={[
                {
                  label: "Budget variance",
                  value: row.budgetVariance ?? "Unavailable",
                  detail: row.currency,
                },
                {
                  label: "Committed cost",
                  value: row.committedCost,
                  detail: row.currency,
                },
                {
                  label: "Actual cost",
                  value: row.actualCost,
                  detail: row.currency,
                },
                {
                  label: "Net cash flow",
                  value: row.netCashFlow,
                  detail: row.currency,
                },
              ]}
            />
          ))}
          <div className="tower-panels">
            <section>
              {data.currencyTotals.map((row) => (
                <CashPosition key={row.currency} row={row} />
              ))}
              <h3>Portfolio health</h3>
              {(["healthy", "watch", "critical"] as const).map((status) => {
                const count = data.projects.filter(
                  (p) => p.healthStatus === status,
                ).length;
                return (
                  <div className="health-row" key={status} data-health={status}>
                    <span>{status}</span>
                    <meter
                      aria-label={status + " projects"}
                      min={0}
                      max={data.projects.length || 1}
                      value={count}
                    />
                    <b>{count}</b>
                  </div>
                );
              })}
            </section>
            <section>
              <h3>Field report queue</h3>
              {data.projects.some((p) => p.reportsPending > 0) ? (
                data.projects
                  .filter((p) => p.reportsPending > 0)
                  .map((p) => (
                    <div key={p.id} className="queue-row">
                      <div>
                        <strong>{p.name}</strong>
                        <small>{p.reportsPending} awaiting review</small>
                      </div>
                      <button
                        className="btn-3d-glass"
                        onClick={() => openProjectTab(p.id, "Reports")}
                      >
                        Review reports
                      </button>
                    </div>
                  ))
              ) : (
                <p>No field reports await review in this selection.</p>
              )}
            </section>
          </div>
        </>
      )}
      {data && (
        <>
          <h3>Totals by currency</h3>
          {!data.currencyTotals.length ? (
            <p>No financial records match these filters.</p>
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
