"use client";
import dynamic from "next/dynamic";
import {
  useState,
  useEffect,
  useRef,
  type FormEvent,
  type ReactNode,
} from "react";
import type { DeliveryFilter } from "./delivery-schedules";
import type {
  Workspace,
  Overview,
  Named,
  Report,
} from "../../../packages/contracts/views";

const loading = () => <p role="status">Loading module…</p>;
const Portfolio = dynamic(() => import("./portfolio"), { loading });
const ControlTower = dynamic(() => import("./control-tower"), { loading });
const ProjectIntelligence = dynamic(() => import("./project-intelligence"), {
  loading,
});
const HandoverPackages = dynamic(
  () => import("./handover-enterprise").then((m) => m.HandoverPackagesPanel),
  { loading },
);
const ProjectExecutionWorkspace = dynamic(
  () => import("./project-execution").then((m) => m.ProjectExecutionWorkspace),
  { loading },
);
const EnterpriseAdmin = dynamic(
  () => import("./handover-enterprise").then((m) => m.EnterpriseAdminPanel),
  { loading },
);
const Drawings = dynamic(() => import("./drawings"), { loading });
const ContractorInbox = dynamic(
  () =>
    import("./contractor-drawings").then((module) => module.ContractorInbox),
  { loading },
);
const DocumentApprovals = dynamic(() => import("./document-approvals"), {
  loading,
});
const WorkflowInbox = dynamic(() => import("./workflow-inbox"), { loading });
const Boq = dynamic(() => import("./boq"), { loading });
const Estimates = dynamic(() => import("./estimates"), { loading });
const Contracts = dynamic(() => import("./contracts"), { loading });
const FinalAccounts = dynamic(() => import("./final-accounts"), { loading });
const SupplierPayments = dynamic(() => import("./supplier-payments"), {
  loading,
});
const Profitability = dynamic(() => import("./profitability"), { loading });
const FinancialReconciliation = dynamic(
  () => import("./financial-reconciliation"),
  { loading },
);
const ContractorPerformance = dynamic(
  () => import("./contractor-performance"),
  { loading },
);
const CostCodes = dynamic(() => import("./cost-codes"), { loading });
const CashFlow = dynamic(() => import("./cash-flow"), { loading });
const Receivables = dynamic(() => import("./receivables"), { loading });
const CustomerReceipts = dynamic(() => import("./customer-receipts"), {
  loading,
});
const ProjectBudgets = dynamic(() => import("./project-budgets"), { loading });
const Expenditures = dynamic(() => import("./expenditures"), { loading });
const CostForecasts = dynamic(() => import("./cost-forecasts"), { loading });
const Receiving = dynamic(() => import("./receiving"), { loading });
const StockDispatches = dynamic(() => import("./stock-dispatches"), {
  loading,
});
const Reorder = dynamic(() => import("./reorder"), { loading });
const DeliverySchedules = dynamic(() => import("./delivery-schedules"), {
  loading,
});
const MaterialRisk = dynamic(() => import("./material-risk"), { loading });
const FieldHistory = dynamic(() => import("./field-history"), { loading });
const ProjectCalendars = dynamic(() => import("./project-calendars"), {
  loading,
});
const ActivityNetwork = dynamic(() => import("./activity-network"), {
  loading,
});
const Attendance = dynamic(() => import("./attendance"), { loading });
const Productivity = dynamic(() => import("./productivity"), { loading });
const Inspections = dynamic(() => import("./inspections"), { loading });
const MaterialTests = dynamic(() => import("./material-tests"), { loading });
const Nonconformances = dynamic(() => import("./nonconformances"), { loading });
const CorrectiveActions = dynamic(() => import("./corrective-actions"), {
  loading,
});
const SnagLists = dynamic(() => import("./snag-lists"), { loading });
const Warranties = dynamic(() => import("./warranties"), { loading });
const Certificates = dynamic(() => import("./certificates"), { loading });
const HandoverChecklists = dynamic(() => import("./handover-checklists"), {
  loading,
});
const SafetyObservations = dynamic(() => import("./safety-observations"), {
  loading,
});
const Submittals = dynamic(() => import("./submittals"), { loading });
const Transmittals = dynamic(() => import("./transmittals"), { loading });
const Meetings = dynamic(() => import("./meetings"), { loading });
const InformationRequests = dynamic(() => import("./information-requests"), {
  loading,
});
const WorkPermits = dynamic(() => import("./work-permits"), { loading });
const Incidents = dynamic(() => import("./incidents"), { loading });
const Defects = dynamic(() => import("./defects"), { loading });
const Equipment = dynamic(() => import("./equipment"), { loading });
const Maintenance = dynamic(() => import("./maintenance"), { loading });
const Rentals = dynamic(() => import("./rentals"), { loading });
const SupplierInvoices = dynamic(() => import("./supplier-invoices"), {
  loading,
});
const PurchaseOrders = dynamic(() => import("./purchase-orders"), { loading });
const QuotationRequests = dynamic(() => import("./rfqs"), { loading });
const ProjectDirectory = dynamic(() => import("./contractors"), { loading });
const WorkOrders = dynamic(() => import("./work-orders"), { loading });
const Variations = dynamic(() => import("./variations"), { loading });
const ContractorBills = dynamic(() => import("./contractor-bills"), {
  loading,
});
const PaymentCertificates = dynamic(() => import("./payment-certificates"), {
  loading,
});
const PaymentDisbursements = dynamic(() => import("./payment-disbursements"), {
  loading,
});
const Retention = dynamic(() => import("./retention"), { loading });
const Materials = dynamic(() => import("./materials"), { loading });
const Requisitions = dynamic(() => import("./requisitions"), { loading });
const Measurements = dynamic(() => import("./measurements"), { loading });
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
      code: data.code,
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
function AccountAuthenticator() {
  const [open, setOpen] = useState(false),
    [enabled, setEnabled] = useState<boolean | null>(null),
    [setup, setSetup] = useState<{
      secret: string;
      backupCodes: string[];
    } | null>(null),
    [err, setErr] = useState("");
  useEffect(() => {
    if (!open) return;
    let live = true;
    request<{ enabled: boolean }>("/v1/security/mfa")
      .then((v) => {
        if (live) setEnabled(v.enabled);
      })
      .catch((e) => {
        if (live) setErr(e.message);
      });
    return () => {
      live = false;
    };
  }, [open]);
  return (
    <details
      onToggle={(e) => {
        const value = e.currentTarget.open;
        setOpen(value);
        if (!value) {
          setSetup(null);
          setEnabled(null);
          setErr("");
        }
      }}
    >
      <summary>Account security</summary>
      {err && <p role="alert">{err}</p>}
      {open &&
        enabled !== null &&
        (enabled ? (
          <Entry
            label="Disable authenticator"
            submit={async ({ code }) => {
              await request("/v1/security/mfa/disable", { code });
              setEnabled(false);
            }}
          >
            <Field label="Fresh authenticator or backup code" name="code" />
          </Entry>
        ) : setup ? (
          <Entry
            label="Enable authenticator"
            submit={async ({ code }) => {
              await request("/v1/security/mfa/verify", { code });
              setEnabled(true);
              setSetup(null);
            }}
          >
            <p>
              Add this setup key to your authenticator:{" "}
              <code>{setup.secret}</code>
            </p>
            <p>Save these single-use backup codes privately.</p>
            <ul>
              {setup.backupCodes.map((v) => (
                <li key={v}>
                  <code>{v}</code>
                </li>
              ))}
            </ul>
            <Field label="Authenticator code" name="code" />
          </Entry>
        ) : (
          <Entry
            label="Set up authenticator"
            submit={async () =>
              setSetup(await request("/v1/security/mfa/enroll", {}))
            }
          >
            <p>Require a second factor when signing in.</p>
          </Entry>
        ))}
    </details>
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
  "Estimates",
  "Cost codes",
  "Budgets",
  "Expenditure",
  "Cost forecasts",
  "Contractors",
  "Contracts",
  "Suppliers",
  "Enquiries",
  "Purchase orders",
  "Supplier invoices",
  "Supplier payments",
  "Work orders",
  "Variation orders",
  "Contractor bills",
  "Payment certification",
  "Payment tracking",
  "Final accounts",
  "Receivables",
  "Customer receipts",
  "Cash flow",
  "Profitability",
  "Reconciliation",
  "Contractor performance",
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
  "Handover packages",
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
  "Control tower",
  "AI intelligence",
  "Enterprise & webhooks",
  "Material supply risk",
  "Project Time Machine",
  "WBS & Kanban",
  "Issues & site log",
] as const;
type Tab = (typeof tabs)[number];
const tabIcons: Record<Tab, string> = {
  Overview: "◫",
  "Company portfolio": "◈",
  "Control tower": "⊞",
  "AI intelligence": "✧",
  "Enterprise & webhooks": "⚙",
  "Material supply risk": "▲",
  "Project Time Machine": "◷",
  Activity: "≣",
  "Project setup": "⚙",
  Reports: "▤",
  "WBS & Kanban": "⊞",
  "Issues & site log": "⚑",
  Calendars: "▦",
  Schedule: "⊢",
  Attendance: "◎",
  Productivity: "◔",
  Equipment: "⚒",
  Maintenance: "✦",
  Rentals: "◪",
  Commercial: "₹",
  Estimates: "≈",
  "Cost codes": "#",
  Budgets: "◩",
  Expenditure: "↗",
  "Cost forecasts": "∿",
  Contractors: "▤",
  Contracts: "§",
  "Work orders": "▣",
  "Variation orders": "±",
  Measurements: "⌗",
  "Contractor bills": "◳",
  "Payment certification": "☑",
  "Payment tracking": "⇥",
  "Final accounts": "✔",
  "Supplier payments": "⇤",
  "Cash flow": "⇄",
  Profitability: "◔",
  Reconciliation: "⚖",
  "Contractor performance": "★",
  Receivables: "↙",
  "Customer receipts": "↓",
  Retention: "◲",
  Suppliers: "◇",
  Materials: "◰",
  Requisitions: "◱",
  Enquiries: "?",
  "Purchase orders": "▤",
  "Delivery schedule": "◷",
  Receiving: "↙",
  Stock: "▦",
  "Reorder levels": "▽",
  "Supplier invoices": "◳",
  Inspections: "✓",
  "Material tests": "⚗",
  "Non-conformances": "!",
  "Corrective actions": "↻",
  "Field defects": "◆",
  "Snag lists": "☑",
  "Safety observations": "⚑",
  "Incident reports": "⚠",
  "Work permits": "⛨",
  Drawings: "▧",
  "Workflow inbox": "✉",
  "Document approvals": "✍",
  RFIs: "?",
  Submittals: "▥",
  Transmittals: "⇄",
  Meetings: "◫",
  "Completion checks": "✔",
  Warranties: "❖",
  Certificates: "★",
  "Handover packages": "▣",
};
const navGroups: { label: string; items: readonly Tab[] }[] = [
  {
    label: "Control Tower & AI",
    items: [
      "Overview",
      "Company portfolio",
      "Control tower",
      "AI intelligence",
      "Enterprise & webhooks",
      "Material supply risk",
      "Project Time Machine",
      "Activity",
    ],
  },
  {
    label: "Work & Planning",
    items: [
      "Project setup",
      "Reports",
      "WBS & Kanban",
      "Issues & site log",
      "Calendars",
      "Schedule",
      "Attendance",
      "Productivity",
      "Equipment",
      "Maintenance",
      "Rentals",
    ],
  },
  {
    label: "Commercial",
    items: [
      "Commercial",
      "Estimates",
      "Cost codes",
      "Budgets",
      "Expenditure",
      "Cost forecasts",
      "Contractors",
      "Contracts",
      "Work orders",
      "Variation orders",
      "Measurements",
      "Contractor bills",
      "Payment certification",
      "Payment tracking",
      "Final accounts",
      "Supplier payments",
      "Cash flow",
      "Profitability",
      "Reconciliation",
      "Contractor performance",
      "Receivables",
      "Customer receipts",
      "Retention",
    ],
  },
  {
    label: "Procurement & Inventory",
    items: [
      "Suppliers",
      "Materials",
      "Requisitions",
      "Enquiries",
      "Purchase orders",
      "Delivery schedule",
      "Receiving",
      "Stock",
      "Reorder levels",
      "Supplier invoices",
    ],
  },
  {
    label: "Quality & HSE",
    items: [
      "Inspections",
      "Material tests",
      "Non-conformances",
      "Corrective actions",
      "Field defects",
      "Snag lists",
      "Safety observations",
      "Incident reports",
      "Work permits",
    ],
  },
  {
    label: "Documents",
    items: [
      "Drawings",
      "Workflow inbox",
      "Document approvals",
      "RFIs",
      "Submittals",
      "Transmittals",
      "Meetings",
    ],
  },
  {
    label: "Handover",
    items: [
      "Completion checks",
      "Warranties",
      "Certificates",
      "Handover packages",
    ],
  },
];
function readUrlState(): { project: string; tab: Tab } {
  const params = new URLSearchParams(window.location.search);
  const rawProject = params.get("project") ?? "";
  const rawTab = params.get("tab") ?? "";
  const tab = (tabs as readonly string[]).includes(rawTab)
    ? (rawTab as Tab)
    : "Overview";
  return { project: rawProject, tab };
}
function syncUrl(nextProject: string, nextTab: Tab, mode: "push" | "replace") {
  if (typeof window === "undefined") return;
  const url = new URL(window.location.href);
  if (nextProject) url.searchParams.set("project", nextProject);
  else url.searchParams.delete("project");
  if (nextProject || nextTab !== "Overview")
    url.searchParams.set("tab", nextTab);
  else url.searchParams.delete("tab");
  const next = url.pathname + url.search + url.hash;
  const current =
    window.location.pathname + window.location.search + window.location.hash;
  if (next === current) return;
  if (mode === "push") window.history.pushState(null, "", next);
  else window.history.replaceState(null, "", next);
}
const managerTabs = new Set<Tab>([
  "Project Time Machine",
  "Company portfolio",
  "Control tower",
  "Material supply risk",
  "Workflow inbox",
  "Document approvals",
  "Productivity",
  "Rentals",
  "Commercial",
  "Estimates",
  "Cost codes",
  "Budgets",
  "Expenditure",
  "Cost forecasts",
  "Contractors",
  "Contracts",
  "Suppliers",
  "Enquiries",
  "Purchase orders",
  "Supplier invoices",
  "Supplier payments",
  "Work orders",
  "Variation orders",
  "Contractor bills",
  "Payment certification",
  "Payment tracking",
  "Final accounts",
  "Receivables",
  "Customer receipts",
  "Cash flow",
  "Profitability",
  "Reconciliation",
  "Contractor performance",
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
    [mfaPending, setMfaPending] = useState(false),
    [register, setRegister] = useState(false),
    [recoverMode, setRecoverMode] = useState(false),
    [recoveryMessage, setRecoveryMessage] = useState(""),
    [busy, setBusy] = useState(true),
    [error, setError] = useState(""),
    [code, setCode] = useState("");
  const generation = useRef(0),
    workspaceGeneration = useRef(0),
    navigationGeneration = useRef(0),
    selected = useRef(""),
    tabRef = useRef<Tab>("Overview"),
    wsRef = useRef<Workspace | null>(null),
    dataRef = useRef<Overview | null>(null);
  const [deliveryFilter, setDeliveryFilter] = useState<DeliveryFilter>("all");
  const [valuationOrder, setValuationOrder] = useState("");
  function navigateTab(nextTab: Tab, mode: "push" | "replace" = "push") {
    ++navigationGeneration.current;
    tabRef.current = nextTab;
    setTab(nextTab);
    syncUrl(selected.current, nextTab, mode);
  }
  async function select(
    id: string,
    filter: DeliveryFilter = "all",
    order = "",
    historyMode: "push" | "replace" = "replace",
    targetTab?: Tab,
  ) {
    ++navigationGeneration.current;
    setValuationOrder(order);
    setDeliveryFilter(filter);
    const gen = ++generation.current;
    selected.current = id;
    setProject(id);
    setInboxCandidate(null);
    dataRef.current = null;
    setData(null);
    setCode("");
    setError("");
    const requestedTab = targetTab ?? tabRef.current;
    if (targetTab) {
      tabRef.current = targetTab;
      setTab(targetTab);
    }
    syncUrl(id, requestedTab, historyMode);
    if (!id) return;
    try {
      const d = await request<Overview>("/v1/projects/" + id);
      if (gen === generation.current) {
        dataRef.current = d;
        setData(d);
        if (d.role !== "manager" && managerTabs.has(tabRef.current)) {
          tabRef.current = "Overview";
          setTab("Overview");
          syncUrl(id, "Overview", "replace");
        }
      }
    } catch (e) {
      if (gen === generation.current) setError((e as Error).message);
    }
  }
  async function load(
    preferred?: string,
    preferredTab?: Tab,
    historyMode: "push" | "replace" = "replace",
    navigationAtStart = navigationGeneration.current,
  ) {
    const attempt = ++workspaceGeneration.current;
    let w: Workspace;
    try {
      w = await request<Workspace>("/v1/workspace");
    } catch (e) {
      if (attempt !== workspaceGeneration.current) return;
      if ((e as { code?: string }).code !== "MFA_REQUIRED") throw e;
      setMfaPending(true);
      setError("");
      wsRef.current = null;
      setWs(null);
      return;
    }
    if (attempt !== workspaceGeneration.current) return;
    setMfaPending(false);
    setRegister(false);
    wsRef.current = w;
    setWs(w);
    // Refresh membership while preserving a later choice if it is still authorized.
    if (
      navigationAtStart !== navigationGeneration.current &&
      w.projects.some((p) => p.id === selected.current)
    )
      return;
    const chosen =
      (preferred && w.projects.some((p) => p.id === preferred)
        ? preferred
        : undefined) ??
      (w.projects.some((p) => p.id === selected.current)
        ? selected.current
        : w.projects[0]?.id) ??
      "";
    await select(chosen, "all", "", historyMode, preferredTab);
  }
  useEffect(() => {
    let mounted = true;
    const initial = readUrlState();
    tabRef.current = initial.tab;
    setTab(initial.tab);
    load(initial.project || undefined, initial.tab, "replace")
      .catch((e) => {
        if (mounted && e.status !== 401) setError(e.message);
      })
      .finally(() => {
        if (mounted) setBusy(false);
      });
    function onPopState() {
      ++navigationGeneration.current;
      const state = readUrlState();
      setDefectSource(null);
      setInboxCandidate(null);
      setDeliveryFilter("all");
      setValuationOrder("");
      const workspace = wsRef.current;
      if (!workspace) return;
      const validProject =
        state.project && workspace.projects.some((p) => p.id === state.project)
          ? state.project
          : (workspace.projects[0]?.id ?? "");
      if (validProject !== selected.current) {
        void select(validProject, "all", "", "replace", state.tab);
        return;
      }
      const isManager = dataRef.current?.role === "manager";
      const safeTab =
        !isManager && managerTabs.has(state.tab) ? "Overview" : state.tab;
      tabRef.current = safeTab;
      setTab(safeTab);
      if (safeTab !== state.tab || validProject !== state.project)
        syncUrl(validProject, safeTab, "replace");
    }
    window.addEventListener("popstate", onPopState);
    return () => {
      mounted = false;
      ++workspaceGeneration.current;
      ++generation.current;
      window.removeEventListener("popstate", onPopState);
    };
  }, []);
  const base = "/v1/projects/" + project;
  function accessError(id: string, e: unknown) {
    if (selected.current !== id) return;
    const status = (e as { status?: number }).status;
    if ((e as { code?: string }).code === "MFA_REQUIRED") setMfaPending(true);
    if (status === 401 || status === 403 || status === 404) {
      ++generation.current;
      ++workspaceGeneration.current;
      selected.current = "";
      setProject("");
      dataRef.current = null;
      setData(null);
      setCode("");
      tabRef.current = "Overview";
      setTab("Overview");
      syncUrl("", "Overview", "replace");
      if (status === 401) {
        wsRef.current = null;
        setWs(null);
      } else
        setWs((previous) => {
          const updated = previous && {
            ...previous,
            projects: previous.projects.filter((p) => p.id !== id),
          };
          wsRef.current = updated;
          return updated;
        });
    }
    setError((e as Error).message);
  }
  async function refresh() {
    const id = project;
    try {
      const d = await request<Overview>(base);
      if (selected.current === id) {
        dataRef.current = d;
        setData(d);
      }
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
        if (active && selected.current === project) {
          dataRef.current = d;
          setData(d);
        }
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
  if (!ws && mfaPending)
    return (
      <main className="entry">
        <section className="access">
          {badge}
          <h1>Verify your sign-in</h1>
          <Entry
            label="Verify sign-in"
            submit={async ({ code }) => {
              await request("/v1/security/mfa/challenge", { code });
              await load();
            }}
          >
            <label>
              Authenticator or backup code
              <input name="code" autoComplete="one-time-code" required />
            </label>
          </Entry>
          <button
            className="quiet"
            onClick={async () => {
              try {
                await request("/api/auth/sign-out", {});
                setMfaPending(false);
                setError("");
              } catch (e) {
                setError((e as Error).message);
              }
            }}
          >
            Cancel sign-in
          </button>
          {error && <p role="alert">{error}</p>}
        </section>
      </main>
    );
  if (!ws)
    return (
      <main className="entry">
        <section className="access">
          {badge}
          <p className="kicker">Field operations</p>
          {recoverMode ? (
            <>
              <h1>Reset your password</h1>
              <Entry
                label="Request recovery token"
                submit={async ({ email }) => {
                  const res = await request<{ message: string }>(
                    "/v1/security/recovery/request",
                    { email },
                  );
                  setRecoveryMessage(res.message);
                }}
              >
                <Field label="Account email" name="email" type="email" />
              </Entry>
              <Entry
                label="Reset password"
                submit={async (v) => {
                  const res = await request<{
                    recovered: boolean;
                    revokedSessions: number;
                  }>("/v1/security/recovery/confirm", v);
                  setRecoveryMessage(
                    `Password updated (${res.revokedSessions} session(s) revoked). Sign in with your new password.`,
                  );
                  setRecoverMode(false);
                }}
              >
                <Field label="Recovery token" name="token" minLength={20} />
                <Field
                  label="New password"
                  name="newPassword"
                  type="password"
                  minLength={12}
                />
              </Entry>
              {recoveryMessage && <p role="status">{recoveryMessage}</p>}
              <button
                className="quiet"
                type="button"
                onClick={() => {
                  setRecoverMode(false);
                  setError("");
                }}
              >
                Back to sign in
              </button>
              {error && <p role="alert">{error}</p>}
            </>
          ) : (
            <>
              <h1>
                {register ? "Create your account" : "Open your workspace"}
              </h1>
              <Entry
                key={String(register)}
                label={register ? "Create account" : "Sign in"}
                submit={async (v) => {
                  setRecoveryMessage("");
                  await request(
                    "/api/auth/" +
                      (register ? "sign-up/email" : "sign-in/email"),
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
              {recoveryMessage && <p role="status">{recoveryMessage}</p>}
              <button
                className="quiet"
                type="button"
                onClick={() => {
                  setRegister(!register);
                  setRecoveryMessage("");
                  setError("");
                }}
              >
                {register ? "Already registered? Sign in" : "Create an account"}
              </button>
              {!register && (
                <button
                  className="quiet"
                  type="button"
                  onClick={() => {
                    setRecoverMode(true);
                    setError("");
                    setRecoveryMessage("");
                  }}
                >
                  Forgot password?
                </button>
              )}
              {error && <p role="alert">{error}</p>}
            </>
          )}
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
        <nav aria-label="Workspace modules">
          {navGroups.map((group) => {
            const visible = group.items.filter(
              (t) => manager || !managerTabs.has(t),
            );
            if (!visible.length) return null;
            return (
              <details key={group.label} open className="nav-group">
                <summary>{group.label}</summary>
                <div className="nav-items">
                  {visible.map((t) => (
                    <button
                      key={t}
                      aria-current={tab === t ? "page" : undefined}
                      onClick={() => {
                        setDefectSource(null);
                        setInboxCandidate(null);
                        navigateTab(t, "push");
                        setDeliveryFilter("all");
                        setValuationOrder("");
                      }}
                    >
                      <i aria-hidden="true">{tabIcons[t]}</i>
                      {t}
                    </button>
                  ))}
                </div>
              </details>
            );
          })}
        </nav>
        <div className="profile">
          <strong>{ws.user.name}</strong>
          <small>{ws.user.email}</small>
          <AccountAuthenticator key={ws.user.id} />
          <button
            className="quiet"
            onClick={async () => {
              try {
                await request("/api/auth/sign-out", {});
                ++generation.current;
                ++workspaceGeneration.current;
                selected.current = "";
                dataRef.current = null;
                setData(null);
                wsRef.current = null;
                setWs(null);
                tabRef.current = "Overview";
                setTab("Overview");
                syncUrl("", "Overview", "replace");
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
                onChange={(e) => void select(e.target.value, "all", "", "push")}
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
              {tab === "Company portfolio" || tab === "Control tower"
                ? active?.company
                : (active?.name ?? "Company administration")}
            </p>
            <h1>{tab === "Overview" ? "Project overview" : tab}</h1>
          </div>
          {data?.archived && (
            <p role="status">
              <strong>Project archived (read-only):</strong>{" "}
              {data.archiveReason ?? "All project writes are locked."}
            </p>
          )}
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
                navigateTab(target, "push");
              }}
            />
          )}
          {data && manager && tab === "Company portfolio" && (
            <Portfolio
              key={project}
              project={project}
              request={request}
              open={(id, target, filter) => {
                void select(id, filter, "", "push", target);
              }}
              openOrder={(id, target, order) => {
                void select(id, "all", order, "push", target);
              }}
            />
          )}
          {data && manager && tab === "Control tower" && (
            <ControlTower
              key={project}
              project={project}
              request={request}
              openProjectTab={(id, target) => {
                void select(id, "all", "", "push", target);
              }}
            />
          )}
          {data && tab === "AI intelligence" && (
            <ProjectIntelligence
              key={project}
              project={project}
              manager={manager}
              tasks={data.tasks}
              request={request}
            />
          )}
          {data && data.companyId && tab === "Enterprise & webhooks" && (
            <EnterpriseAdmin
              key={data.companyId}
              companyId={data.companyId}
              request={request}
            />
          )}
          {data && (tab === "WBS & Kanban" || tab === "Issues & site log") && (
            <ProjectExecutionWorkspace
              key={`${project}-${tab}`}
              mode={tab === "WBS & Kanban" ? "wbs-kanban" : "issues-log"}
              project={project}
              manager={manager}
              request={request}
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
                          onClick={() => navigateTab("Reports", "push")}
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
              <button onClick={() => navigateTab("Reorder levels", "push")}>
                Review reorder alerts
              </button>
            </section>
          )}
          {data && tab === "Reorder levels" && (
            <Reorder
              key={project}
              project={project}
              request={request}
              onRequisition={() => navigateTab("Requisitions", "push")}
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
                navigateTab("Document approvals", "push");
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
            <Drawings
              key={project}
              project={project}
              manager={manager}
              request={request}
            />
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
          {data && manager && tab === "Payment certification" && (
            <PaymentCertificates
              key={project}
              project={project}
              request={request}
            />
          )}
          {data && manager && tab === "Estimates" && (
            <Estimates key={project} project={project} request={request} />
          )}
          {data && manager && tab === "Contracts" && (
            <Contracts key={project} project={project} request={request} />
          )}
          {data && manager && tab === "Final accounts" && (
            <FinalAccounts key={project} project={project} request={request} />
          )}
          {data && manager && tab === "Supplier payments" && (
            <SupplierPayments
              key={project}
              project={project}
              request={request}
            />
          )}
          {data && manager && tab === "Profitability" && (
            <Profitability key={project} project={project} request={request} />
          )}
          {data && manager && tab === "Reconciliation" && (
            <FinancialReconciliation
              key={project}
              project={project}
              request={request}
            />
          )}
          {data && manager && tab === "Contractor performance" && (
            <ContractorPerformance
              key={project}
              project={project}
              request={request}
            />
          )}
          {data && manager && tab === "Cash flow" && (
            <CashFlow key={project} project={project} request={request} />
          )}
          {data && manager && tab === "Receivables" && (
            <Receivables key={project} project={project} request={request} />
          )}
          {data && manager && tab === "Customer receipts" && (
            <CustomerReceipts
              key={project}
              project={project}
              request={request}
            />
          )}
          {data && manager && tab === "Payment tracking" && (
            <PaymentDisbursements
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
              onSchedule={() => navigateTab("Delivery schedule", "push")}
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
          {data && tab === "Handover packages" && (
            <HandoverPackages
              key={project}
              project={project}
              request={request}
              onArchiveChanged={refresh}
            />
          )}
          {data && tab === "Field defects" && (
            <Defects
              key={project}
              project={project}
              request={request}
              onOpenCase={(id) => {
                setDefectSource({ project, id });
                navigateTab("Non-conformances", "push");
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
              <ContractorInbox key={ws.user.id} request={request} />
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
                      const navigation = navigationGeneration.current;
                      const p = await request<Named>(
                        "/v1/companies/" + v.company + "/projects",
                        { name: v.name },
                      );
                      await load(p.id, "Project setup", "push", navigation);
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
                    const navigation = navigationGeneration.current;
                    const p = await request<Named>("/v1/join", v);
                    await load(p.id, "Overview", "push", navigation);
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
