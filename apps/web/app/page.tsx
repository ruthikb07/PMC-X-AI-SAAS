"use client";
import Portfolio from "./portfolio";
import {
  useState,
  useEffect,
  useRef,
  type FormEvent,
  type ReactNode,
} from "react";
import Drawings from "./drawings";
import DocumentApprovals from "./document-approvals";
import WorkflowInbox from "./workflow-inbox";
import Boq from "./boq";
import CostCodes from "./cost-codes";
import ProjectBudgets from "./project-budgets";
import Expenditures from "./expenditures";
import CostForecasts from "./cost-forecasts";
import Receiving from "./receiving";
import StockDispatches from "./stock-dispatches";
import Reorder from "./reorder";
import DeliverySchedules, { type DeliveryFilter } from "./delivery-schedules";
import MaterialRisk from "./material-risk";
import FieldHistory from "./field-history";
import ProjectCalendars from "./project-calendars";
import ActivityNetwork from "./activity-network";
import Attendance from "./attendance";
import Productivity from "./productivity";
import Inspections from "./inspections";
import MaterialTests from "./material-tests";
import Nonconformances from "./nonconformances";
import CorrectiveActions from "./corrective-actions";
import SnagLists from "./snag-lists";
import Warranties from "./warranties";
import Certificates from "./certificates";
import HandoverChecklists from "./handover-checklists";
import SafetyObservations from "./safety-observations";
import Submittals from "./submittals";
import Transmittals from "./transmittals";
import Meetings from "./meetings";
import InformationRequests from "./information-requests";
import WorkPermits from "./work-permits";
import Incidents from "./incidents";
import Defects from "./defects";
import Equipment from "./equipment";
import Maintenance from "./maintenance";
import Rentals from "./rentals";
import SupplierInvoices from "./supplier-invoices";
import PurchaseOrders from "./purchase-orders";
import QuotationRequests from "./rfqs";
import ProjectDirectory from "./contractors";
import WorkOrders from "./work-orders";
import Variations from "./variations";
import ContractorBills from "./contractor-bills";
import Retention from "./retention";
import Materials from "./materials";
import Requisitions from "./requisitions";
import Measurements from "./measurements";
import type {
  Workspace,
  Overview,
  Named,
  Report,
} from "../../../packages/contracts/views";
type Fields = Record<string, string>;
async function request<T>(url: string, body?: unknown): Promise<T> {
  const res = await fetch(url, {
    method: body === undefined ? "GET" : "POST",
    headers: body === undefined ? {} : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
    cache: "no-store",
  });
  const data = await res.json();
  if (!res.ok)
    throw Object.assign(Error(data.message ?? "Request failed."), {
      status: res.status,
    });
  return data;
}
function Entry({
  title,
  children,
  submit,
  label,
}: {
  title?: string;
  children: ReactNode;
  submit: (v: Fields) => Promise<void>;
  label: string;
}) {
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  async function run(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    setBusy(true);
    setError("");
    try {
      await submit(Object.fromEntries(new FormData(form)) as Fields);
      form.reset();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <form onSubmit={run}>
      {title && <h3>{title}</h3>}
      {children}
      {error && <p role="alert">{error}</p>}
      <button disabled={busy}>{busy ? "Saving…" : label}</button>
    </form>
  );
}
function Field({
  name,
  label,
  type = "text",
  ...rest
}: {
  name: string;
  label: string;
  type?: string;
  minLength?: number;
  step?: string;
  min?: string;
}) {
  return (
    <label>
      {label}
      <input required name={name} type={type} {...rest} />
    </label>
  );
}
function Choice({
  name,
  label,
  items,
}: {
  name: string;
  label: string;
  items: Named[];
}) {
  return (
    <label>
      {label}
      <select aria-label={label} required name={name} defaultValue="">
        <option value="" disabled>
          Select {label.toLowerCase()}
        </option>
        {items.map((x) => (
          <option key={x.id} value={x.id}>
            {x.name}
          </option>
        ))}
      </select>
    </label>
  );
}
const tabs = [
  "Overview",
  "Reports",
  "Drawings",
  "Project setup",
  "Activity",
  "Commercial",
  "Cost codes",
  "Budgets",
  "Expenditure",
  "Cost forecasts",
  "Contractors",
  "Suppliers",
  "Enquiries",
  "Purchase orders",
  "Supplier invoices",
  "Work orders",
  "Variation orders",
  "Contractor bills",
  "Retention",
  "Measurements",
  "Materials",
  "Receiving",
  "Delivery schedule",
  "Calendars",
  "Schedule",
  "Attendance",
  "Inspections",
  "Material tests",
  "Non-conformances",
  "Corrective actions",
  "Snag lists",
  "Warranties",
  "Certificates",
  "Completion checks",
  "Safety observations",
  "Incident reports",
  "Work permits",
  "RFIs",
  "Submittals",
  "Workflow inbox",
  "Document approvals",
  "Transmittals",
  "Meetings",
  "Field defects",
  "Productivity",
  "Equipment",
  "Maintenance",
  "Rentals",
  "Stock",
  "Reorder levels",
  "Requisitions",
  "Company portfolio",
  "Material supply risk",
  "Project Time Machine",
] as const;
type Tab = (typeof tabs)[number];
const managerTabs = new Set<Tab>([
  "Project Time Machine",
  "Company portfolio",
  "Material supply risk",
  "Workflow inbox",
  "Document approvals",
  "Productivity",
  "Rentals",
  "Commercial",
  "Cost codes",
  "Budgets",
  "Expenditure",
  "Cost forecasts",
  "Contractors",
  "Suppliers",
  "Enquiries",
  "Purchase orders",
  "Supplier invoices",
  "Work orders",
  "Variation orders",
  "Contractor bills",
  "Retention",
]);
export default function Home() {
  const [ws, setWs] = useState<Workspace | null>(null),
    [project, setProject] = useState(""),
    [data, setData] = useState<Overview | null>(null);
  const [tab, setTab] = useState<Tab>("Overview"),
    [inboxCandidate, setInboxCandidate] = useState<string | null>(null),
    [defectSource, setDefectSource] = useState<{
      project: string;
      id: string;
    } | null>(null),
    [register, setRegister] = useState(false),
    [busy, setBusy] = useState(true),
    [error, setError] = useState(""),
    [code, setCode] = useState("");
  const generation = useRef(0),
    selected = useRef("");
  const [deliveryFilter, setDeliveryFilter] = useState<DeliveryFilter>("all");
  const [valuationOrder, setValuationOrder] = useState("");
  async function select(
    id: string,
    filter: DeliveryFilter = "all",
    order = "",
  ) {
    setValuationOrder(order);
    setDeliveryFilter(filter);
    const gen = ++generation.current;
    selected.current = id;
    setProject(id);
    setInboxCandidate(null);
    setData(null);
    setCode("");
    setError("");
    if (!id) return;
    try {
      const d = await request<Overview>("/v1/projects/" + id);
      if (gen === generation.current) {
        setData(d);
        if (d.role !== "manager")
          setTab((t) => (managerTabs.has(t) ? "Overview" : t));
      }
    } catch (e) {
      if (gen === generation.current) setError((e as Error).message);
    }
  }
  async function load(preferred?: string) {
    const w = await request<Workspace>("/v1/workspace");
    setWs(w);
    await select(
      preferred ??
        (w.projects.some((p) => p.id === selected.current)
          ? selected.current
          : w.projects[0]?.id) ??
        "",
    );
  }
  useEffect(() => {
    load()
      .catch((e) => {
        if (e.status !== 401) setError(e.message);
      })
      .finally(() => setBusy(false));
  }, []);
  const base = "/v1/projects/" + project;
  function accessError(id: string, e: unknown) {
    if (selected.current !== id) return;
    const status = (e as { status?: number }).status;
    if (status === 401 || status === 403 || status === 404) {
      ++generation.current;
      selected.current = "";
      setProject("");
      setData(null);
      setCode("");
      setTab("Overview");
      if (status === 401) setWs(null);
      else
        setWs(
          (previous) =>
            previous && {
              ...previous,
              projects: previous.projects.filter((p) => p.id !== id),
            },
        );
    }
    setError((e as Error).message);
  }
  async function refresh() {
    const id = project;
    try {
      const d = await request<Overview>(base);
      if (selected.current === id) setData(d);
    } catch (e) {
      accessError(id, e);
      throw e;
    }
  }
  async function post(path: string, body: unknown) {
    await request(base + path, body);
    await refresh();
  }
  useEffect(() => {
    if (!project) return;
    let active = true;
    const update = async () => {
      try {
        const d = await request<Overview>("/v1/projects/" + project);
        if (active && selected.current === project) setData(d);
      } catch (e) {
        if (active) accessError(project, e);
      }
    };
    const timer = setInterval(update, 30000);
    window.addEventListener("focus", update);
    return () => {
      active = false;
      clearInterval(timer);
      window.removeEventListener("focus", update);
    };
  }, [project]);
  const active = ws?.projects.find((p) => p.id === project);
  const manager = data?.role === "manager";
  const badge = (
    <div className="brand">
      <b aria-hidden="true">▰</b>Construction <strong>OS</strong>
    </div>
  );
  if (busy) return <main aria-live="polite">Opening workspace…</main>;
  if (!ws)
    return (
      <main className="entry">
        <section className="access">
          {badge}
          <p className="kicker">Field operations</p>
          <h1>{register ? "Create your account" : "Open your workspace"}</h1>
          <Entry
            key={String(register)}
            label={register ? "Create account" : "Sign in"}
            submit={async (v) => {
              await request(
                "/api/auth/" + (register ? "sign-up/email" : "sign-in/email"),
                v,
              );
              await load();
            }}
          >
            {register && <Field label="Full name" name="name" />}
            <Field label="Email" name="email" type="email" />
            <Field
              label="Password"
              name="password"
              type="password"
              minLength={register ? 12 : 1}
            />
          </Entry>
          <button className="quiet" onClick={() => setRegister(!register)}>
            {register ? "Already registered? Sign in" : "Create an account"}
          </button>
          {error && <p role="alert">{error}</p>}
        </section>
      </main>
    );
  const pending = data?.reports.filter((r) => r.status === "submitted") ?? [];
  function reportCard(r: Report) {
    return (
      <article className="report" key={r.id}>
        <div>
          <span className={"pill " + r.status}>{r.status}</span>
          <span className="date">{r.work_date}</span>
        </div>
        <h3>{r.task}</h3>
        <p>
          <strong>
            {Number(r.quantity)} {r.unit}
          </strong>{" "}
          · {r.notes}
        </p>
        <a
          href={base + "/reports/" + r.id + "/photo"}
          target="_blank"
          rel="noreferrer"
        >
          View photograph ↗
        </a>
        {r.reason && <p>Review note · {r.reason}</p>}
        {manager && r.status === "submitted" && (
          <Entry
            label="Record decision"
            submit={(v) =>
              post("/reports/" + r.id + "/review", { ...v, version: 1 })
            }
          >
            <label>
              Decision
              <select aria-label="Decision" name="decision">
                <option value="approved">Approve</option>
                <option value="returned">Return for correction</option>
              </select>
            </label>
            <label>
              Review note
              <input name="reason" placeholder="Required when returning" />
            </label>
          </Entry>
        )}
      </article>
    );
  }
  return (
    <div className="shell">
      <aside>
        {badge}
        <div className="rail-label">Workspace</div>
        <nav>
          {tabs
            .filter((t) => manager || !managerTabs.has(t))
            .map((t) => (
              <button
                key={t}
                aria-current={tab === t ? "page" : undefined}
                onClick={() => {
                  setDefectSource(null);
                  setInboxCandidate(null);
                  setTab(t);
                  setDeliveryFilter("all");
                  setValuationOrder("");
                }}
              >
                <i aria-hidden="true">
                  {["◫", "▤", "▧", "⚙", "◷", "≣", "⊢"][tabs.indexOf(t)]}
                </i>
                {t}
              </button>
            ))}
        </nav>
        <div className="profile">
          <strong>{ws.user.name}</strong>
          <small>{ws.user.email}</small>
          <button
            className="quiet"
            onClick={async () => {
              try {
                await request("/api/auth/sign-out", {});
                ++generation.current;
                selected.current = "";
                setData(null);
                setWs(null);
              } catch (e) {
                setError((e as Error).message);
              }
            }}
          >
            Sign out
          </button>
        </div>
      </aside>
      <div className="stage">
        <header>
          <span>
            Workspace <em>/</em> {active?.company ?? "Administration"}
          </span>
          {ws.projects.length > 0 && (
            <label className="switch">
              Project
              <select
                aria-label="Project"
                value={project}
                onChange={(e) => void select(e.target.value)}
              >
                {ws.projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </label>
          )}
        </header>
        <main>
          <div className="heading">
            <p className="kicker">
              {tab === "Company portfolio"
                ? active?.company
                : (active?.name ?? "Company administration")}
            </p>
            <h1>{tab === "Overview" ? "Project overview" : tab}</h1>
          </div>
          {error && <p role="alert">{error}</p>}
          {!project && (
            <p>
              Create a company and project, or join a project with an
              invitation.
            </p>
          )}
          {data && manager && tab === "Project Time Machine" && (
            <FieldHistory key={project} project={project} request={request} />
          )}
          {data && manager && tab === "Material supply risk" && (
            <MaterialRisk
              key={project}
              project={project}
              request={request}
              open={(target) => {
                setDeliveryFilter("all");
                setTab(target);
              }}
            />
          )}
          {data && manager && tab === "Company portfolio" && (
            <Portfolio
              key={project}
              project={project}
              request={request}
              open={(id, target, filter) => {
                setTab(target);
                void select(id, filter);
              }}
              openOrder={(id, target, order) => {
                setTab(target);
                void select(id, "all", order);
              }}
            />
          )}
          {data && tab === "Overview" && (
            <>
              <div className="metrics">
                {[
                  ["Assigned tasks", data.tasks.length],
                  ["Awaiting review", pending.length],
                  ["Overdue tasks", data.tasks.filter((t) => t.overdue).length],
                  [
                    "Approved reports",
                    data.reports.filter((r) => r.status === "approved").length,
                  ],
                ].map(([label, n]) => (
                  <div key={label} className="metric">
                    <span>{label}</span>
                    <b>{String(n).padStart(2, "0")}</b>
                  </div>
                ))}
              </div>
              <div className="columns">
                <section>
                  <div className="section-head">
                    <h2>Work packages</h2>
                    <small>Approved / planned</small>
                  </div>
                  {data.tasks.length === 0 ? (
                    <p>No tasks assigned yet.</p>
                  ) : (
                    data.tasks.map((t) => (
                      <div className="task" key={t.id}>
                        <small>
                          {t.package} · {t.location}
                        </small>
                        <h3>{t.name}</h3>
                        <div className="bar">
                          <span
                            style={{
                              width:
                                Math.min(
                                  100,
                                  (100 * Number(t.approved)) /
                                    Number(t.planned),
                                ) + "%",
                            }}
                          />
                        </div>
                        <div className="split">
                          <span>
                            {Number(t.approved)} / {Number(t.planned)} {t.unit}
                          </span>
                          <span>Due {t.due}</span>
                        </div>
                      </div>
                    ))
                  )}
                </section>
                <section>
                  <div className="section-head">
                    <h2>Review inbox</h2>
                    <small>{pending.length} pending</small>
                  </div>
                  {pending.length ? (
                    pending.slice(0, 3).map((r) => (
                      <div className="task" key={r.id}>
                        <small>{r.work_date}</small>
                        <h3>{r.task}</h3>
                        <p>
                          {Number(r.quantity)} {r.unit} submitted
                        </p>
                        <button
                          className="quiet"
                          onClick={() => setTab("Reports")}
                        >
                          Open report →
                        </button>
                      </div>
                    ))
                  ) : (
                    <p>All caught up. Submitted reports appear here.</p>
                  )}
                </section>
              </div>
            </>
          )}
          {data && tab === "Overview" && !!data.reorderAlerts?.length && (
            <section className="panel">
              <h2>Low warehouse stock</h2>
              {data.reorderAlerts.map((a) => (
                <p key={JSON.stringify([a.warehouse_code, a.code])}>
                  {a.warehouse_code} · {a.code} · {a.on_hand} {a.unit} on hand ·
                  Reorder point {a.minimum}
                </p>
              ))}
              <button onClick={() => setTab("Reorder levels")}>
                Review reorder alerts
              </button>
            </section>
          )}
          {data && tab === "Reorder levels" && (
            <Reorder
              key={project}
              project={project}
              request={request}
              onRequisition={() => setTab("Requisitions")}
              onChange={refresh}
            />
          )}
          {data && tab === "Delivery schedule" && (
            <DeliverySchedules
              key={project}
              initialFilter={deliveryFilter}
              project={project}
              request={request}
            />
          )}
          {data && tab === "Reports" && (
            <section>
              <h2>Field reports</h2>
              {data.reports.length ? (
                data.reports.map(reportCard)
              ) : (
                <p>No daily reports yet.</p>
              )}
            </section>
          )}
          {data && manager && tab === "Workflow inbox" && (
            <WorkflowInbox
              key={project}
              project={project}
              request={request}
              open={(id) => {
                setInboxCandidate(id);
                setTab("Document approvals");
              }}
            />
          )}
          {data && manager && tab === "Document approvals" && (
            <DocumentApprovals
              key={project}
              project={project}
              request={request}
              selectedCandidate={inboxCandidate}
            />
          )}
          {data && tab === "Drawings" && (
            <Drawings key={project} project={project} manager={manager} />
          )}
          {data && manager && tab === "Commercial" && (
            <Boq key={project} project={project} request={request} />
          )}
          {data && manager && tab === "Cost codes" && (
            <CostCodes key={project} project={project} request={request} />
          )}
          {data && manager && tab === "Budgets" && (
            <ProjectBudgets key={project} project={project} request={request} />
          )}
          {data && manager && tab === "Expenditure" && (
            <Expenditures key={project} project={project} request={request} />
          )}
          {data && manager && tab === "Cost forecasts" && (
            <CostForecasts key={project} project={project} request={request} />
          )}
          {data && active && manager && tab === "Purchase orders" && (
            <PurchaseOrders
              key={project}
              project={project}
              projectName={active.name}
              request={request}
            />
          )}
          {data && manager && tab === "Supplier invoices" && (
            <SupplierInvoices
              key={project}
              project={project}
              request={request}
            />
          )}
          {data && active && manager && tab === "Enquiries" && (
            <QuotationRequests
              key={project}
              project={project}
              projectName={active.name}
              request={request}
            />
          )}
          {data && manager && tab === "Suppliers" && (
            <ProjectDirectory
              kind="supplier"
              key={project}
              project={project}
              request={request}
            />
          )}
          {data && manager && tab === "Contractors" && (
            <ProjectDirectory
              key={project}
              project={project}
              request={request}
            />
          )}
          {data && manager && tab === "Work orders" && (
            <WorkOrders
              valuationOrder={valuationOrder}
              key={project}
              project={project}
              packages={data.packages}
              request={request}
            />
          )}
          {data && tab === "Measurements" && (
            <Measurements
              key={project}
              project={project}
              overview={data}
              request={request}
            />
          )}
          {data && manager && tab === "Variation orders" && (
            <Variations key={project} project={project} request={request} />
          )}
          {data && manager && tab === "Contractor bills" && (
            <ContractorBills
              valuationOrder={valuationOrder}
              key={project}
              project={project}
              request={request}
            />
          )}
          {data && manager && tab === "Retention" && (
            <Retention key={project} project={project} request={request} />
          )}
          {data && tab === "Receiving" && (
            <Receiving
              key={project}
              project={project}
              request={request}
              onSchedule={() => setTab("Delivery schedule")}
            />
          )}
          {data && tab === "Calendars" && (
            <ProjectCalendars
              key={project}
              project={project}
              request={request}
            />
          )}
          {data && tab === "Schedule" && (
            <ActivityNetwork
              key={project}
              project={project}
              request={request}
            />
          )}
          {data && tab === "Attendance" && (
            <Attendance key={project} project={project} request={request} />
          )}
          {data && tab === "Inspections" && (
            <Inspections
              key={project}
              project={project}
              request={request}
              members={data.members}
            />
          )}
          {data && tab === "Material tests" && (
            <MaterialTests key={project} project={project} request={request} />
          )}
          {data && tab === "Non-conformances" && (
            <Nonconformances
              key={project}
              project={project}
              request={request}
              initialDefect={
                defectSource?.project === project ? defectSource.id : undefined
              }
            />
          )}
          {data && tab === "Corrective actions" && (
            <CorrectiveActions
              key={project}
              project={project}
              request={request}
            />
          )}
          {data && tab === "Meetings" && (
            <Meetings key={project} project={project} request={request} />
          )}
          {data && tab === "Transmittals" && (
            <Transmittals key={project} project={project} request={request} />
          )}
          {data && tab === "Submittals" && (
            <Submittals key={project} project={project} request={request} />
          )}
          {data && tab === "RFIs" && (
            <InformationRequests
              key={project}
              project={project}
              request={request}
            />
          )}
          {data && tab === "Work permits" && (
            <WorkPermits key={project} project={project} request={request} />
          )}
          {data && tab === "Incident reports" && (
            <Incidents key={project} project={project} request={request} />
          )}
          {data && tab === "Safety observations" && (
            <SafetyObservations
              key={project}
              project={project}
              request={request}
            />
          )}
          {data && tab === "Snag lists" && (
            <SnagLists key={project} project={project} request={request} />
          )}
          {data && tab === "Warranties" && (
            <Warranties
              key={project}
              project={project}
              request={request}
              manager={data.role === "manager"}
              locations={data.locations}
            />
          )}
          {data && tab === "Certificates" && (
            <Certificates
              project={project}
              key={project}
              manager={data.role === "manager"}
              packages={data.packages}
              request={request}
            />
          )}
          {data && tab === "Completion checks" && (
            <HandoverChecklists
              key={project}
              project={project}
              packages={data.packages}
              request={request}
            />
          )}
          {data && tab === "Field defects" && (
            <Defects
              key={project}
              project={project}
              request={request}
              onOpenCase={(id) => {
                setDefectSource({ project, id });
                setTab("Non-conformances");
              }}
            />
          )}
          {data?.role === "manager" && tab === "Productivity" && (
            <Productivity key={project} project={project} request={request} />
          )}
          {data && tab === "Equipment" && (
            <Equipment key={project} project={project} request={request} />
          )}
          {data && tab === "Maintenance" && (
            <Maintenance key={project} project={project} request={request} />
          )}
          {data?.role === "manager" && tab === "Rentals" && (
            <Rentals key={project} project={project} request={request} />
          )}
          {data && tab === "Stock" && (
            <StockDispatches
              key={project}
              project={project}
              request={request}
            />
          )}
          {data && tab === "Materials" && (
            <Materials
              key={project}
              project={project}
              manager={manager}
              request={request}
            />
          )}
          {data && tab === "Requisitions" && (
            <Requisitions
              key={project}
              project={project}
              manager={manager}
              request={request}
            />
          )}
          {data && tab === "Activity" && (
            <section>
              <h2>Project history</h2>
              {data.audit.map((a) => (
                <div className="event" key={a.seq}>
                  <time>{new Date(a.at).toLocaleString()}</time>
                  <strong>{a.action.replace(".", " ")}</strong>
                  <span>
                    {a.actor} · revision {a.revision}
                  </span>
                </div>
              ))}
            </section>
          )}
          {(tab === "Project setup" || !project) && (
            <div className="setup">
              <section>
                <Entry
                  title="Create company"
                  label="Create company"
                  submit={async (v) => {
                    await request("/v1/companies", v);
                    await load();
                  }}
                >
                  <Field name="name" label="Company name" />
                </Entry>
              </section>
              {!!ws.companies.length && (
                <section>
                  <Entry
                    title="Create project"
                    label="Create project"
                    submit={async (v) => {
                      const p = await request<Named>(
                        "/v1/companies/" + v.company + "/projects",
                        { name: v.name },
                      );
                      await load(p.id);
                      setTab("Project setup");
                    }}
                  >
                    <Choice
                      name="company"
                      label="Company"
                      items={ws.companies}
                    />
                    <Field name="name" label="Project name" />
                  </Entry>
                </section>
              )}
              <section>
                <Entry
                  title="Join project"
                  label="Accept invitation"
                  submit={async (v) => {
                    const p = await request<Named>("/v1/join", v);
                    await load(p.id);
                  }}
                >
                  <Field name="code" label="Invitation code" />
                </Entry>
              </section>
              {manager && data && (
                <>
                  <section>
                    <Entry
                      title="Invite project member"
                      label="Create invitation"
                      submit={async (v) => {
                        setCode(
                          (
                            await request<{ code: string }>(
                              base + "/invitations",
                              v,
                            )
                          ).code,
                        );
                        await refresh();
                      }}
                    >
                      <Field name="email" label="Invitee email" type="email" />
                      {data.companyOwner && (
                        <label>
                          Project role
                          <select
                            name="role"
                            aria-label="Project role"
                            defaultValue="engineer"
                          >
                            <option value="engineer">Site engineer</option>
                            <option value="manager">Project manager</option>
                          </select>
                        </label>
                      )}
                    </Entry>
                    {code && (
                      <p>
                        Share privately with the invitee. Expires in 48 hours.
                        <br />
                        <code>{code}</code>
                      </p>
                    )}
                    {!!data.pendingInvitations?.length && (
                      <>
                        <h3>Pending invitations</h3>
                        {data.pendingInvitations.map((i) => (
                          <details key={i.id}>
                            <summary>
                              {i.email} · {i.role}
                            </summary>
                            <Entry
                              label="Cancel invitation"
                              submit={async () => {
                                await post(
                                  "/invitations/" + i.id + "/cancel",
                                  {},
                                );
                                setCode("");
                              }}
                            >
                              <p>Cancel the invitation for {i.email}.</p>
                            </Entry>
                          </details>
                        ))}
                      </>
                    )}
                    <h3>Project members</h3>
                    {data.members.map((member) => (
                      <div key={member.id}>
                        <p>
                          {member.name} ·{" "}
                          {member.owner ? "Company owner" : member.role}
                        </p>
                        {!member.owner &&
                          (data.companyOwner || member.role === "engineer") && (
                            <details>
                              <summary>Manage access for {member.name}</summary>
                              <Entry
                                label="Revoke project access"
                                submit={async () => {
                                  await post(
                                    "/members/" +
                                      encodeURIComponent(member.id) +
                                      "/revoke",
                                    {},
                                  );
                                  setCode("");
                                }}
                              >
                                <p>
                                  Remove {member.name} from this project and
                                  cancel their outstanding invitations.
                                </p>
                              </Entry>
                            </details>
                          )}
                      </div>
                    ))}
                  </section>
                  <section>
                    <h3>Project records</h3>
                    <p>
                      Download quantities, report history, drawing checksums and
                      audit events.
                    </p>
                    <a href={base + "/export"} download="project-records.json">
                      Export project JSON
                    </a>
                  </section>
                  {["locations", "packages"].map((k) => (
                    <section key={k}>
                      <Entry
                        title={
                          k === "locations" ? "Site location" : "Work package"
                        }
                        label={
                          k === "locations" ? "Add location" : "Add package"
                        }
                        submit={(v) => post("/dimensions/" + k, v)}
                      >
                        <Field
                          name="name"
                          label={
                            k === "locations" ? "Location name" : "Package name"
                          }
                        />
                      </Entry>
                    </section>
                  ))}
                  <section>
                    <Entry
                      title="Assign task"
                      label="Assign task"
                      submit={(v) => post("/tasks", v)}
                    >
                      <Field name="name" label="Task name" />
                      <Choice
                        name="assignee"
                        label="Engineer"
                        items={data.members.filter(
                          (x) => x.role === "engineer",
                        )}
                      />
                      <Choice
                        name="location_id"
                        label="Location"
                        items={data.locations}
                      />
                      <Choice
                        name="package_id"
                        label="Package"
                        items={data.packages}
                      />
                      <Field
                        name="planned"
                        label="Planned quantity"
                        type="number"
                        min="0.001"
                        step="0.001"
                      />
                      <Choice
                        name="unit"
                        label="Unit"
                        items={["m", "m²", "m³", "kg", "t", "each"].map(
                          (id) => ({ id, name: id }),
                        )}
                      />
                      <Field name="due" label="Due date" type="date" />
                    </Entry>
                    <button
                      className="quiet"
                      onClick={() =>
                        refresh().catch((e) => setError(e.message))
                      }
                    >
                      Refresh members
                    </button>
                  </section>
                </>
              )}
            </div>
          )}
          {project && !data && !error && (
            <p aria-live="polite">Loading project…</p>
          )}
        </main>
      </div>
    </div>
  );
}
