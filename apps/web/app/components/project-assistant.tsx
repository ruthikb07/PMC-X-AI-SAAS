"use client";
import type { ProjectRole } from "../../../../packages/contracts/roles";
import {
  useState,
  useRef,
  useEffect,
  useImperativeHandle,
  type Ref,
} from "react";
import {
  canAsk,
  assistantRole,
  restrictAction,
  summarize,
  clarifyTask,
  taskPrompt,
  weeklyUpdate,
  explain,
  type Answer,
  type Evidence,
} from "../../../../packages/contracts/project-assistant";
import {
  canOpen,
  projectUrl,
  routes,
  type Tab,
  type ProjectOverview,
} from "../lib/workspace-routes";
import { help } from "../lib/task-help";
import { guides, related } from "../lib/daily-guide";
import { useWorkspace } from "./workspace-context";
import { matches } from "./module-strip";
import { workspaceHubs } from "../lib/workspace-hubs";
import { ApiError } from "../lib/api-client";

const destinations: Record<string, Tab> = {
  task: "Overview",
  report: "Reports",
  field_report: "Reports",
  document: "Drawings",
  commercial_summary: "Commercial",
  purchase_order: "Purchase orders",
  delivery_schedule: "Delivery schedule",
  schedule_baseline: "Schedule",
  project_memory: "AI intelligence",
};
type Turn = Answer & { localId: string; question: string; paths?: Tab[] };
export function Spark() {
  return (
    <svg
      width="21"
      height="21"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      viewBox="0 0 24 24"
      aria-hidden="true"
    >
      <path
        strokeLinejoin="round"
        d="M10 4c1.2 6.4 2.6 8 9 9-6.4 1.1-7.8 2.6-9 9-1.1-6.4-2.6-7.9-9-9 6.4-1 7.9-2.6 9-9Z"
      />
      <path strokeLinecap="round" d="M19 1v6m-3-3h6" />
    </svg>
  );
}
// Match navigation questions locally. Never send the user's query to a model
// or present a link to an area they cannot open.
const glossary: Partial<Record<Tab, [string, string]>> = {
  Commercial: [
    "boq",
    "A bill of quantities lists the work, units, quantities and rates used to price a project.",
  ],
  RFIs: [
    "rfi",
    "A request for information asks the team to clarify a drawing, detail or instruction.",
  ],
  "WBS & Kanban": [
    "wbs",
    "A work breakdown structure organises a job into smaller pieces of work.",
  ],
  "Purchase orders": [
    "po",
    "A purchase order tells a supplier what the project has agreed to buy.",
  ],
  "Non-conformances": [
    "ncr",
    "A non-conformance report records where work or material falls short of a requirement.",
  ],
  Reports: [
    "dpr",
    "A daily progress report records completed work for a specific date, quantity and location.",
  ],
  "Contractor bills": [
    "ra bill",
    "A running account bill claims payment for measured work while the contract is still in progress.",
  ],
  Receiving: [
    "grn",
    "A goods receipt note records what arrived and how much was accepted or rejected.",
  ],
};
export function directions(question: string, role: ProjectRole) {
  const hubs = workspaceHubs(role);
  const available = hubs.flatMap((h) => h.items.map((i) => i.label));
  const q = question
    .trim()
    .toLowerCase()
    .replace(/[?.!,]+$/, "");
  const term = q.match(
    /^(?:what is|what's|explain|what does) (?:an? |the )?(.+?)(?: mean| stand for)?$/,
  )?.[1];
  if (term) {
    const tab = available.find((t) => glossary[t]?.[0] === term);
    if (tab) return { text: glossary[tab]![1] + " " + help[tab], paths: [tab] };
  }
  const action = q.match(
    /^(?:how (?:can|do|should) i|how to|where (?:can|do|should) i|i (?:need|want) to|take me to|where is) (.+)$/,
  )?.[1];
  if (!action) return null;
  const clean = (s: string) =>
    s
      .toLowerCase()
      .replace(/\b(the|my|a|an|to|i|our|this|please|new|can)\b/g, " ")
      .replace(/[^a-z0-9]+/g, " ")
      .trim();
  const words = clean(action);
  const exact = available.find(
    (t) => clean(guides[t]) === words || clean(t) === words,
  );
  if (exact) return { text: help[exact], paths: [exact] };
  const subject = words.replace(
    /^(add|enter|record|create|open|use|find|check|see|request|view|start|make|log|raise|submit|report) /,
    "",
  );
  const choices = words ? matches(hubs, words) : [];
  const list = choices.length ? choices : subject ? matches(hubs, subject) : [];
  const paths = list.flatMap((h) => h.items.map((i) => i.label)).slice(0, 3);
  return {
    text:
      paths.length === 1
        ? help[paths[0]]
        : paths.length
          ? "Which of these tasks do you mean?"
          : "I couldn’t match a task in your menu. Try a shorter name, like drawings or schedule.",
    paths,
  };
}

export type AssistantHandle = { compose: (question: string) => void };
export function ProjectAssistant({
  composeRef,
  project,
  name,
  tab,
  data,
}: {
  project: string;
  name: string;
  tab: Tab;
  data: ProjectOverview;
  composeRef?: Ref<AssistantHandle>;
}) {
  const { request } = useWorkspace();
  const [turns, setTurns] = useState<Turn[]>([]);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [alternative, setAlternative] = useState("");
  const [failure, setFailure] = useState<{
    message: string;
    q: string;
    operation: string;
  } | null>(null);
  const panel = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const transcript = useRef<HTMLDivElement>(null);
  const processing = useRef<AbortController | null>(null);
  const available = canAsk(data.role);
  const readOnly = !!data.archived;
  useImperativeHandle(
    composeRef,
    () => ({
      compose(question) {
        if (!available || readOnly) return;
        if (!draft.trim()) {
          setDraft(question);
          setAlternative("");
        } else setAlternative(draft === question ? "" : question);
        panel.current?.showModal();
        input.current?.focus();
      },
    }),
    [available, readOnly, draft],
  );
  const path = "/v1/projects/" + project;
  const can = (dest: Tab) =>
    routes.some((r) => r.label === dest && canOpen(data.role, r));
  useEffect(() => () => processing.current?.abort(), []);
  useEffect(() => {
    const node = transcript.current;
    if (node) node.scrollTop = node.scrollHeight;
  }, [turns, busy, failure]);
  function add(q: string, answer: Answer, paths?: Tab[]) {
    setTurns((old) => [
      ...old.slice(-11),
      { ...answer, localId: crypto.randomUUID(), question: q, paths },
    ]);
  }
  async function ask(raw: string, operation?: string) {
    const q = raw.trim();
    if (!q || processing.current) return;
    setFailure(null);
    setAlternative("");
    setDraft("");
    if (
      q === "How do I use this page?" ||
      /^how (do|can) i (use|start|begin)( this page)?[?]?$/i.test(q)
    ) {
      add(q, { text: help[tab], sources: [] }, related(tab, data.role));
      return;
    }
    if (!available) return;
    const guide = directions(q, data.role);
    if (guide) {
      add(q, { text: guide.text, sources: [] }, guide.paths);
      return;
    }
    if (restrictAction(q)) {
      add(
        q,
        {
          text: "I cannot approve, certify, send or change records. Open the original entry to check its evidence and permissions.",
          sources: [],
        },
        can("Workflow inbox") ? ["Workflow inbox"] : ["Reports"],
      );
      return;
    }
    const weekly =
      data.role === "manager" &&
      /^(?:draft |prepare )?(?:a )?weekly (?:update|report)\??$/i.test(q);
    const summary =
      /^(what is overdue\??|overdue|late tasks|which tasks are overdue\??)$/i.test(
        q,
      )
        ? "overdue"
        : q === "My next steps"
          ? "today"
          : q === "Check site reports"
            ? "reports"
            : null;
    const role = assistantRole(q, data.role);
    if (!role) {
      add(q, {
        text: "These records require a project manager. Ask about a task or drawing instead.",
        sources: [],
      });
      return;
    }
    if (readOnly && !summary && !weekly) {
      add(q, {
        text: "This project is archived. You can check existing reports and tasks.",
        sources: [],
      });
      return;
    }
    const ctl = new AbortController();
    processing.current = ctl;
    setBusy(true);
    const id = operation || crypto.randomUUID();
    try {
      const result = weekly
        ? weeklyUpdate(
            await request<ProjectOverview>(path, undefined, ctl.signal),
            data.role,
          )
        : summary
          ? summarize(
              summary,
              await request<ProjectOverview>(path, undefined, ctl.signal),
              data.role,
            )
          : explain(
              await request<Evidence>(
                path + "/intelligence/ask",
                {
                  operation: id,
                  query: q,
                  assistantRole: role,
                  conversation: true,
                  previous: turns.at(-1)?.turnId,
                },
                ctl.signal,
              ),
            );
      if (!ctl.signal.aborted) add(q, result);
    } catch (e) {
      if (!ctl.signal.aborted) {
        const denied =
          e instanceof ApiError && [401, 403, 404].includes(e.status);
        if (denied) setTurns([]);
        setFailure({
          message: denied
            ? "This project is no longer available to you."
            : "I couldn’t load the records. Check your connection and try again.",
          q,
          operation: id,
        });
      }
    } finally {
      if (processing.current === ctl) {
        processing.current = null;
        setBusy(false);
      }
    }
  }
  const prompts = [
    "How do I use this page?",
    ...(data.role === "manager" ? ["Draft weekly update"] : []),
    ...(available
      ? ["My next steps", "What is overdue?", "Check site reports"]
      : []),
  ];
  return (
    <>
      <button
        type="button"
        className="ask-trigger"
        aria-haspopup="dialog"
        onClick={() => {
          panel.current?.showModal();
          input.current?.focus();
        }}
      >
        <Spark />
        {available ? "Ask AI" : "Get help"}
      </button>
      <dialog
        className="assistant"
        ref={panel}
        aria-label="Project assistant"
        onClick={(e) => {
          if (e.target === panel.current) panel.current.close();
        }}
      >
        <div className="conversation">
          <div className="chat-title">
            <span className="gem">
              <Spark />
            </span>
            <div>
              <strong>Project assistant</strong>
              <small>
                {name} · {tab}
              </small>
            </div>
            <button
              className="dismiss"
              aria-label="Close assistant"
              onClick={() => panel.current?.close()}
            >
              ×
            </button>
          </div>
          <div
            className="thread"
            role="log"
            ref={transcript}
            aria-live="polite"
          >
            <div className="chat-intro">
              <h2>
                {available
                  ? "What do you need to know?"
                  : "What would you like to do?"}
              </h2>
              <p>
                {available
                  ? "I can check records or show you where to go. Try “How do I find a drawing?” or enter a task name."
                  : "I can explain this page and show where to go next."}
              </p>
            </div>
            {turns.map(
              ({ question, text, sources, paths, generated, turnId }, i) => (
                <div className="exchange" key={turns[i].localId}>
                  <p className="question">{question}</p>
                  <div className="response">
                    {turnId && (
                      <small>
                        {generated
                          ? "Local AI · Check the source"
                          : "Record search"}
                      </small>
                    )}
                    <p>{text}</p>
                    {turns[i].draft && (
                      <label>
                        Weekly update · edit before sharing
                        <textarea
                          aria-label="Weekly update draft"
                          rows={7}
                          style={{
                            width: "100%",
                            resize: "vertical",
                            font: "inherit",
                          }}
                          defaultValue={turns[i].draft}
                        />
                      </label>
                    )}
                    {i === turns.length - 1 &&
                      taskPrompt(question, turns[i]) && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => {
                            const next = taskPrompt(question, turns[i]);
                            if (next) void ask(next);
                          }}
                        >
                          {taskPrompt(question, turns[i])}
                        </button>
                      )}
                    {i === turns.length - 1 &&
                      taskPrompt(question, turns[i]) &&
                      !/left|remaining/i.test(question) && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void ask("How much is left?")}
                        >
                          How much is left?
                        </button>
                      )}
                    {sources.map((s, j) => {
                      const dest = destinations[s.kind];
                      const choice =
                        i === turns.length - 1 &&
                        clarifyTask(question, s, turns[i]);
                      return (
                        <div key={j} className="evidence">
                          <strong>
                            {generated || turns[i].draft
                              ? "[" + (j + 1) + "] "
                              : ""}
                            {s.title}
                          </strong>
                          {choice ? (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void ask(choice)}
                            >
                              {choice}
                            </button>
                          ) : (
                            <p>{s.excerpt}</p>
                          )}
                          {dest && can(dest) && (
                            <a
                              href={
                                projectUrl(project, dest) +
                                (s.kind === "task"
                                  ? "#task-" + encodeURIComponent(s.entityId)
                                  : "")
                              }
                            >
                              Open {dest} ↗
                            </a>
                          )}
                        </div>
                      );
                    })}
                    {paths?.map((dest) => (
                      <a
                        className="tip-link"
                        key={dest}
                        href={projectUrl(project, dest)}
                      >
                        {guides[dest]} →
                      </a>
                    ))}
                  </div>
                </div>
              ),
            )}
            {busy && <p role="status">Checking project records…</p>}
            {failure && (
              <div role="alert">
                <p>{failure.message}</p>
                <button onClick={() => void ask(failure.q, failure.operation)}>
                  Try again
                </button>
              </div>
            )}
          </div>
          <div className="compose">
            <div className="prompts">
              {prompts.map((q) => (
                <button key={q} disabled={busy} onClick={() => void ask(q)}>
                  {q}
                </button>
              ))}
            </div>
            {available && !readOnly && (
              <>
                {alternative && (
                  <div className="assistant-swap">
                    <small>We kept your unfinished question.</small>
                    <button
                      type="button"
                      onClick={() => {
                        setDraft(alternative);
                        setAlternative(draft);
                        input.current?.focus();
                      }}
                    >
                      Switch to “{alternative}”
                    </button>
                  </div>
                )}
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void ask(draft);
                  }}
                >
                  <input
                    ref={input}
                    aria-label="Ask a question"
                    type="text"
                    value={draft}
                    placeholder="Ask about a task or drawing…"
                    maxLength={2000}
                    onChange={(e) => setDraft(e.target.value)}
                  />
                  <button disabled={busy || !draft.trim()}>Ask</button>
                </form>
                <small>
                  Local AI or record search · Questions are logged with the
                  project.
                </small>
              </>
            )}
          </div>
        </div>
      </dialog>
    </>
  );
}
