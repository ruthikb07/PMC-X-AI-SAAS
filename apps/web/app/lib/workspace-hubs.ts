import type { ProjectRole } from "../../../../packages/contracts/roles";
import {
  canOpen,
  navGroups,
  type Tab,
  type WorkspaceRoute,
} from "./workspace-routes";

const hubs = [
  {
    name: "Control Tower",
    entry: "Control tower",
    icon: "M3 20h4v-6H3zm7 0h4V4h-4zm7 0h4V9h-4z",
  },
  {
    name: "Planning",
    entry: "Schedule",
    icon: "M3 6h18v15H3z M7 3v6m10-6v6M3 11h18",
  },
  {
    name: "Commercial",
    entry: "Contractor bills",
    icon: "M3 8h18v12H3z M8 8V5h8v3 M3 12q9 5 18 0",
  },
  {
    name: "Procurement",
    entry: "Purchase orders",
    icon: "M2 4h3l3 12h11l3-9H6 M9 20h1m7 0h1",
  },
  {
    name: "Vault & QA",
    entry: "Drawings",
    icon: "M3 6h7l2 3h9v11H3z M8 14l3 3 5-6",
  },
  { name: "Field", entry: "Reports", icon: "M4 20l7-16h2l7 16 M7 15h10" },
] as const;

function groupHub(group: string, tab: Tab) {
  switch (group) {
    case "Control Tower & AI":
      return "Control Tower";
    case "Procurement & Inventory":
      return "Procurement";
    case "Commercial":
      return "Commercial";
    case "Work & Planning":
      return [
        "Reports",
        "Attendance",
        "Issues & site log",
        "Equipment",
        "Maintenance",
        "Rentals",
        "Productivity",
      ].includes(tab)
        ? "Field"
        : "Planning";
    default:
      return "Vault & QA";
  }
}

export function workspaceHubs(role: ProjectRole) {
  const modules = navGroups.flatMap<{ hub: string; route: WorkspaceRoute }>(
    (group) =>
      group.items
        .filter((route) => canOpen(role, route))
        .map((route) => ({ hub: groupHub(group.label, route.label), route })),
  );
  return hubs.flatMap((hub) => {
    const items = modules
      .filter((item) => item.hub === hub.name)
      .map((item) => item.route);
    const entry = items.find((item) => item.label === hub.entry) ?? items[0];
    return entry ? [{ ...hub, entry, items }] : [];
  });
}
export type WorkspaceHub = ReturnType<typeof workspaceHubs>[number];
