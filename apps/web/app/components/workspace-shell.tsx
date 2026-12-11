"use client";
import dynamic from "next/dynamic";
import { useEffect, useRef, useState, useCallback } from "react";
import { useWorkspace } from "./workspace-context";
import Sidebar from "./sidebar";
import {
  canOpen,
  routes,
  type RouteOptions,
  type Tab,
  type ProjectOverview,
  type ScreenProps,
} from "../lib/workspace-routes";
import { ApiError } from "../lib/api-client";

const loading = () => <p role="status">Loading module…</p>;
const Setup = dynamic(() => import("./project-setup"), { loading });
const IssuedDrawings = dynamic(
  () => import("./read-only").then((m) => m.IssuedDrawings),
  { loading },
);
const ClientSchedule = dynamic(
  () => import("./read-only").then((m) => m.ClientSchedule),
  { loading },
);
const screens = new Map(
  routes.map((route) => [
    route.label,
    dynamic<ScreenProps>(route.load, { loading }),
  ]),
);

export default function WorkspaceShell({
  projectId = "",
  tab,
  options = {},
}: {
  projectId?: string;
  tab: Tab;
  options?: RouteOptions;
}) {
  const { ws, navigate, request, removeProject, notice } = useWorkspace();
  const [data, setData] = useState<ProjectOverview | null>(null);
  const [error, setError] = useState("");
  const active = ws.projects.find((p) => p.id === projectId);
  const project = active?.id ?? "";
  const base = "/v1/projects/" + project;
  const role = data?.role ?? active?.role ?? "engineer";
  const manager = role === "manager";
  const route = routes.find((r) => r.label === tab)!;
  const allowed = canOpen(role, route);
  const first = useRef(ws.projects[0]);
  const version = useRef(0);
  const remove = useRef(removeProject);
  remove.current = removeProject;
  useEffect(() => {
    if (!project && first.current && !notice) {
      const target = first.current;
      navigate(
        target.id,
        !projectId && canOpen(target.role, route) ? tab : "Overview",
        undefined,
        true,
      );
    } else if (project && !allowed)
      navigate(project, "Overview", undefined, true);
  }, [projectId, project, tab, allowed, navigate, route, notice]);

  const refresh = useCallback(
    async (signal?: AbortSignal) => {
      if (!project) return;
      const attempt = ++version.current;
      try {
        const next = await request<ProjectOverview>(base, undefined, signal);
        if (attempt === version.current) {
          setData(next);
          setError("");
        }
      } catch (e) {
        if (attempt !== version.current || signal?.aborted) return;
        if (e instanceof ApiError && (e.status === 403 || e.status === 404)) {
          setData(null);
          remove.current(project, e.message);
        }
        setError((e as Error).message);
        throw e;
      }
    },
    [base, project, request],
  );

  useEffect(() => {
    if (!project) return;
    const controller = new AbortController();
    const update = () => void refresh(controller.signal).catch(() => {});
    update();
    const timer = setInterval(update, 30000);
    window.addEventListener("focus", update);
    return () => {
      ++version.current;
      controller.abort();
      clearInterval(timer);
      window.removeEventListener("focus", update);
    };
  }, [project, refresh]);

  async function post(path: string, body: unknown) {
    await request(base + path, body);
    await refresh();
  }
  if ((!project && first.current && !notice) || (project && !allowed))
    return <main aria-live="polite">Opening workspace…</main>;
  const Screen =
    tab === "Drawings" && role !== "manager" && role !== "engineer"
      ? IssuedDrawings
      : tab === "Schedule" && role === "client_viewer"
        ? ClientSchedule
        : screens.get(tab)!;
  return (
    <div className="shell">
      <Sidebar project={project} role={role} tab={tab} setError={setError} />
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
                onChange={(e) => navigate(e.target.value, tab)}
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
          {(error || notice) && <p role="alert">{error || notice}</p>}
          {!project && (
            <p>
              Create a company and project, or join a project with an
              invitation.
            </p>
          )}
          {!project && (
            <Setup
              overview={null}
              manager={false}
              project=""
              post={post}
              refresh={refresh}
              setError={setError}
            />
          )}
          {data && active && (
            <Screen
              key={project}
              project={project}
              manager={manager}
              projectName={active.name}
              companyId={data.companyId ?? active.companyId ?? ""}
              overview={data}
              members={data.members}
              packages={data.packages}
              locations={data.locations}
              tasks={data.tasks}
              request={request}
              refresh={refresh}
              post={post}
              setError={setError}
              navigate={(label, { project: id = project, ...settings } = {}) =>
                navigate(id, label, settings)
              }
              initialFilter={options.filter ?? "all"}
              valuationOrder={options.order ?? ""}
              selectedCandidate={options.candidate ?? null}
              initialDefect={options.defect}
            />
          )}
          {project && !data && !error && (
            <p aria-live="polite">Loading project…</p>
          )}
        </main>
      </div>
    </div>
  );
}
