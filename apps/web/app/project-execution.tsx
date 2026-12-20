"use client";
import { NextStep } from "./components/next-step";
import { useTaskChoice } from "./components/task-choice";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from "react";
import type { Request } from "./rfqs";

type ExecutionState = {
  projectDate: string;
  role: string;
  archived?: boolean;
  wbsNodes: {
    id: string;
    parent_id: string | null;
    code: string;
    title: string;
    cost_code: string | null;
    sort_order: number;
    actor_name: string;
  }[];
  tasks: {
    id: string;
    name: string;
    assignee: string;
    assignee_name: string;
    location_name: string;
    package_name: string;
    unit: string;
    planned: string;
    approved: string;
    due: string;
    board_column: string;
    priority: string;
    wbs_node_id: string | null;
  }[];
  subtasks: {
    id: string;
    task_id: string;
    title: string;
    assignee_name: string | null;
    due_on: string | null;
    completed: boolean;
  }[];
  boardEvents: {
    id: string;
    task_id: string;
    from_column: string | null;
    to_column: string;
    reason: string;
    actor_name: string;
    created_at: string;
  }[];
  issues: {
    id: string;
    number: number;
    code: string;
    title: string;
    description: string;
    category: string;
    severity: string;
    status: string;
    location_name: string;
    package_name: string;
    wbs_code: string | null;
    owner_name: string | null;
    actor_name: string;
    due_on: string | null;
    photo_key: string | null;
  }[];
  issueEvents: {
    id: string;
    issue_id: string;
    action: string;
    note: string;
    actor_name: string;
    created_at: string;
  }[];
  siteInstructions: {
    id: string;
    number: number;
    code: string;
    title: string;
    body: string;
    issued_on: string;
    status: string;
    location_name: string;
    package_name: string;
    wbs_code: string | null;
    document_name: string | null;
    document_revision: number | null;
    issuer_name: string;
    recipient_name: string;
  }[];
  instructionEvents: {
    id: string;
    instruction_id: string;
    action: string;
    response_note: string;
    actor_name: string;
    created_at: string;
  }[];
  workLogs: {
    id: string;
    log_date: string;
    shift: string;
    weather: string;
    crew_count: number;
    equipment_count: number;
    summary: string;
    hindrance_notes: string;
    location_name: string;
    package_name: string;
    actor_name: string;
  }[];
  comments: {
    id: string;
    entity_type: string;
    entity_id: string;
    body: string;
    actor_name: string;
    created_at: string;
  }[];
  members: { id: string; name: string; role: string }[];
  locations: { id: string; name: string }[];
  packages: { id: string; name: string }[];
  documents: { id: string; name: string; revision: number }[];
  costCodes: { code: string; name: string }[];
};

type GraphData = {
  generatedAt: string;
  summary: {
    nodeCount: number;
    edgeCount: number;
    byKind: Record<string, number>;
  };
  nodes: {
    id: string;
    kind: string;
    code: string;
    label: string;
    status: string;
  }[];
  edges: { from: string; to: string; relation: string }[];
};

const boardColumns = [
  "backlog",
  "todo",
  "in_progress",
  "review",
  "blocked",
  "done",
] as const;

export function ProjectExecutionWorkspace({
  mode,
  project,
  manager,
  request,
}: {
  mode: "wbs-kanban" | "issues-log";
  project: string;
  manager: boolean;
  request: Request;
}) {
  const steps = useTaskChoice("log");
  const base = `/v1/projects/${project}/execution`;
  const [data, setData] = useState<ExecutionState | null>(null);
  const [graph, setGraph] = useState<GraphData | null>(null);
  const [showGraph, setShowGraph] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  // WBS state
  const [wbsCode, setWbsCode] = useState("WBS-1.1");
  const [wbsTitle, setWbsTitle] = useState("");
  const [wbsParent, setWbsParent] = useState("");
  const [wbsLocation, setWbsLocation] = useState("");
  const [wbsPackage, setWbsPackage] = useState("");
  const [wbsCostCode, setWbsCostCode] = useState("");

  // Subtask & Kanban state
  const [subTaskId, setSubTaskId] = useState("");
  const [subTitle, setSubTitle] = useState("");
  const [subAssignee, setSubAssignee] = useState("");

  // Issues & Site instructions & Work log & Collaboration state
  const [issueCode, setIssueCode] = useState("ISS-101");
  const [issueTitle, setIssueTitle] = useState("");
  const [issueDesc, setIssueDesc] = useState("");
  const [issueCategory, setIssueCategory] = useState("site");
  const [issueSeverity, setIssueSeverity] = useState("medium");
  const [issueLoc, setIssueLoc] = useState("");
  const [issuePkg, setIssuePkg] = useState("");
  const [issueWbs, setIssueWbs] = useState("");
  const [issueOwner, setIssueOwner] = useState("");

  const [siCode, setSiCode] = useState("SI-101");
  const [siTitle, setSiTitle] = useState("");
  const [siBody, setSiBody] = useState("");
  const [siRecipient, setSiRecipient] = useState("");
  const [siLoc, setSiLoc] = useState("");
  const [siPkg, setSiPkg] = useState("");
  const [siDoc, setSiDoc] = useState("");

  const [logDate, setLogDate] = useState<string | null>(null);
  const [shift, setShift] = useState("");
  const logAttempt = useRef<{ key: string; operation: string } | null>(null);
  const [logWeather, setLogWeather] = useState("");
  const [logCrew, setLogCrew] = useState("");
  const [logEquip, setLogEquip] = useState("");
  const [logSummary, setLogSummary] = useState("");
  const [logLoc, setLogLoc] = useState("");
  const [logPkg, setLogPkg] = useState("");

  const [commentEntity, setCommentEntity] = useState("");
  const [commentBody, setCommentBody] = useState("");
  const [commentMention, setCommentMention] = useState("");

  const load = useCallback(async () => {
    setError("");
    const state = await request<ExecutionState>(base);
    setData(state);
    if (!wbsLocation && state.locations[0])
      setWbsLocation(state.locations[0].id);
    if (!wbsPackage && state.packages[0]) setWbsPackage(state.packages[0].id);
    if (state.locations.length === 1) setIssueLoc(state.locations[0].id);
    if (state.packages.length === 1) setIssuePkg(state.packages[0].id);
    if (state.locations.length === 1) setSiLoc(state.locations[0].id);
    if (state.packages.length === 1) setSiPkg(state.packages[0].id);
    if (state.locations.length === 1) setLogLoc(state.locations[0].id);
    if (state.packages.length === 1) setLogPkg(state.packages[0].id);
    if (!subTaskId && state.tasks[0]) setSubTaskId(state.tasks[0].id);
    if (!siRecipient && state.members[0]) setSiRecipient(state.members[0].id);
    if (!commentEntity && state.tasks[0])
      setCommentEntity(`task:${state.tasks[0].id}`);
  }, [
    base,
    request,
    wbsLocation,
    wbsPackage,
    subTaskId,
    siRecipient,
    commentEntity,
  ]);

  useEffect(() => {
    void load().catch((e) => setError((e as Error).message));
  }, [load]);

  async function runAction(fn: () => Promise<void>) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await fn();
      await load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function onCreateWbs(e: FormEvent) {
    e.preventDefault();
    await runAction(async () => {
      await request(`${base}/wbs`, {
        operation: crypto.randomUUID(),
        parentId: wbsParent || null,
        code: wbsCode,
        title: wbsTitle,
        locationId: wbsLocation || null,
        packageId: wbsPackage || null,
        costCode: wbsCostCode || null,
        sortOrder: (data?.wbsNodes.length ?? 0) + 1,
      });
      setWbsTitle("");
      setNotice(`WBS node ${wbsCode} saved.`);
    });
  }

  async function onCreateSubtask(e: FormEvent) {
    e.preventDefault();
    if (!subTaskId) return;
    await runAction(async () => {
      await request(`${base}/subtasks`, {
        operation: crypto.randomUUID(),
        taskId: subTaskId,
        title: subTitle,
        assignee: subAssignee || null,
        dueOn: null,
        sortOrder: (data?.subtasks.length ?? 0) + 1,
      });
      setSubTitle("");
      setNotice("Subtask added.");
    });
  }

  async function onToggleSubtask(id: string, completed: boolean) {
    await runAction(async () => {
      await request(`${base}/subtasks/${id}/toggle`, { completed: !completed });
      setNotice(`Subtask marked ${!completed ? "complete" : "open"}.`);
    });
  }

  async function onMoveKanban(taskId: string, toColumn: string) {
    await runAction(async () => {
      await request(`${base}/kanban`, {
        operation: crypto.randomUUID(),
        taskId,
        toColumn,
        priority: "medium",
        wbsNodeId:
          data?.tasks.find((t) => t.id === taskId)?.wbs_node_id ?? null,
        reason: `Board column changed to ${toColumn}`,
      });
      setNotice(`Task moved to ${toColumn}.`);
    });
  }

  async function onCreateIssue(e: FormEvent) {
    e.preventDefault();
    await runAction(async () => {
      await request(`${base}/issues`, {
        operation: crypto.randomUUID(),
        code: issueCode,
        title: issueTitle,
        description: issueDesc,
        category: issueCategory,
        severity: issueSeverity,
        locationId: issueLoc,
        packageId: issuePkg,
        wbsNodeId: issueWbs || null,
        ownerId: issueOwner || null,
        dueOn: null,
      });
      setIssueTitle("");
      setIssueDesc("");
      setNotice(`Issue ${issueCode} opened.`);
    });
  }

  async function onIssueTransition(issueId: string, action: string) {
    await runAction(async () => {
      await request(`${base}/issues/${issueId}/events`, {
        operation: crypto.randomUUID(),
        action,
        note: `Updated issue state to ${action}`,
        nextOwnerId: null,
      });
      setNotice(`Issue updated (${action}).`);
    });
  }

  async function onCreateInstruction(e: FormEvent) {
    e.preventDefault();
    const docEntry = data?.documents.find((d) => d.id === siDoc);
    await runAction(async () => {
      await request(`${base}/site-instructions`, {
        operation: crypto.randomUUID(),
        code: siCode,
        title: siTitle,
        body: siBody,
        issuedOn: data?.projectDate,
        locationId: siLoc,
        packageId: siPkg,
        wbsNodeId: null,
        documentId: docEntry ? docEntry.id : null,
        documentRevision: docEntry ? docEntry.revision : null,
        recipientId: siRecipient,
      });
      setSiTitle("");
      setSiBody("");
      setNotice(`Site instruction ${siCode} issued.`);
    });
  }

  async function onInstructionAction(sid: string, action: string) {
    await runAction(async () => {
      await request(`${base}/site-instructions/${sid}/events`, {
        operation: crypto.randomUUID(),
        action,
        responseNote: `Instruction ${action} recorded`,
      });
      setNotice(`Site instruction ${action}.`);
    });
  }

  async function onCreateWorkLog(e: FormEvent) {
    e.preventDefault();
    await runAction(async () => {
      const entry = {
        logDate: logDate ?? data?.projectDate,
        shift,
        locationId: logLoc,
        packageId: logPkg,
        wbsNodeId: null,
        weather: logWeather,
        crewCount: Number(logCrew),
        equipmentCount: Number(logEquip),
        summary: logSummary,
        hindranceNotes: "",
        reportId: null,
      };
      const key = JSON.stringify(entry);
      if (logAttempt.current?.key !== key)
        logAttempt.current = { key, operation: crypto.randomUUID() };
      await request(`${base}/work-logs`, {
        ...entry,
        operation: logAttempt.current.operation,
      });
      logAttempt.current = null;
      setLogDate(null);
      setShift("");
      setLogCrew("");
      setLogEquip("");
      setLogWeather("");
      setLogSummary("");
      setNotice("Daily work log saved.");
    });
  }

  async function onPostComment(e: FormEvent) {
    e.preventDefault();
    const [entityType, entityId] = commentEntity.split(":");
    if (!entityType || !entityId) return;
    await runAction(async () => {
      await request(`${base}/comments`, {
        operation: crypto.randomUUID(),
        entityType,
        entityId,
        parentCommentId: null,
        body: commentBody,
        mentionedUserIds: commentMention ? [commentMention] : [],
      });
      setCommentBody("");
      setNotice("Collaboration note posted.");
    });
  }

  async function onLoadGraph() {
    setBusy(true);
    setError("");
    try {
      const g = await request<GraphData>(`${base}/graph`);
      setGraph(g);
      setShowGraph(true);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const locked = Boolean(data?.archived);
  const entityOptions: { key: string; label: string }[] = [
    ...(data?.tasks.map((t) => ({
      key: `task:${t.id}`,
      label: `Task · ${t.name}`,
    })) ?? []),
    ...(data?.issues.map((i) => ({
      key: `issue:${i.id}`,
      label: `Issue · ${i.code} ${i.title}`,
    })) ?? []),
    ...(data?.siteInstructions.map((s) => ({
      key: `site_instruction:${s.id}`,
      label: `Site Instruction · ${s.code} ${s.title}`,
    })) ?? []),
    ...(data?.wbsNodes.map((w) => ({
      key: `wbs:${w.id}`,
      label: `WBS · ${w.code} ${w.title}`,
    })) ?? []),
  ];

  const graphButton = (
    <button
      type="button"
      className="quiet"
      disabled={busy}
      onClick={() => void onLoadGraph()}
    >
      {mode === "wbs-kanban"
        ? "Inspect relationship graph"
        : "Show linked records"}
    </button>
  );
  const connections = showGraph && graph && (
    <div className="card">
      <h3>Unified project relationship graph</h3>
      <p>
        Nodes: {graph.summary.nodeCount} · Edges: {graph.summary.edgeCount}
      </p>
      <div className="action-row">
        {Object.entries(graph.summary.byKind).map(([kind, count]) => (
          <span key={kind} className="badge">
            {kind}: {count}
          </span>
        ))}
      </div>
      <ul>
        {graph.edges.slice(0, 20).map((e, idx) => (
          <li key={idx}>
            {e.from} —[{e.relation}]→ {e.to}
          </li>
        ))}
      </ul>
    </div>
  );
  return (
    <section className="panel boq safety-register">
      <div className="action-row">
        <div>
          <h2 className={mode === "issues-log" ? "diary-title" : undefined}>
            {mode === "wbs-kanban"
              ? "WBS hierarchy, Kanban board & relationship graph"
              : "Site diary and issues"}
          </h2>
        </div>
        {mode === "wbs-kanban" && graphButton}
      </div>
      {error && (
        <p role="alert" className="notice">
          {error}
        </p>
      )}
      {notice && (
        <p role="status" className="ok">
          {notice}
        </p>
      )}
      {locked && <p className="notice">Project is archived read-only.</p>}

      {mode === "wbs-kanban" && connections}

      {mode === "wbs-kanban" && data && (
        <>
          <div className="grid">
            {manager && !locked && (
              <form className="card" onSubmit={(e) => void onCreateWbs(e)}>
                <h3>Add WBS node</h3>
                <label>
                  WBS code
                  <input
                    value={wbsCode}
                    onChange={(e) => setWbsCode(e.target.value)}
                    required
                  />
                </label>
                <label>
                  WBS title
                  <input
                    value={wbsTitle}
                    onChange={(e) => setWbsTitle(e.target.value)}
                    required
                  />
                </label>
                <label>
                  Parent WBS node
                  <select
                    value={wbsParent}
                    onChange={(e) => setWbsParent(e.target.value)}
                  >
                    <option value="">Root level</option>
                    {data.wbsNodes.map((w) => (
                      <option key={w.id} value={w.id}>
                        {w.code} · {w.title}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Linked cost code
                  <select
                    value={wbsCostCode}
                    onChange={(e) => setWbsCostCode(e.target.value)}
                  >
                    <option value="">Optional cost code</option>
                    {data.costCodes.map((c) => (
                      <option key={c.code} value={c.code}>
                        {c.code} · {c.name}
                      </option>
                    ))}
                  </select>
                </label>
                <button type="submit" disabled={busy}>
                  Save WBS node
                </button>
              </form>
            )}

            {!locked && (
              <form className="card" onSubmit={(e) => void onCreateSubtask(e)}>
                <h3>Add task subtask</h3>
                <label>
                  Parent task
                  <select
                    value={subTaskId}
                    onChange={(e) => setSubTaskId(e.target.value)}
                  >
                    {data.tasks.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Subtask title
                  <input
                    value={subTitle}
                    onChange={(e) => setSubTitle(e.target.value)}
                    required
                  />
                </label>
                <label>
                  Subtask owner
                  <select
                    value={subAssignee}
                    onChange={(e) => setSubAssignee(e.target.value)}
                  >
                    <option value="">Unassigned</option>
                    {data.members.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.name} ({m.role})
                      </option>
                    ))}
                  </select>
                </label>
                <button type="submit" disabled={busy || !subTaskId}>
                  Add subtask
                </button>
              </form>
            )}
          </div>

          <div className="card">
            <h3>WBS breakdown ({data.wbsNodes.length})</h3>
            {data.wbsNodes.map((w) => (
              <div key={w.id}>
                <strong>{w.code}</strong> · {w.title}{" "}
                {w.cost_code ? `(${w.cost_code})` : ""}
              </div>
            ))}
          </div>

          <h3>Kanban board</h3>
          <div className="grid">
            {boardColumns.map((col) => (
              <div key={col} className="card">
                <h4>
                  {col.replace("_", " ")} (
                  {data.tasks.filter((t) => t.board_column === col).length})
                </h4>
                {data.tasks
                  .filter((t) => t.board_column === col)
                  .map((t) => (
                    <article key={t.id} className="card">
                      <strong>{t.name}</strong>
                      <p>
                        {t.location_name} · {t.package_name} · {t.approved}/
                        {t.planned} {t.unit}
                      </p>
                      <p>Owner: {t.assignee_name}</p>
                      <ul>
                        {data.subtasks
                          .filter((s) => s.task_id === t.id)
                          .map((s) => (
                            <li key={s.id}>
                              <button
                                type="button"
                                className="quiet"
                                disabled={busy || locked}
                                onClick={() =>
                                  void onToggleSubtask(s.id, s.completed)
                                }
                              >
                                {s.completed ? "[x]" : "[ ]"} {s.title}
                              </button>
                            </li>
                          ))}
                      </ul>
                      {!locked && (
                        <label>
                          Move column
                          <select
                            aria-label={`Move ${t.name} column`}
                            value={t.board_column}
                            onChange={(e) =>
                              void onMoveKanban(t.id, e.target.value)
                            }
                          >
                            {boardColumns.map((c) => (
                              <option key={c} value={c}>
                                {c}
                              </option>
                            ))}
                          </select>
                        </label>
                      )}
                    </article>
                  ))}
              </div>
            ))}
          </div>
        </>
      )}

      {mode === "issues-log" && data && (
        <>
          {(!data.locations.length || !data.packages.length) && !locked && (
            <p role="status">
              A manager needs to add a site location and a work package in
              Project setup before you can save entries.
              <NextStep to="Project setup" />
            </p>
          )}
          {steps.picker({
            log: [
              "Site diary",
              "Record conditions for this shift. Use Reports for quantities and photos of completed work.",
            ],
            issues: [
              "Issues",
              "Describe a problem and where it happened. Check the list below for existing issues.",
            ],
            instructions: [
              "Instructions",
              manager
                ? "Choose a recipient and give a clear instruction. Check its acknowledgment below."
                : "Check instructions sent to you and acknowledge them after reading.",
            ],
            links: [
              "Related work",
              "See how tasks, drawings and other records are connected.",
            ],
            comments: [
              "Discussion",
              "Choose the subject first so the team can find your note later.",
            ],
          })}
          {steps.show("links") && (
            <>
              {graphButton}
              {connections}
            </>
          )}
          <div className="site-forms">
            {" "}
            {!locked && (
              <form
                hidden={!steps.show("log")}
                className="card"
                onSubmit={(e) => void onCreateWorkLog(e)}
              >
                <h3>Daily site work log</h3>
                <label>
                  Log date
                  <input
                    type="date"
                    required
                    value={logDate ?? data.projectDate ?? ""}
                    onChange={(e) => setLogDate(e.target.value)}
                  />
                </label>
                <label>
                  Shift
                  <select
                    required
                    value={shift}
                    onChange={(e) => setShift(e.target.value)}
                  >
                    <option value="">Choose shift</option>
                    <option value="day">Day</option>
                    <option value="night">Night</option>
                    <option value="extended">Extended</option>
                  </select>
                </label>
                <label>
                  Log location
                  <select
                    required
                    value={logLoc}
                    onChange={(e) => setLogLoc(e.target.value)}
                  >
                    <option value="">Choose one</option>
                    {data.locations.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Log package
                  <select
                    required
                    value={logPkg}
                    onChange={(e) => setLogPkg(e.target.value)}
                  >
                    <option value="">Choose one</option>
                    {data.packages.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Weather condition
                  <input
                    maxLength={80}
                    value={logWeather}
                    onChange={(e) => setLogWeather(e.target.value)}
                    required
                  />
                </label>
                <label>
                  Crew count
                  <input
                    type="number"
                    min="0"
                    max="50000"
                    value={logCrew}
                    onChange={(e) => setLogCrew(e.target.value)}
                    required
                  />
                </label>
                <label>
                  Equipment count
                  <input
                    type="number"
                    min="0"
                    max="10000"
                    value={logEquip}
                    onChange={(e) => setLogEquip(e.target.value)}
                    required
                  />
                </label>
                <label>
                  Work summary
                  <textarea
                    value={logSummary}
                    onChange={(e) => setLogSummary(e.target.value)}
                    required
                  />
                </label>
                <button type="submit" disabled={busy}>
                  Record work log
                </button>
              </form>
            )}
            {!locked && (
              <form
                hidden={!steps.show("issues")}
                className="card"
                onSubmit={(e) => void onCreateIssue(e)}
              >
                <h3>Raise project or field issue</h3>
                <label>
                  Issue code
                  <input
                    value={issueCode}
                    onChange={(e) => setIssueCode(e.target.value)}
                    required
                  />
                </label>
                <label>
                  Issue title
                  <input
                    value={issueTitle}
                    onChange={(e) => setIssueTitle(e.target.value)}
                    required
                  />
                </label>
                <label>
                  Issue description
                  <textarea
                    value={issueDesc}
                    onChange={(e) => setIssueDesc(e.target.value)}
                    required
                  />
                </label>
                <label>
                  Category
                  <select
                    value={issueCategory}
                    onChange={(e) => setIssueCategory(e.target.value)}
                  >
                    <option value="site">Site</option>
                    <option value="design">Design</option>
                    <option value="commercial">Commercial</option>
                    <option value="supply">Supply</option>
                    <option value="coordination">Coordination</option>
                    <option value="safety">Safety</option>
                  </select>
                </label>
                <label>
                  Severity
                  <select
                    value={issueSeverity}
                    onChange={(e) => setIssueSeverity(e.target.value)}
                  >
                    <option value="low">Low</option>
                    <option value="medium">Medium</option>
                    <option value="high">High</option>
                    <option value="critical">Critical</option>
                  </select>
                </label>
                <label>
                  Issue location
                  <select
                    value={issueLoc}
                    onChange={(e) => setIssueLoc(e.target.value)}
                    required
                  >
                    <option value="">Choose one</option>
                    {data.locations.map((l) => (
                      <option key={l.id} value={l.id}>
                        {l.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Issue package
                  <select
                    value={issuePkg}
                    onChange={(e) => setIssuePkg(e.target.value)}
                    required
                  >
                    <option value="">Choose one</option>
                    {data.packages.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Issue WBS link
                  <select
                    value={issueWbs}
                    onChange={(e) => setIssueWbs(e.target.value)}
                  >
                    <option value="">None</option>
                    {data.wbsNodes.map((w) => (
                      <option key={w.id} value={w.id}>
                        {w.code} · {w.title}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Issue owner
                  <select
                    value={issueOwner}
                    onChange={(e) => setIssueOwner(e.target.value)}
                  >
                    <option value="">Unassigned</option>
                    {data.members.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.name}
                      </option>
                    ))}
                  </select>
                </label>
                <button type="submit" disabled={busy}>
                  Submit issue
                </button>
              </form>
            )}
            {manager && !locked && (
              <form
                className="card"
                hidden={!steps.show("instructions")}
                onSubmit={(e) => void onCreateInstruction(e)}
              >
                <h3>Issue formal site instruction</h3>
                <label>
                  Instruction location
                  <select
                    required
                    value={siLoc}
                    onChange={(e) => setSiLoc(e.target.value)}
                  >
                    <option value="">Choose one</option>
                    {data.locations.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Instruction package
                  <select
                    required
                    value={siPkg}
                    onChange={(e) => setSiPkg(e.target.value)}
                  >
                    <option value="">Choose one</option>
                    {data.packages.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Instruction code
                  <input
                    value={siCode}
                    onChange={(e) => setSiCode(e.target.value)}
                    required
                  />
                </label>
                <label>
                  Instruction title
                  <input
                    value={siTitle}
                    onChange={(e) => setSiTitle(e.target.value)}
                    required
                  />
                </label>
                <label>
                  Instruction details
                  <textarea
                    value={siBody}
                    onChange={(e) => setSiBody(e.target.value)}
                    required
                  />
                </label>
                <label>
                  Recipient
                  <select
                    value={siRecipient}
                    onChange={(e) => setSiRecipient(e.target.value)}
                  >
                    {data.members.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.name} ({m.role})
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Linked document revision
                  <select
                    value={siDoc}
                    onChange={(e) => setSiDoc(e.target.value)}
                  >
                    <option value="">None</option>
                    {data.documents.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.name} (R{d.revision})
                      </option>
                    ))}
                  </select>
                </label>
                <button type="submit" disabled={busy}>
                  Issue site instruction
                </button>
              </form>
            )}
          </div>

          <div hidden={!steps.show("issues")} className="card">
            <h3>Project issues ({data.issues.length})</h3>
            {data.issues.map((i) => (
              <article key={i.id} className="card">
                <strong>
                  {i.code} · {i.title} [{i.status}]
                </strong>
                <p>{i.description}</p>
                {!locked && (
                  <div className="action-row">
                    {i.status === "open" && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          void onIssueTransition(i.id, "in_progress")
                        }
                      >
                        Start progress
                      </button>
                    )}
                    {["open", "in_progress"].includes(i.status) && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void onIssueTransition(i.id, "resolved")}
                      >
                        Resolve issue
                      </button>
                    )}
                    {manager && i.status !== "closed" && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void onIssueTransition(i.id, "closed")}
                      >
                        Close issue
                      </button>
                    )}
                  </div>
                )}
              </article>
            ))}
          </div>

          <div hidden={!steps.show("instructions")} className="card">
            <h3>Site instructions ({data.siteInstructions.length})</h3>
            {data.siteInstructions.map((si) => (
              <article key={si.id} className="card">
                <strong>
                  {si.code} · {si.title} [{si.status}]
                </strong>
                <p>{si.body}</p>
                <p>Recipient: {si.recipient_name}</p>
                {!locked && si.status === "issued" && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      void onInstructionAction(si.id, "acknowledged")
                    }
                  >
                    Acknowledge instruction
                  </button>
                )}
                {!locked && si.status === "acknowledged" && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void onInstructionAction(si.id, "completed")}
                  >
                    Complete instruction
                  </button>
                )}
              </article>
            ))}
          </div>

          <div hidden={!steps.show("log")} className="card">
            <h3>Daily site work logs ({data.workLogs.length})</h3>
            {data.workLogs.map((w) => (
              <div key={w.id}>
                <strong>
                  {w.log_date} · {w.shift}
                </strong>{" "}
                · {w.location_name} · {w.package_name} · {w.weather} · Crew{" "}
                {w.crew_count} · Equipment {w.equipment_count} — {w.summary}
              </div>
            ))}
          </div>

          <div hidden={!steps.show("comments")} className="card">
            <h3>Collaboration & @mentions ({data.comments.length})</h3>
            {!locked && (
              <form onSubmit={(e) => void onPostComment(e)}>
                <label>
                  Discussion target
                  <select
                    value={commentEntity}
                    onChange={(e) => setCommentEntity(e.target.value)}
                  >
                    {entityOptions.map((o) => (
                      <option key={o.key} value={o.key}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Mention teammate
                  <select
                    value={commentMention}
                    onChange={(e) => setCommentMention(e.target.value)}
                  >
                    <option value="">No mention</option>
                    {data.members.map((m) => (
                      <option key={m.id} value={m.id}>
                        @{m.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Comment note
                  <textarea
                    value={commentBody}
                    onChange={(e) => setCommentBody(e.target.value)}
                    required
                  />
                </label>
                <button type="submit" disabled={busy || !commentEntity}>
                  Post collaboration note
                </button>
              </form>
            )}
            {data.comments.map((c) => (
              <div key={c.id}>
                <strong>{c.actor_name}</strong> [{c.entity_type}]: {c.body}
              </div>
            ))}
          </div>
        </>
      )}
    </section>
  );
}
