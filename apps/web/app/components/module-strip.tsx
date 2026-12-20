"use client";
import { guides } from "../lib/daily-guide";
import { help } from "../lib/task-help";
import { useLayoutEffect, useRef } from "react";
import type { WorkspaceHub } from "../lib/workspace-hubs";
import type { Tab, WorkspaceRoute } from "../lib/workspace-routes";
import type { ProjectRole } from "../../../../packages/contracts/roles";

const searchTerms: Partial<Record<Tab, string>> = {
  Overview: "home dashboard start common tasks",
  Reports: "site report daily log today progress dpr review approvals photo",
  Drawings: "plans upload latest revision issued pdf find a drawing",
  Schedule: "programme timeline gantt deadlines overdue",
  Commercial: "bill of quantities boq rates",
  "Contractor bills": "running account ra bill invoice",
  "Purchase orders": "po purchase tracking supplier order",
  "Issues & site log":
    "report daily log diary site problem shift weather workers",
  "Project setup":
    "settings add worker invite team members roles assign task locations packages",
  "AI intelligence": "ask evidence assistant find answers",
  "WBS & Kanban": "work breakdown task board",
  "Work permits": "safety permission",
  "Field defects": "quality snag repair",
  RFIs: "request information question",
  "Project Time Machine": "history previous work",
  "Control tower": "dashboard project health company money",
  Receiving:
    "log record receive delivery cement steel materials goods received grn",
  Requisitions: "request materials ask more supplies",
  "Incident reports": "report accident injury near miss",
  "Supplier payments": "pay supplier vendor",
  Receivables: "owe owes money outstanding dues unpaid invoices",
  Budgets: "money left remaining balance spending",
  Attendance: "crew people workers present time sheet",
};

const favorites: Record<ProjectRole, Tab[]> = {
  manager: ["Reports", "Drawings", "Schedule"],
  engineer: ["Issues & site log", "Drawings", "Reports"],
  client_viewer: ["Drawings", "Schedule"],
  commercial_manager: ["Commercial", "Contractor bills", "Cash flow"],
  planner: ["Schedule", "Calendars", "Drawings"],
  procurement_store: ["Purchase orders", "Receiving", "Stock"],
  qa_hse: ["Inspections", "Field defects", "Work permits"],
};

function words(text: string): string[] {
  return (
    text
      .toLowerCase()
      .replace(/[’']s\b/g, "")
      .match(/[\p{L}\p{N}]+/gu) ?? []
  );
}

// Only score routes already visible to this project role. A verb from the
// task guide or a tool name takes precedence over incidental help text.
export function matches(hubs: WorkspaceHub[], query: string) {
  if (!query.trim()) return hubs;
  const tokens = words(query);
  if (!tokens.length) return [];
  const meaningful = tokens.filter(
    (word) =>
      !/^(a|an|the|is|are|can|do|does|how|much|on|in|of|for|i|me|my|new|to|please|need|want|where|who|what|show|see)$/.test(
        word,
      ),
  );
  const keywords = meaningful.length ? meaningful : tokens;
  const phrase = tokens.join(" ");
  function score(label: Tab, group: string) {
    const name = words(label).join(" "),
      task = words(guides[label]).join(" ");
    if (name === phrase || task === phrase) return 100;
    const direct = words([label, guides[label], searchTerms[label]].join(" "));
    const extra = words([group, help[label]].join(" "));
    let total = 0;
    for (const key of keywords) {
      if (direct.includes(key)) total += 4;
      else if (direct.some((term) => term.startsWith(key))) total += 3;
      else if (extra.some((term) => term.startsWith(key))) total += 1;
      else return 0;
    }
    return total / keywords.length;
  }
  return hubs
    .map((hub) => {
      const ranked = hub.items
        .map((item) => ({ item, rank: score(item.label, hub.name) }))
        .filter((row) => row.rank > 0)
        .sort((a, b) => b.rank - a.rank);
      return {
        hub: { ...hub, items: ranked.map((row) => row.item) },
        rank: ranked[0]?.rank ?? 0,
      };
    })
    .filter((row) => row.rank)
    .sort((a, b) => b.rank - a.rank)
    .map((row) => row.hub);
}

export default function ModuleStrip({
  hubs,
  tab,
  open,
  full,
  role,
}: {
  hubs: WorkspaceHub[];
  tab: Tab;
  open: (tab: Tab) => void;
  full: boolean;
  role: ProjectRole;
}) {
  const nav = useRef<HTMLElement>(null);
  const selected = useRef<HTMLButtonElement>(null);
  const compact = !full;
  const all = hubs.flatMap((h) => h.items);
  const quick = [
    ...new Set<Tab>(["Overview", ...favorites[role], tab]),
  ].flatMap((label) => all.filter((i) => i.label === label));
  useLayoutEffect(() => {
    const node = selected.current,
      menu = nav.current;
    if (!menu) return;
    const align = () => {
      if (!node) {
        menu.scrollTop = 0;
        menu.scrollLeft = 0;
        return;
      }
      if (menu.scrollWidth > menu.clientWidth) {
        const rect = node.getBoundingClientRect(),
          box = menu.getBoundingClientRect();
        // Fractional tab widths are rounded to whole scroll pixels. Leave
        // space for the focus ring, especially on the last item after resize.
        if (rect.left < box.left + 4)
          menu.scrollLeft -= Math.ceil(box.left + 4 - rect.left);
        else if (rect.right > box.right - 4)
          menu.scrollLeft += Math.ceil(rect.right - box.right + 4);
      }
      if (
        node.offsetTop < menu.scrollTop ||
        node.offsetTop + node.offsetHeight > menu.scrollTop + menu.clientHeight
      )
        menu.scrollTop = node.offsetTop - 40;
    };
    align();
    const resize = new ResizeObserver(align);
    resize.observe(menu);
    if (node) resize.observe(node);
    window.addEventListener("resize", align);
    return () => {
      window.removeEventListener("resize", align);
      resize.disconnect();
    };
  }, [tab, full]);
  function button(item: WorkspaceRoute) {
    return (
      <button
        key={item.slug}
        title={help[item.label]}
        ref={item.label === tab ? selected : null}
        aria-current={item.label === tab ? "page" : undefined}
        onClick={() => open(item.label)}
      >
        <i aria-hidden="true">{item.icon}</i>
        {item.label}
      </button>
    );
  }
  return (
    <nav
      ref={nav}
      className={compact ? "tool-menu quick-menu" : "tool-menu directory"}
      id="project-tools"
      aria-label="Workspace modules"
    >
      {compact
        ? quick.map(button)
        : hubs.map((hub) => (
            <div key={hub.name}>
              <h2>{hub.name}</h2>
              {hub.items.map(button)}
            </div>
          ))}
      {!all.length && <p role="status">No matching tools.</p>}
    </nav>
  );
}
