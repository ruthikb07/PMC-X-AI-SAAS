import { createElement, type ComponentType } from "react";
import {
  hasCapability,
  type ProjectCapability,
  type ProjectRole,
} from "../../../../packages/contracts/roles";
import type { Overview } from "../../../../packages/contracts/views";
import type { DeliveryFilter } from "../delivery-schedules";
import type { request } from "./api-client";

export type ProjectOverview = Omit<Overview, "role"> & { role: ProjectRole };
export type RouteOptions = {
  filter?: DeliveryFilter;
  order?: string;
  candidate?: string;
  defect?: string;
  source?: string;
};
export interface ScreenProps {
  project: string;
  projectName: string;
  companyId: string;
  manager: boolean;
  overview: ProjectOverview;
  packages: Overview["packages"];
  members: Overview["members"];
  tasks: Overview["tasks"];
  locations: Overview["locations"];
  request: typeof request;
  post: (path: string, body: unknown) => Promise<void>;
  refresh: () => Promise<void>;
  setError: (message: string) => void;
  navigate: (tab: Tab, options?: RouteOptions & { project?: string }) => void;
  initialFilter: DeliveryFilter;
  valuationOrder: string;
  selectedCandidate: string | null;
  initialDefect?: string;
  initialSource?: string;
}

type Loader = () => Promise<{ default: ComponentType<ScreenProps> }>;

// Adapt the few modules with specialized callbacks without importing their code eagerly.
function adapt<P extends object>(
  load: () => Promise<{ default: ComponentType<P> }>,
  props: (screen: ScreenProps) => Omit<P, keyof ScreenProps>,
): Loader {
  return async () => {
    const { default: Screen } = await load();
    return {
      default: (screen: ScreenProps) =>
        createElement(Screen, { ...screen, ...props(screen) } as P),
    };
  };
}
function route<const T extends string, const S extends string>(
  slug: S,
  label: T,
  icon: string,
  access: readonly ProjectCapability[],
  load: Loader,
): {
  slug: S;
  label: T;
  icon: string;
  access: readonly ProjectCapability[];
  load: Loader;
} {
  return { slug, label, icon, access, load };
}
export const navGroups = [
  {
    label: "Control Tower & AI",
    items: [
      route(
        "overview",
        "Overview",
        "◫",
        ["overview"],
        () => import("../components/overview"),
      ),
      route(
        "company-portfolio",
        "Company portfolio",
        "◈",
        ["administration"],
        adapt(
          () => import("../portfolio"),
          ({ navigate }) => ({
            open: (project, tab, filter) => navigate(tab, { project, filter }),
            openOrder: (
              project: string,
              tab: "Work orders" | "Contractor bills",
              order: string,
            ) => navigate(tab, { project, order }),
          }),
        ),
      ),
      route(
        "control-tower",
        "Control tower",
        "⊞",
        ["administration"],
        adapt(
          () => import("../control-tower"),
          ({ navigate }) => ({
            openProjectTab: (project, tab) => navigate(tab, { project }),
          }),
        ),
      ),
      route(
        "ai-intelligence",
        "AI intelligence",
        "✧",
        ["field"],
        () => import("../project-intelligence"),
      ),
      route(
        "enterprise-webhooks",
        "Enterprise & webhooks",
        "⚙",
        ["field"],
        async () => ({
          default: (await import("../handover-enterprise"))
            .EnterpriseAdminPanel,
        }),
      ),
      route(
        "material-supply-risk",
        "Material supply risk",
        "▲",
        ["administration"],
        adapt(
          () => import("../material-risk"),
          ({ navigate }) => ({ open: (tab) => navigate(tab) }),
        ),
      ),
      route(
        "project-time-machine",
        "Project Time Machine",
        "◷",
        ["administration"],
        () => import("../field-history"),
      ),
      route(
        "activity",
        "Activity",
        "≣",
        ["field"],
        () => import("../components/activity"),
      ),
    ],
  },
  {
    label: "Work & Planning",
    items: [
      route(
        "project-setup",
        "Project setup",
        "⚙",
        ["field"],
        () => import("../components/project-setup"),
      ),
      route(
        "reports",
        "Reports",
        "▤",
        ["field"],
        () => import("../components/reports"),
      ),
      route(
        "wbs-kanban",
        "WBS & Kanban",
        "⊞",
        ["field"],
        adapt(
          async () => ({
            default: (await import("../project-execution"))
              .ProjectExecutionWorkspace,
          }),
          () => ({ mode: "wbs-kanban" as const }),
        ),
      ),
      route(
        "issues-site-log",
        "Issues & site log",
        "⚑",
        ["field"],
        adapt(
          async () => ({
            default: (await import("../project-execution"))
              .ProjectExecutionWorkspace,
          }),
          () => ({ mode: "issues-log" as const }),
        ),
      ),
      route(
        "calendars",
        "Calendars",
        "▦",
        ["planning", "field"],
        () => import("../project-calendars"),
      ),
      route(
        "schedule",
        "Schedule",
        "⊢",
        ["scheduleRead"],
        () => import("../activity-network"),
      ),
      route(
        "attendance",
        "Attendance",
        "◎",
        ["field"],
        () => import("../attendance"),
      ),
      route(
        "productivity",
        "Productivity",
        "◔",
        ["administration"],
        () => import("../productivity"),
      ),
      route(
        "equipment",
        "Equipment",
        "⚒",
        ["field"],
        () => import("../equipment"),
      ),
      route(
        "maintenance",
        "Maintenance",
        "✦",
        ["field"],
        () => import("../maintenance"),
      ),
      route(
        "rentals",
        "Rentals",
        "◪",
        ["administration"],
        () => import("../rentals"),
      ),
    ],
  },
  {
    label: "Commercial",
    items: [
      route("boq", "Commercial", "₹", ["commercial"], () => import("../boq")),
      route(
        "estimates",
        "Estimates",
        "≈",
        ["commercial"],
        () => import("../estimates"),
      ),
      route(
        "cost-codes",
        "Cost codes",
        "#",
        ["commercial"],
        () => import("../cost-codes"),
      ),
      route(
        "budgets",
        "Budgets",
        "◩",
        ["commercial"],
        () => import("../project-budgets"),
      ),
      route(
        "expenditure",
        "Expenditure",
        "↗",
        ["commercial"],
        () => import("../expenditures"),
      ),
      route(
        "cost-forecasts",
        "Cost forecasts",
        "∿",
        ["commercial"],
        () => import("../cost-forecasts"),
      ),
      route(
        "contractors",
        "Contractors",
        "▤",
        ["commercial"],
        () => import("../contractors"),
      ),
      route(
        "contracts",
        "Contracts",
        "§",
        ["commercial"],
        () => import("../contracts"),
      ),
      route(
        "work-orders",
        "Work orders",
        "▣",
        ["commercial"],
        () => import("../work-orders"),
      ),
      route(
        "variation-orders",
        "Variation orders",
        "±",
        ["commercial"],
        () => import("../variations"),
      ),
      route(
        "measurements",
        "Measurements",
        "⌗",
        ["commercial", "field"],
        () => import("../measurements"),
      ),
      route(
        "contractor-bills",
        "Contractor bills",
        "◳",
        ["commercial"],
        () => import("../contractor-bills"),
      ),
      route(
        "payment-certification",
        "Payment certification",
        "☑",
        ["commercial"],
        () => import("../payment-certificates"),
      ),
      route(
        "payment-tracking",
        "Payment tracking",
        "⇥",
        ["commercial"],
        () => import("../payment-disbursements"),
      ),
      route(
        "final-accounts",
        "Final accounts",
        "✔",
        ["commercial"],
        () => import("../final-accounts"),
      ),
      route(
        "supplier-payments",
        "Supplier payments",
        "⇤",
        ["commercial"],
        () => import("../supplier-payments"),
      ),
      route(
        "cash-flow",
        "Cash flow",
        "⇄",
        ["commercial"],
        () => import("../cash-flow"),
      ),
      route(
        "profitability",
        "Profitability",
        "◔",
        ["commercial"],
        () => import("../profitability"),
      ),
      route(
        "reconciliation",
        "Reconciliation",
        "⚖",
        ["commercial"],
        () => import("../financial-reconciliation"),
      ),
      route(
        "contractor-performance",
        "Contractor performance",
        "★",
        ["commercial"],
        () => import("../contractor-performance"),
      ),
      route(
        "receivables",
        "Receivables",
        "↙",
        ["commercial"],
        () => import("../receivables"),
      ),
      route(
        "customer-receipts",
        "Customer receipts",
        "↓",
        ["commercial"],
        () => import("../customer-receipts"),
      ),
      route(
        "retention",
        "Retention",
        "◲",
        ["commercial"],
        () => import("../retention"),
      ),
    ],
  },
  {
    label: "Procurement & Inventory",
    items: [
      route(
        "suppliers",
        "Suppliers",
        "◇",
        ["procurement"],
        adapt(
          () => import("../contractors"),
          () => ({ kind: "supplier" as const }),
        ),
      ),
      route(
        "materials",
        "Materials",
        "◰",
        ["procurement", "field"],
        () => import("../materials"),
      ),
      route(
        "requisitions",
        "Requisitions",
        "◱",
        ["procurement", "field"],
        () => import("../requisitions"),
      ),
      route(
        "enquiries",
        "Enquiries",
        "?",
        ["procurement"],
        () => import("../rfqs"),
      ),
      route(
        "purchase-orders",
        "Purchase orders",
        "▤",
        ["procurement"],
        () => import("../purchase-orders"),
      ),
      route(
        "delivery-schedule",
        "Delivery schedule",
        "◷",
        ["procurement", "field"],
        () => import("../delivery-schedules"),
      ),
      route(
        "receiving",
        "Receiving",
        "↙",
        ["procurement", "field"],
        adapt(
          () => import("../receiving"),
          ({ navigate }) => ({
            onSchedule: () => navigate("Delivery schedule"),
          }),
        ),
      ),
      route(
        "stock",
        "Stock",
        "▦",
        ["procurement", "field"],
        () => import("../stock-dispatches"),
      ),
      route(
        "reorder-levels",
        "Reorder levels",
        "▽",
        ["procurement", "field"],
        adapt(
          () => import("../reorder"),
          ({ navigate, refresh }) => ({
            onChange: refresh,
            onRequisition: () => navigate("Requisitions"),
          }),
        ),
      ),
      route(
        "supplier-invoices",
        "Supplier invoices",
        "◳",
        ["procurement"],
        () => import("../supplier-invoices"),
      ),
    ],
  },
  {
    label: "Quality & HSE",
    items: [
      route(
        "inspections",
        "Inspections",
        "✓",
        ["quality", "field"],
        () => import("../inspections"),
      ),
      route(
        "material-tests",
        "Material tests",
        "⚗",
        ["quality", "field"],
        () => import("../material-tests"),
      ),
      route(
        "non-conformances",
        "Non-conformances",
        "!",
        ["quality", "field"],
        () => import("../nonconformances"),
      ),
      route(
        "corrective-actions",
        "Corrective actions",
        "↻",
        ["quality", "field"],
        () => import("../corrective-actions"),
      ),
      route(
        "field-defects",
        "Field defects",
        "◆",
        ["quality", "field"],
        adapt(
          () => import("../defects"),
          ({ navigate }) => ({
            onOpenCase: (defect) => navigate("Non-conformances", { defect }),
          }),
        ),
      ),
      route(
        "snag-lists",
        "Snag lists",
        "☑",
        ["quality", "field"],
        () => import("../snag-lists"),
      ),
      route(
        "safety-observations",
        "Safety observations",
        "⚑",
        ["quality", "field"],
        () => import("../safety-observations"),
      ),
      route(
        "incident-reports",
        "Incident reports",
        "⚠",
        ["quality", "field"],
        () => import("../incidents"),
      ),
      route(
        "work-permits",
        "Work permits",
        "⛨",
        ["quality", "field"],
        () => import("../work-permits"),
      ),
    ],
  },
  {
    label: "Documents",
    items: [
      route(
        "drawings",
        "Drawings",
        "▧",
        ["issuedDocuments"],
        () => import("../drawings"),
      ),
      route(
        "workflow-inbox",
        "Workflow inbox",
        "✉",
        ["administration"],
        adapt(
          () => import("../workflow-inbox"),
          ({ navigate }) => ({
            open: (candidate) => navigate("Document approvals", { candidate }),
          }),
        ),
      ),
      route(
        "document-approvals",
        "Document approvals",
        "✍",
        ["administration"],
        () => import("../document-approvals"),
      ),
      route(
        "rfis",
        "RFIs",
        "?",
        ["field"],
        () => import("../information-requests"),
      ),
      route(
        "submittals",
        "Submittals",
        "▥",
        ["field"],
        () => import("../submittals"),
      ),
      route(
        "transmittals",
        "Transmittals",
        "⇄",
        ["field"],
        () => import("../transmittals"),
      ),
      route(
        "meetings",
        "Meetings",
        "◫",
        ["field"],
        () => import("../meetings"),
      ),
    ],
  },
  {
    label: "Handover",
    items: [
      route(
        "completion-checks",
        "Completion checks",
        "✔",
        ["field"],
        () => import("../handover-checklists"),
      ),
      route(
        "warranties",
        "Warranties",
        "❖",
        ["field"],
        () => import("../warranties"),
      ),
      route(
        "certificates",
        "Certificates",
        "★",
        ["field"],
        () => import("../certificates"),
      ),
      route(
        "handover-packages",
        "Handover packages",
        "▣",
        ["field"],
        adapt(
          async () => ({
            default: (await import("../handover-enterprise"))
              .HandoverPackagesPanel,
          }),
          ({ refresh }) => ({ onArchiveChanged: refresh }),
        ),
      ),
    ],
  },
] as const;
export type WorkspaceRoute = (typeof navGroups)[number]["items"][number];
export type Tab = WorkspaceRoute["label"];
export const routes: readonly WorkspaceRoute[] =
  navGroups.flatMap<WorkspaceRoute>((group) => group.items);

export function canOpen(role: ProjectRole, route: WorkspaceRoute) {
  return route.access.some((capability) => hasCapability(role, capability));
}
export function findSection(slug: string) {
  return routes.find((route) => route.slug === slug);
}
export function legacyTab(tab?: string): Tab {
  return (
    routes.find((route) => route.label === tab || route.slug === tab)?.label ??
    "Overview"
  );
}
export function projectPath(project: string, tab: Tab) {
  const route = routes.find((r) => r.label === tab)!;
  return "/projects/" + encodeURIComponent(project) + "/" + route.slug;
}
export function projectUrl(
  project: string,
  tab: Tab,
  options: RouteOptions = {},
) {
  // Legacy payment and receipts links still read these aliases. The path is authoritative.
  if (!project)
    return tab === "Overview" ? "/" : "/?" + new URLSearchParams({ tab });
  const query = new URLSearchParams({ project, tab });
  for (const [key, value] of Object.entries(options))
    if (value) query.set(key, value);
  return projectPath(project, tab) + "?" + query;
}
