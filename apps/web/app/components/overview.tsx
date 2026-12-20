"use client";
import { useState, useEffect } from "react";
import { ProjectEmail } from "./project-email";
import { useWorkspace } from "./workspace-context";
import {
  canOpen,
  routes,
  type ScreenProps,
  type Tab,
} from "../lib/workspace-routes";
import type { ProjectRole } from "../../../../packages/contracts/roles";

const actions: Record<ProjectRole, [Tab, string][]> = {
  manager: [
    ["Reports", "Open site reports"],
    ["Drawings", "Find a drawing"],
    ["Schedule", "Check the schedule"],
    ["Budgets", "View project budget"],
    ["Workflow inbox", "Open approvals"],
  ],
  engineer: [
    ["Issues & site log", "Open site diary"],
    ["Drawings", "Find a drawing"],
    ["Reports", "Report progress"],
    ["Attendance", "Check attendance"],
  ],
  client_viewer: [
    ["Drawings", "Find a drawing"],
    ["Schedule", "Check the schedule"],
  ],
  planner: [
    ["Schedule", "Check the schedule"],
    ["Calendars", "Set working days"],
    ["Drawings", "Find a drawing"],
  ],
  commercial_manager: [
    ["Commercial", "Bill of quantities"],
    ["Measurements", "Check measurements"],
    ["Contractor bills", "Open contractor bills"],
    ["Cash flow", "Review cash flow"],
  ],
  procurement_store: [
    ["Requisitions", "Review requests"],
    ["Purchase orders", "Track purchase orders"],
    ["Receiving", "Record deliveries"],
    ["Stock", "Check stock"],
  ],
  qa_hse: [
    ["Inspections", "Open inspections"],
    ["Field defects", "Review defects"],
    ["Work permits", "Check permits"],
    ["Drawings", "Find a drawing"],
  ],
};
const trim = (value: string) =>
  value.replace(/(\.\d*?)0+$/, "$1").replace(/\.$/, "");
function percent(approved: string, planned: string) {
  const scaled = (value: string) => {
    const [whole, fraction = ""] = value.split(".");
    return BigInt(whole + fraction.padEnd(3, "0"));
  };
  const total = scaled(planned);
  if (total <= 0n) return "0%";
  const filled = scaled(approved);
  return filled >= total ? "100%" : String((filled * 100n) / total) + "%";
}
export default function Overview({
  overview: data,
  navigate,
  project,
  request,
}: ScreenProps) {
  const [lateOnly, showLate] = useState(false);
  const { ws } = useWorkspace();
  const [upcoming, showUpcoming] = useState(false);
  const today = data.projectDate;
  const limit = today
    ? new Date(Date.parse(today + "T00:00:00Z") + 7 * 86400000)
        .toISOString()
        .slice(0, 10)
    : "";
  const soon = data.tasks.filter(
    (t) => !!today && t.due >= today && t.due < limit,
  );
  useEffect(() => {
    const hash = location.hash.slice(1);
    if (/^task-[a-f0-9-]{36}$/.test(hash))
      document.getElementById(hash)?.scrollIntoView({ block: "center" });
  }, []);
  const manager = data.role === "manager",
    field = manager || data.role === "engineer";
  const pending = data.reports.filter(
    (r) =>
      (!manager || !r.own) && r.status === (manager ? "submitted" : "returned"),
  );
  const late = data.tasks.filter((t) => t.overdue);
  const tasks = lateOnly ? late : upcoming ? soon : data.tasks;
  const links = actions[data.role].filter(([tab]) =>
    routes.some((r) => r.label === tab && canOpen(data.role, r)),
  );
  const setup = manager && !data.archived && !data.tasks.length;
  const canFilter = field && (late.length > 0 || lateOnly);
  return (
    <>
      <div className="home-layout">
        <div>
          {setup && (
            <section className="first-work">
              <h2>Assign your first task</h2>
              <p>Start with the team, site locations and work packages.</p>
              <button
                className="btn-3d-primary"
                onClick={() => navigate("Project setup")}
              >
                Set up this project
              </button>
            </section>
          )}
          {field && pending.length > 0 && (
            <section className="attention">
              <div>
                <p className="kicker">
                  {manager ? "Needs review" : "Returned for changes"}
                </p>
                <h2>
                  {pending.length}{" "}
                  {pending.length === 1 ? "site report" : "site reports"}{" "}
                  {manager ? "awaiting review" : "to correct"}
                </h2>
                <p>
                  {pending[0].task} · {trim(pending[0].quantity)}{" "}
                  {pending[0].unit}
                  {pending.length > 1
                    ? " and " + (pending.length - 1) + " more"
                    : ""}
                </p>
              </div>
              <button onClick={() => navigate("Reports")}>
                {manager ? "Review reports" : "View feedback"}{" "}
                <span aria-hidden="true">→</span>
              </button>
            </section>
          )}
          {field && data.tasks.length > 0 && (
            <div className="day-choices" role="group" aria-label="Task dates">
              <button
                aria-pressed={!upcoming && !lateOnly}
                onClick={() => {
                  showLate(false);
                  showUpcoming(false);
                }}
              >
                All work <b>{data.tasks.length}</b>
              </button>
              {today && (
                <button
                  aria-pressed={upcoming}
                  onClick={() => {
                    showLate(false);
                    showUpcoming(!upcoming);
                  }}
                >
                  Next 7 days <b>{soon.length}</b>
                </button>
              )}
              {canFilter && (
                <button
                  aria-pressed={lateOnly}
                  onClick={() => {
                    showUpcoming(false);
                    showLate(!lateOnly);
                  }}
                >
                  {lateOnly ? "Show all tasks" : late.length + " overdue"}
                </button>
              )}
            </div>
          )}
          <section className="work-list">
            <div className="section-head">
              <h2>
                {data.role === "engineer" ? "My tasks" : "Project tasks"}{" "}
                <small>{data.tasks.length}</small>
              </h2>
            </div>
            {!tasks.length ? (
              <p>
                {lateOnly
                  ? "No overdue tasks."
                  : upcoming
                    ? "Nothing due in the next seven days."
                    : setup
                      ? "Assigned tasks will appear here."
                      : "No tasks assigned yet."}
              </p>
            ) : (
              tasks.map((t) => (
                <article className="task" id={"task-" + t.id} key={t.id}>
                  <div className="split">
                    <h3>{t.name}</h3>
                    <span className={t.overdue ? "late" : "date"}>
                      {t.overdue ? "Overdue · " : "Due "}
                      {t.due}
                    </span>
                  </div>
                  {t.location && (
                    <p>
                      {t.location} · {t.package}
                    </p>
                  )}
                  <div className="bar" aria-hidden="true">
                    <span style={{ width: percent(t.approved, t.planned) }} />
                  </div>
                  <div className="split">
                    <span>
                      {trim(t.approved)} / {trim(t.planned)} {t.unit}
                    </span>
                    <small>Approved / planned</small>
                  </div>
                </article>
              ))
            )}
          </section>
        </div>
        <div>
          <section className="overview-actions" aria-label="Common tasks">
            <h2>Common tasks</h2>
            {manager && !data.archived && (
              <ProjectEmail
                key={project + ":" + ws.user.id}
                expectedSender={ws.user.id}
                project={project}
                request={request}
              />
            )}
            {links.map(([tab, label]) => (
              <button className="quiet" key={tab} onClick={() => navigate(tab)}>
                {label}
                <span aria-hidden="true">→</span>
              </button>
            ))}
          </section>
          {field && (
            <section className="home-summary">
              <h2>Site reports</h2>
              {(["submitted", "approved", "returned"] as const).map(
                (status) => (
                  <div className="split" key={status}>
                    <span>
                      {
                        {
                          submitted: "Awaiting review",
                          approved: "Approved",
                          returned: "Returned",
                        }[status]
                      }
                    </span>
                    <strong>
                      {data.reports.filter((r) => r.status === status).length}
                    </strong>
                  </div>
                ),
              )}
              {!data.reports.length && (
                <p>
                  {manager
                    ? "Reports from the site team will appear here."
                    : "Use Capture in the mobile app to send your first report."}
                </p>
              )}
            </section>
          )}
          {!!data.reorderAlerts?.length && (
            <section className="home-summary">
              <h2>Low warehouse stock</h2>
              {data.reorderAlerts.map((a) => (
                <p key={JSON.stringify([a.warehouse_code, a.code])}>
                  {a.warehouse_code} · {a.code} · {a.on_hand} {a.unit} on hand ·
                  Reorder point {a.minimum}
                </p>
              ))}
              <button
                className="quiet"
                onClick={() => navigate("Reorder levels")}
              >
                Review reorder alerts
              </button>
            </section>
          )}
        </div>
      </div>
    </>
  );
}
