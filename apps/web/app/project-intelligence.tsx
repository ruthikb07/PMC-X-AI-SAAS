"use client";
import { useTaskChoice } from "./components/task-choice";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
} from "react";
import type { Task } from "../../../packages/contracts/views";
import type { Request } from "./rfqs";

type LocalDictation = {
  processLocally?: boolean;
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  onresult:
    | ((ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void)
    | null;
  onerror: ((ev: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
};

type Citation = {
  kind: string;
  entityId: string;
  revision: number | null;
  title: string;
  excerpt: string;
};

type IntelligenceOverview = {
  asOf: string;
  role: string;
  provider: {
    id: string;
    kind: string;
    modelOutputsLabeled: boolean;
    authorityMode: string;
  };
  validatedCapabilities: {
    voiceLanguages: string[];
    voiceInputMode: string;
    imageAnalysisMode: string;
    predictiveModelLabel: string;
  };
  dependencyIntelligence: {
    scheduleFinish: string | null;
    graph: {
      code: string;
      name: string;
      earliestStart: string;
      duration: number;
      predecessors: string[];
    }[];
  };
  readinessIntelligence: {
    taskId: string;
    taskName: string;
    location: string;
    package: string;
    unit: string;
    planned: string;
    approved: string;
    due: string;
    overdue: boolean;
    activityCode: string | null;
    predecessors: string[];
    activePermitsCount: number;
    openNcrCount: number;
    openRfiCount: number;
    readinessStatus: "ready" | "caution" | "blocked";
    blockers: string[];
  }[];
  financialDiscrepancies: {
    category: string;
    severity: "high" | "medium" | "low";
    message: string;
    currency: string | null;
    amount: string | null;
  }[];
  predictiveRisk: {
    model: string;
    insufficientData: boolean;
    signals: {
      domain: string;
      score: number;
      level: "low" | "medium" | "high";
      driver: string;
    }[];
    disclaimer: string;
  };
  historicalComparisons: {
    scheduleComparison: {
      latestBaselineVersion: number;
      baselineFinish: string;
      currentForecastFinish: string;
      varianceDays: number;
    } | null;
    baselines: {
      version: number;
      name: string;
      finish: string;
      recorded_at: string;
    }[];
    budgetRevisions: {
      revision: number;
      currency: string;
      total: string;
      basis: string;
      submitted_at: string;
    }[];
    budgetDelta: {
      currency: string;
      fromRevision: number;
      toRevision: number;
      delta: string;
    } | null;
  };
  memoryNotes: {
    id: string;
    category: string;
    title: string;
    summary: string;
    managers_only: boolean;
    tags: string[];
    recorded_at: string;
    author: string;
  }[];
  simulations: {
    id: string;
    scenario_name: string;
    currency: string;
    base_eac: string;
    cost_delta: string;
    simulated_eac: string;
    base_revenue: string;
    revenue_delta: string;
    simulated_margin: string;
    schedule_delay_days: number;
    assumptions: string;
    recorded_at: string;
    author: string;
  }[];
  recentLogs: {
    id: string;
    assistant_role: string;
    query_text: string;
    abstained: boolean;
    untrusted_signals: string[];
    processing_provider: string;
    eval_tag: string | null;
    recorded_at: string;
  }[];
};

type AskResponse = {
  id: string;
  recordedAt: string;
  assistantRole: string;
  provider: { id: string; authorityMode: string };
  permissions: {
    canApproveFinancial: boolean;
    canIssuePermit: boolean;
    canCertifyConstruction: boolean;
  };
  abstained: boolean;
  uncertaintyReason: string | null;
  conflictingEvidenceDetected: boolean;
  untrustedSignalsDetected: string[];
  sanitizedQuery: string;
  answer: string;
  citations: Citation[];
};

type VoiceDraftResponse = {
  id: string;
  abstained: boolean;
  uncertaintyReason: string | null;
  draft: {
    taskId: string | null;
    taskName: string | null;
    suggestedQuantity: string | null;
    detectedUnit: string | null;
    workDate: string;
    cleanNotes: string;
    preservedOriginalTranscript: string;
    language: string;
    requiresHumanConfirmation: boolean;
    autoSubmitted: boolean;
  };
  citations: Citation[];
};

type PhotoDraftResponse = {
  id: string;
  matchingReports?: {
    id: string;
    workDate: string;
    quantity: string;
    unit: string;
    status: string;
  }[];
  imageDigest: string;
  mediaType: string;
  dimensions: string;
  abstained: boolean;
  provenanceStatus?: string;
  confidenceBasis?: string;
  uncertaintyReason: string | null;
  suggestion: {
    taskId: string | null;
    taskName: string | null;
    suggestedQuantity?: string | null;
    quantityInferredFromPixels?: boolean;
    observationDraft: string;
    confidence: string;
    confidenceBasis?: string;
    canCertifyConstruction: boolean;
    requiresHumanConfirmation: boolean;
  };
  citations: Citation[];
};

const ASSISTANT_ROLES = [
  ["project_manager", "Project Manager Assistant"],
  ["planning", "Planning & Critical Path Assistant"],
  ["commercial", "Commercial & QS Assistant"],
  ["procurement", "Procurement & Materials Assistant"],
  ["site", "Site Execution Assistant"],
  ["document", "Document & Approvals Assistant"],
  ["risk", "Risk & Control Assistant"],
  ["executive", "Executive Control Assistant"],
  ["search", "Natural-Language Cross-Module Search"],
] as const;

export default function ProjectIntelligence({
  project,
  manager,
  tasks,
  request,
}: {
  project: string;
  manager: boolean;
  tasks: Task[];
  request: Request;
}) {
  const base = `/v1/projects/${project}/intelligence`;
  const [data, setData] = useState<IntelligenceOverview | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const mode = useTaskChoice("ask");
  // Assistant ask state
  const [assistantRole, setAssistantRole] = useState<string>(
    manager ? "project_manager" : "site",
  );
  const [query, setQuery] = useState("");
  const [askResult, setAskResult] = useState<AskResponse | null>(null);

  // Project memory state
  const [memCategory, setMemCategory] = useState("lesson");
  const [memTitle, setMemTitle] = useState("");
  const [memSummary, setMemSummary] = useState("");
  const [memRestricted, setMemRestricted] = useState(false);

  // Simulation state
  const [simName, setSimName] = useState("");
  const [simCurrency, setSimCurrency] = useState("INR");
  const [simCostDelta, setSimCostDelta] = useState("0.00");
  const [simRevDelta, setSimRevDelta] = useState("0.00");
  const [simDelayDays, setSimDelayDays] = useState("0");
  const [simAssumptions, setSimAssumptions] = useState("");

  // Voice draft state
  const [voiceLang, setVoiceLang] = useState<"en" | "hi" | "ta" | "mr" | "es">(
    "en",
  );
  const [voiceTaskId, setVoiceTaskId] = useState("");
  const [voiceTranscript, setVoiceTranscript] = useState("");
  const [voiceResult, setVoiceResult] = useState<VoiceDraftResponse | null>(
    null,
  );
  const [editedVoiceQty, setEditedVoiceQty] = useState("");
  const [voiceConfirmTaskId, setVoiceConfirmTaskId] = useState("");
  const [voiceConfirmDate, setVoiceConfirmDate] = useState("");
  const [voiceConfirmNotes, setVoiceConfirmNotes] = useState("");
  const [voiceConfirmPhotoB64, setVoiceConfirmPhotoB64] = useState("");
  const [voiceConfirmedReportId, setVoiceConfirmedReportId] = useState("");
  const [voiceSubmissionLocked, setVoiceSubmissionLocked] = useState(false);
  const voiceSeq = useRef(0);
  const voicePhotoSelection = useRef(0);
  const [dictating, setDictating] = useState(false);
  const [dictationStatus, setDictationStatus] = useState(
    "Typed mode ready; tap Dictate via microphone if your browser provides speech recognition.",
  );
  const recognitionRef = useRef<LocalDictation | null>(null);
  useEffect(
    () => () => {
      const rec = recognitionRef.current;
      if (rec) {
        rec.onresult = rec.onerror = rec.onend = null;
        rec.abort();
        recognitionRef.current = null;
      }
    },
    [base],
  );

  // Photo draft state
  const [photoTaskId, setPhotoTaskId] = useState("");
  const [photoNote, setPhotoNote] = useState("");
  const [photoB64, setPhotoB64] = useState("");
  const photoSelection = useRef(0);
  const [photoResult, setPhotoResult] = useState<PhotoDraftResponse | null>(
    null,
  );

  const load = useCallback(async () => {
    setBusy(true);
    setError("");
    try {
      const res = await request<IntelligenceOverview>(`${base}/overview`);
      setData(res);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }, [base, request]);

  useEffect(() => {
    void load();
  }, [load]);

  async function onAsk(e: FormEvent) {
    e.preventDefault();
    if (!query.trim()) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const res = await request<AskResponse>(`${base}/ask`, {
        operation: crypto.randomUUID(),
        assistantRole,
        query,
      });
      setAskResult(res);
      await load();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function onSaveMemory(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await request(`${base}/memory`, {
        operation: crypto.randomUUID(),
        category: memCategory,
        title: memTitle,
        summary: memSummary,
        managersOnly: manager ? memRestricted : false,
        tags: [],
      });
      setMemTitle("");
      setMemSummary("");
      setMemRestricted(false);
      setNotice("Project memory note recorded.");
      await load();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function onSimulate(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await request(`${base}/simulate`, {
        operation: crypto.randomUUID(),
        scenarioName: simName,
        currency: simCurrency,
        costDelta: simCostDelta,
        revenueDelta: simRevDelta,
        scheduleDelayDays: Number(simDelayDays || 0),
        assumptions: simAssumptions,
      });
      setSimName("");
      setSimAssumptions("");
      setNotice(
        "Isolated commercial what-if simulation saved (no live ledgers modified).",
      );
      await load();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  function toggleDictation() {
    if (dictating && recognitionRef.current?.stop) {
      recognitionRef.current.stop();
      return;
    }
    const speechWindow = window as unknown as {
      SpeechRecognition?: new () => LocalDictation;
      webkitSpeechRecognition?: new () => LocalDictation;
    };
    const SpeechRec =
      speechWindow.SpeechRecognition ?? speechWindow.webkitSpeechRecognition;
    if (!SpeechRec) {
      setDictationStatus(
        "Speech recognition unavailable in this browser/device mode; enter or paste transcript manually below.",
      );
      return;
    }
    const localeMap: Record<typeof voiceLang, string> = {
      en: "en-US",
      hi: "hi-IN",
      ta: "ta-IN",
      mr: "mr-IN",
      es: "es-ES",
    };
    const rec = new SpeechRec();
    if (!("processLocally" in rec)) {
      setDictationStatus(
        "On-device speech recognition is unavailable. Type or paste your field note.",
      );
      return;
    }
    rec.processLocally = true;
    rec.lang = localeMap[voiceLang];
    rec.interimResults = false;
    rec.maxAlternatives = 1;
    recognitionRef.current = rec;
    setDictating(true);
    setDictationStatus(`Listening on this device (${rec.lang}).`);
    rec.onresult = (ev) => {
      const spoken = ev.results?.[0]?.[0]?.transcript?.trim() ?? "";
      if (spoken) {
        invalidateVoiceDraft();
        setVoiceTranscript(spoken);
      }
      setDictating(false);
      setDictationStatus(
        spoken
          ? "Dictation captured into transcript; review and submit draft."
          : "No speech recognized; enter transcript manually.",
      );
    };
    rec.onerror = (ev) => {
      setDictating(false);
      setDictationStatus(
        `Microphone capture unavailable (${ev.error ?? "error"}); manual transcript entry remains available.`,
      );
    };
    rec.onend = () => {
      recognitionRef.current = null;
      setDictating(false);
    };
    try {
      rec.start();
    } catch {
      recognitionRef.current = null;
      setDictating(false);
      setDictationStatus(
        "On-device speech recognition could not start. Type or paste your field note.",
      );
    }
  }

  function invalidateVoiceDraft() {
    if (voiceSubmissionLocked && !voiceConfirmedReportId) return;
    voiceSeq.current++;
    voicePhotoSelection.current++;
    setVoiceConfirmPhotoB64("");
    setVoiceSubmissionLocked(false);
    setBusy(false);
    setVoiceResult(null);
    setEditedVoiceQty("");
    setVoiceConfirmedReportId("");
  }

  function handleVoiceConfirmPhoto(e: ChangeEvent<HTMLInputElement>) {
    const selection = ++voicePhotoSelection.current;
    setVoiceConfirmPhotoB64("");
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (voicePhotoSelection.current !== selection) return;
      const result = String(reader.result ?? "");
      const idx = result.indexOf(",");
      setVoiceConfirmPhotoB64(idx >= 0 ? result.slice(idx + 1) : result);
    };
    reader.onerror = () => {
      if (voicePhotoSelection.current === selection)
        setError("Could not read this photograph. Select it again.");
    };
    reader.readAsDataURL(file);
  }

  async function onVoiceDraft(e: FormEvent) {
    e.preventDefault();
    if (voiceSubmissionLocked && !voiceConfirmedReportId) return;
    invalidateVoiceDraft();
    const seq = ++voiceSeq.current;
    const submittedTranscript = voiceTranscript;
    const submittedTaskId = voiceTaskId;
    const submittedLang = voiceLang;
    setBusy(true);
    setError("");
    setNotice("");
    setVoiceConfirmedReportId("");
    try {
      const res = await request<VoiceDraftResponse>(`${base}/voice-draft`, {
        operation: crypto.randomUUID(),
        transcript: submittedTranscript,
        language: submittedLang,
        ...(submittedTaskId ? { taskId: submittedTaskId } : {}),
      });
      if (voiceSeq.current !== seq) return;
      setVoiceResult(res);
      setEditedVoiceQty(res.draft.suggestedQuantity ?? "");
      setVoiceConfirmTaskId(res.draft.taskId ?? submittedTaskId ?? "");
      setVoiceConfirmDate(res.draft.workDate);
      setVoiceConfirmNotes(res.draft.cleanNotes);
      setNotice(
        "Voice draft prepared. Review, confirm quantity/photo, and submit manually.",
      );
    } catch (err) {
      if (voiceSeq.current !== seq) return;
      setError((err as Error).message);
    } finally {
      if (voiceSeq.current === seq) setBusy(false);
    }
  }

  async function onConfirmVoiceReport(e: FormEvent) {
    e.preventDefault();
    if (!voiceResult || busy || voiceConfirmedReportId) return;
    if (!voiceConfirmTaskId) {
      setError("Select a task before submitting the confirmed report.");
      return;
    }
    const qty = editedVoiceQty.trim();
    if (!/^(?:0|[1-9]\d{0,11})(?:\.\d{1,3})?$/.test(qty) || Number(qty) <= 0) {
      setError("Enter a positive decimal quantity (up to 3 decimals).");
      return;
    }
    if (!voiceConfirmNotes.trim()) {
      setError("Enter site notes before submitting the confirmed report.");
      return;
    }
    if (!voiceConfirmPhotoB64) {
      setError(
        "Attach a PNG or JPEG photograph before submitting the confirmed report.",
      );
      return;
    }
    setVoiceSubmissionLocked(true);
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const created = await request<{ id: string }>(
        `/v1/projects/${project}/reports`,
        {
          operation: voiceResult.id,
          task_id: voiceConfirmTaskId,
          work_date: voiceConfirmDate,
          quantity: qty,
          notes: voiceConfirmNotes.trim(),
          photo: voiceConfirmPhotoB64,
        },
      );
      setVoiceConfirmedReportId(created.id);
      setNotice(
        `Confirmed field report ${created.id} submitted for independent review.`,
      );
      await load();
    } catch (err) {
      const { status, message } = err as Error & { status?: number };
      if (status && status >= 400 && status < 500) {
        setVoiceSubmissionLocked(false);
        setError(message);
      } else {
        setError(
          "The report could not be confirmed. Retry this submission to retrieve the same report.",
        );
      }
    } finally {
      setBusy(false);
    }
  }

  function handlePhotoFile(e: ChangeEvent<HTMLInputElement>) {
    const selection = ++photoSelection.current;
    setPhotoB64("");
    setPhotoResult(null);
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (photoSelection.current !== selection) return;
      const result = String(reader.result ?? "");
      const idx = result.indexOf(",");
      setPhotoB64(idx >= 0 ? result.slice(idx + 1) : result);
    };
    reader.onerror = () => {
      if (photoSelection.current === selection)
        setError("Could not read this photograph. Select it again.");
    };
    reader.readAsDataURL(file);
  }

  async function onPhotoDraft(e: FormEvent) {
    e.preventDefault();
    setPhotoResult(null);
    if (!photoB64) {
      setError("Select a PNG or JPEG photo first.");
      return;
    }
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const res = await request<PhotoDraftResponse>(`${base}/photo-draft`, {
        operation: crypto.randomUUID(),
        image: photoB64,
        note: photoNote,
        ...(photoTaskId ? { taskId: photoTaskId } : {}),
      });
      setPhotoResult(res);
      setNotice(
        "Photo observation suggestion created (requires human confirmation).",
      );
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section
      className="panel boq safety-register"
      aria-label="Project AI Intelligence Workspace"
    >
      <div className="section-head">
        <div>
          <h2>Project questions and drafts</h2>
          <p>
            Check the source before acting. Only a person can approve work,
            issue a permit or authorise a payment.
          </p>
          <details open={mode.show("details")}>
            <summary>How answers are prepared</summary>
            <p>
              Local rules search records available to your account. Searches are
              logged.
            </p>
            <small>
              {data?.provider.id ?? "local-deterministic-rules.v1"} ·{" "}
              {data?.provider.authorityMode ?? "read_only_draft_assistant"}
            </small>
          </details>
        </div>
        <button type="button" disabled={busy} onClick={() => void load()}>
          Refresh intelligence
        </button>
      </div>

      {error && <p role="alert">{error}</p>}
      {notice && <p role="status">{notice}</p>}

      {mode.picker({
        ask: [
          "Ask a question",
          "Enter a task name or drawing title. Check the sources below the answer.",
        ],
        risk: [
          "Review risks",
          "Check the records behind a warning before making a decision.",
        ],
        memory: [
          "Project notes",
          "Look back at changes and record a lesson for the team.",
        ],
        ...(manager
          ? {
              scenario: [
                "Try a scenario",
                "Explore a change without editing approved figures.",
              ] as [string, string],
            }
          : {}),
        draft: [
          "Draft a report",
          "Check each detail before using a draft in a report.",
        ],
      })}
      <div className="safety-entry" hidden={!mode.show("ask")}>
        <h3>Search project records</h3>
        <form onSubmit={onAsk} aria-label="Ask AI project assistant">
          <label>
            Assistant role
            <select
              aria-label="Assistant role"
              value={assistantRole}
              onChange={(e) => setAssistantRole(e.target.value)}
            >
              {ASSISTANT_ROLES.filter(
                ([val]) =>
                  manager ||
                  !["commercial", "procurement", "risk", "executive"].includes(
                    val,
                  ),
              ).map(([val, label]) => (
                <option key={val} value={val}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label>
            Question or search query
            <input
              type="text"
              aria-label="Question or search query"
              placeholder="e.g. pending bills, concrete readiness, permit NCR, variance"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              required
            />
          </label>
          <button type="submit" disabled={busy}>
            Ask grounded assistant
          </button>
        </form>

        {askResult && (
          <div
            className="safety-entry"
            aria-label="Assistant grounded response"
          >
            <p>
              <strong>Role:</strong> {askResult.assistantRole} ·{" "}
              <strong>Provider:</strong> {askResult.provider.id} ·{" "}
              <strong>Abstained:</strong> {askResult.abstained ? "Yes" : "No"}
            </p>
            <p className="muted">
              Authority lock: approve financial=
              {String(askResult.permissions.canApproveFinancial)} · issue
              permit={String(askResult.permissions.canIssuePermit)} · certify
              construction=
              {String(askResult.permissions.canCertifyConstruction)}
            </p>
            {askResult.untrustedSignalsDetected.length > 0 && (
              <p role="status">
                <strong>Untrusted directives isolated:</strong>{" "}
                {askResult.untrustedSignalsDetected.join(", ")}
              </p>
            )}
            {askResult.conflictingEvidenceDetected && (
              <p role="status">
                <strong>Conflicting evidence detected</strong> — explicit
                abstention enforced.
              </p>
            )}
            <p>{askResult.answer}</p>
            {askResult.uncertaintyReason && (
              <p className="muted">
                Uncertainty reason: {askResult.uncertaintyReason}
              </p>
            )}
            {askResult.citations.length > 0 && (
              <div className="boq-ledger">
                <table>
                  <thead>
                    <tr>
                      <th>Kind</th>
                      <th>Title</th>
                      <th>Revision</th>
                      <th>Evidence Excerpt</th>
                    </tr>
                  </thead>
                  <tbody>
                    {askResult.citations.map((c, idx) => (
                      <tr key={`${c.entityId}-${idx}`}>
                        <td>{c.kind}</td>
                        <td>
                          {c.kind === "document" && c.revision !== null ? (
                            <a
                              href={`/v1/projects/${project}/documents/${c.entityId}/${c.revision}`}
                              target="_blank"
                              rel="noreferrer"
                            >
                              {c.title}
                            </a>
                          ) : (
                            c.title
                          )}
                        </td>
                        <td>{c.revision ?? "—"}</td>
                        <td>{c.excerpt}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </div>

      {data && (
        <>
          <div className="safety-entry" hidden={!mode.show("risk")}>
            <h3>Risks and unusual costs</h3>
            <p className="muted">
              Model label: <strong>{data.predictiveRisk.model}</strong> ·{" "}
              {data.predictiveRisk.disclaimer}
            </p>
            {data.predictiveRisk.signals.length === 0 ? (
              <p className="muted">
                {data.predictiveRisk.insufficientData
                  ? "Insufficient project data to score predictive risks."
                  : "No elevated heuristic risk signals detected."}
              </p>
            ) : (
              <div className="boq-ledger">
                <table>
                  <thead>
                    <tr>
                      <th>Domain</th>
                      <th>Score</th>
                      <th>Level</th>
                      <th>Driver</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.predictiveRisk.signals.map((s) => (
                      <tr key={s.domain}>
                        <td>{s.domain}</td>
                        <td>{s.score}</td>
                        <td>{s.level}</td>
                        <td>{s.driver}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {manager && (
              <>
                <h4>Financial Discrepancy Detection</h4>
                {data.financialDiscrepancies.length === 0 ? (
                  <p className="muted">
                    No commercial discrepancy signals found.
                  </p>
                ) : (
                  <div className="boq-ledger">
                    <table>
                      <thead>
                        <tr>
                          <th>Kind</th>
                          <th>Severity</th>
                          <th>Currency</th>
                          <th>Amount</th>
                          <th>Detail</th>
                        </tr>
                      </thead>
                      <tbody>
                        {data.financialDiscrepancies.map((d, i) => (
                          <tr key={`${d.category}-${i}`}>
                            <td>{d.category}</td>
                            <td>{d.severity}</td>
                            <td>{d.currency ?? "—"}</td>
                            <td>{d.amount ?? "—"}</td>
                            <td>{d.message}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </>
            )}
          </div>

          <div className="safety-entry" hidden={!mode.show("risk")}>
            <h3>Work waiting on other tasks</h3>
            <p className="muted">
              CPM Forecast Finish:{" "}
              <strong>
                {data.dependencyIntelligence.scheduleFinish ?? "No schedule"}
              </strong>
            </p>
            <div className="boq-ledger">
              <table>
                <thead>
                  <tr>
                    <th>Task</th>
                    <th>Status</th>
                    <th>Approved / Planned</th>
                    <th>Blockers / Notes</th>
                  </tr>
                </thead>
                <tbody>
                  {data.readinessIntelligence.map((r) => (
                    <tr key={r.taskId}>
                      <td>{r.taskName}</td>
                      <td>{r.readinessStatus}</td>
                      <td>
                        {r.approved} / {r.planned} {r.unit}
                      </td>
                      <td>{r.blockers.join("; ") || "Ready"}</td>
                    </tr>
                  ))}
                  {data.readinessIntelligence.length === 0 && (
                    <tr>
                      <td colSpan={4}>No tasks assigned in your scope.</td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>

          <div className="safety-entry" hidden={!mode.show("memory")}>
            <h3>Past changes and project notes</h3>
            {data.historicalComparisons.scheduleComparison && (
              <p>
                Latest Baseline v
                {
                  data.historicalComparisons.scheduleComparison
                    .latestBaselineVersion
                }{" "}
                finish:{" "}
                <strong>
                  {data.historicalComparisons.scheduleComparison.baselineFinish}
                </strong>{" "}
                vs forecast{" "}
                <strong>
                  {
                    data.historicalComparisons.scheduleComparison
                      .currentForecastFinish
                  }
                </strong>{" "}
                (variance{" "}
                <strong>
                  {data.historicalComparisons.scheduleComparison.varianceDays}d
                </strong>
                )
              </p>
            )}
            {data.historicalComparisons.budgetDelta && (
              <p>
                Approved budget delta (v
                {data.historicalComparisons.budgetDelta.fromRevision} → v
                {data.historicalComparisons.budgetDelta.toRevision}):{" "}
                <strong>
                  {data.historicalComparisons.budgetDelta.currency}{" "}
                  {data.historicalComparisons.budgetDelta.delta}
                </strong>
              </p>
            )}

            <form
              onSubmit={onSaveMemory}
              aria-label="Record project memory note"
            >
              <label>
                Memory category
                <select
                  value={memCategory}
                  onChange={(e) => setMemCategory(e.target.value)}
                >
                  <option value="lesson">Lesson learned</option>
                  <option value="decision_rationale">Decision rationale</option>
                  <option value="risk_note">Risk note</option>
                  <option value="assumption">Assumption</option>
                  <option value="handover_note">Handover note</option>
                </select>
              </label>
              <label>
                Memory title
                <input
                  type="text"
                  value={memTitle}
                  onChange={(e) => setMemTitle(e.target.value)}
                  required
                />
              </label>
              <label>
                Memory summary
                <input
                  type="text"
                  value={memSummary}
                  onChange={(e) => setMemSummary(e.target.value)}
                  required
                />
              </label>
              {manager && (
                <label>
                  <input
                    type="checkbox"
                    checked={memRestricted}
                    onChange={(e) => setMemRestricted(e.target.checked)}
                  />{" "}
                  Managers only
                </label>
              )}
              <button type="submit" disabled={busy}>
                Save project memory
              </button>
            </form>

            <div className="boq-ledger">
              <table>
                <thead>
                  <tr>
                    <th>Category</th>
                    <th>Title</th>
                    <th>Summary</th>
                    <th>Visibility</th>
                  </tr>
                </thead>
                <tbody>
                  {data.memoryNotes.map((m) => (
                    <tr key={m.id}>
                      <td>{m.category}</td>
                      <td>{m.title}</td>
                      <td>{m.summary}</td>
                      <td>
                        {m.managers_only ? "Managers only" : "Project team"}
                      </td>
                    </tr>
                  ))}
                  {data.memoryNotes.length === 0 && (
                    <tr>
                      <td colSpan={4}>No project memory entries yet.</td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {manager && (
            <div className="safety-entry" hidden={!mode.show("scenario")}>
              <h3>Try a cost or schedule change</h3>
              <p className="muted">
                Runs deterministic scenario math only (
                <code>isolated: true</code>,{" "}
                <code>mutatesLiveLedgers: false</code>).
              </p>
              <form
                onSubmit={onSimulate}
                aria-label="Commercial what-if simulator"
              >
                <label>
                  Scenario name
                  <input
                    type="text"
                    aria-label="Scenario name"
                    value={simName}
                    onChange={(e) => setSimName(e.target.value)}
                    required
                  />
                </label>
                <label>
                  Currency
                  <select
                    value={simCurrency}
                    onChange={(e) => setSimCurrency(e.target.value)}
                  >
                    <option value="INR">INR</option>
                    <option value="USD">USD</option>
                    <option value="AED">AED</option>
                    <option value="EUR">EUR</option>
                    <option value="GBP">GBP</option>
                  </select>
                </label>
                <label>
                  Cost delta
                  <input
                    type="text"
                    aria-label="Cost delta"
                    value={simCostDelta}
                    onChange={(e) => setSimCostDelta(e.target.value)}
                    required
                  />
                </label>
                <label>
                  Revenue delta
                  <input
                    type="text"
                    aria-label="Revenue delta"
                    value={simRevDelta}
                    onChange={(e) => setSimRevDelta(e.target.value)}
                    required
                  />
                </label>
                <label>
                  Delay (days)
                  <input
                    type="number"
                    aria-label="Delay (days)"
                    value={simDelayDays}
                    onChange={(e) => setSimDelayDays(e.target.value)}
                  />
                </label>
                <label>
                  Assumptions
                  <input
                    type="text"
                    aria-label="Assumptions"
                    value={simAssumptions}
                    onChange={(e) => setSimAssumptions(e.target.value)}
                    required
                  />
                </label>
                <button type="submit" disabled={busy}>
                  Run isolated simulation
                </button>
              </form>

              <div className="boq-ledger">
                <table>
                  <thead>
                    <tr>
                      <th>Scenario</th>
                      <th>Currency</th>
                      <th>Simulated EAC</th>
                      <th>Simulated Margin</th>
                      <th>Delay (d)</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.simulations.map((s) => (
                      <tr key={s.id}>
                        <td>{s.scenario_name}</td>
                        <td>{s.currency}</td>
                        <td>{s.simulated_eac}</td>
                        <td>{s.simulated_margin}</td>
                        <td>{s.schedule_delay_days}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          <div className="safety-entry" hidden={!mode.show("draft")}>
            <h3>Start from a note or photograph</h3>
            <p className="muted">
              Supported voice languages:{" "}
              {data.validatedCapabilities.voiceLanguages.join(", ")}.{" "}
              {data.validatedCapabilities.voiceInputMode}
            </p>
            <form onSubmit={onVoiceDraft} aria-label="Voice draft generator">
              <fieldset
                disabled={voiceSubmissionLocked && !voiceConfirmedReportId}
              >
                <label>
                  Language
                  <select
                    aria-label="Voice language"
                    value={voiceLang}
                    onChange={(e) => {
                      invalidateVoiceDraft();
                      setVoiceLang(
                        e.target.value as "en" | "hi" | "ta" | "mr" | "es",
                      );
                    }}
                  >
                    <option value="en">English (en)</option>
                    <option value="hi">Hindi (hi)</option>
                    <option value="ta">Tamil (ta)</option>
                    <option value="mr">Marathi (mr)</option>
                    <option value="es">Spanish (es)</option>
                  </select>
                </label>
                <label>
                  Target task (optional)
                  <select
                    aria-label="Voice target task"
                    value={voiceTaskId}
                    onChange={(e) => {
                      invalidateVoiceDraft();
                      setVoiceTaskId(e.target.value);
                    }}
                  >
                    <option value="">Auto-match from transcript</option>
                    {tasks.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name} ({t.unit})
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Voice transcript
                  <input
                    type="text"
                    aria-label="Voice transcript"
                    placeholder="e.g. Completed 18.5 m3 pour on Slab Level 2"
                    value={voiceTranscript}
                    onChange={(e) => {
                      invalidateVoiceDraft();
                      setVoiceTranscript(e.target.value);
                    }}
                    required
                  />
                </label>
                <button type="button" disabled={busy} onClick={toggleDictation}>
                  {dictating ? "Stop microphone" : "Dictate via microphone"}
                </button>
                <button type="submit" disabled={busy || dictating}>
                  Generate voice draft
                </button>
                <p className="muted" role="status">
                  {dictationStatus}
                </p>
              </fieldset>
            </form>

            {voiceResult && (
              <div className="safety-entry" aria-label="Voice draft review">
                <p>
                  <strong>Requires Human Confirmation:</strong>{" "}
                  {String(voiceResult.draft.requiresHumanConfirmation)} ·{" "}
                  <strong>Auto-submitted:</strong>{" "}
                  {String(voiceResult.draft.autoSubmitted)} ·{" "}
                  <strong>Abstained:</strong> {String(voiceResult.abstained)}
                </p>
                {voiceResult.uncertaintyReason && (
                  <p role="status">{voiceResult.uncertaintyReason}</p>
                )}
                <p>
                  Task:{" "}
                  <strong>{voiceResult.draft.taskName ?? "Unmatched"}</strong> ·
                  Detected unit:{" "}
                  <strong>{voiceResult.draft.detectedUnit ?? "—"}</strong>
                </p>
                <label>
                  Human-reviewed quantity
                  <input
                    type="text"
                    aria-label="Human-reviewed quantity"
                    disabled={voiceSubmissionLocked}
                    value={editedVoiceQty}
                    onChange={(e) => setEditedVoiceQty(e.target.value)}
                  />
                </label>
                <p className="muted">
                  Clean notes: {voiceResult.draft.cleanNotes}
                </p>
                {manager ? (
                  <p className="muted">
                    Field report submission requires the assigned engineer
                    account; managers review submitted reports in Reports.
                  </p>
                ) : (
                  <form
                    onSubmit={onConfirmVoiceReport}
                    aria-label="Confirm voice report submission"
                  >
                    <label>
                      Confirmed report task
                      <select
                        aria-label="Confirmed report task"
                        disabled={voiceSubmissionLocked}
                        value={voiceConfirmTaskId}
                        onChange={(e) => setVoiceConfirmTaskId(e.target.value)}
                      >
                        <option value="">Select task</option>
                        {tasks.map((t) => (
                          <option key={t.id} value={t.id}>
                            {t.name} ({t.unit})
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      Confirmed work date
                      <input
                        type="date"
                        aria-label="Confirmed work date"
                        disabled={voiceSubmissionLocked}
                        value={voiceConfirmDate}
                        onChange={(e) => setVoiceConfirmDate(e.target.value)}
                        required
                      />
                    </label>
                    <label>
                      Confirmed site notes
                      <input
                        type="text"
                        aria-label="Confirmed site notes"
                        disabled={voiceSubmissionLocked}
                        value={voiceConfirmNotes}
                        onChange={(e) => setVoiceConfirmNotes(e.target.value)}
                        required
                      />
                    </label>
                    <label>
                      Confirmed report photo (PNG/JPEG)
                      <input
                        type="file"
                        accept="image/png,image/jpeg"
                        aria-label="Confirmed report photo"
                        disabled={voiceSubmissionLocked}
                        onChange={handleVoiceConfirmPhoto}
                      />
                    </label>
                    <button
                      type="submit"
                      disabled={busy || !!voiceConfirmedReportId}
                    >
                      Confirm and submit field report
                    </button>
                    {voiceConfirmedReportId && (
                      <p
                        role="status"
                        aria-label="Confirmed field report status"
                      >
                        Persisted field report ID: {voiceConfirmedReportId}
                      </p>
                    )}
                  </form>
                )}
              </div>
            )}

            <form onSubmit={onPhotoDraft} aria-label="Photo observation draft">
              <label>
                Photo file (PNG/JPEG)
                <input
                  type="file"
                  accept="image/png,image/jpeg"
                  aria-label="Photo file"
                  disabled={busy}
                  onChange={handlePhotoFile}
                />
              </label>
              <label>
                Photo task (optional)
                <select
                  aria-label="Photo target task"
                  value={photoTaskId}
                  disabled={busy}
                  onChange={(e) => {
                    setPhotoTaskId(e.target.value);
                    setPhotoResult(null);
                  }}
                >
                  <option value="">Select task</option>
                  {tasks.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Observation note
                <input
                  type="text"
                  aria-label="Photo observation note"
                  value={photoNote}
                  disabled={busy}
                  onChange={(e) => {
                    setPhotoNote(e.target.value);
                    setPhotoResult(null);
                  }}
                />
              </label>
              <button type="submit" disabled={busy || !photoB64}>
                Analyze photo for draft
              </button>
            </form>

            {photoResult && (
              <div className="safety-entry" aria-label="Photo draft review">
                <p>
                  <strong>Media:</strong> {photoResult.mediaType} (
                  {photoResult.dimensions}) · <strong>SHA-256:</strong>{" "}
                  {photoResult.imageDigest.slice(0, 16)} ·{" "}
                  <strong>Confidence:</strong>{" "}
                  {photoResult.suggestion.confidence} ·{" "}
                  <strong>Abstained:</strong> {String(photoResult.abstained)} ·{" "}
                  <strong>Can certify construction:</strong>{" "}
                  {String(photoResult.suggestion.canCertifyConstruction)}
                </p>
                {photoResult.provenanceStatus && (
                  <p className="muted">
                    Provenance: {photoResult.provenanceStatus}
                    {photoResult.confidenceBasis
                      ? ` — ${photoResult.confidenceBasis}`
                      : ""}
                  </p>
                )}
                {photoResult.uncertaintyReason && (
                  <p role="status">{photoResult.uncertaintyReason}</p>
                )}
                <p>{photoResult.suggestion.observationDraft}</p>
                {photoResult.matchingReports &&
                  photoResult.matchingReports.length > 0 && (
                    <section aria-label="Field reports using this photograph">
                      <h4>Field reports using this photograph</h4>
                      <p>
                        Review the latest matching reports before recording
                        additional work.
                      </p>
                      <ul>
                        {photoResult.matchingReports.map((report) => (
                          <li key={report.id}>
                            <a
                              href={`/v1/projects/${project}/reports/${report.id}/photo`}
                              target="_blank"
                              rel="noreferrer"
                            >
                              {report.workDate} · original photograph
                            </a>
                            {" · "}
                            {report.quantity} {report.unit} reported ·{" "}
                            {report.status}
                          </li>
                        ))}
                      </ul>
                    </section>
                  )}
              </div>
            )}
          </div>
        </>
      )}
    </section>
  );
}
