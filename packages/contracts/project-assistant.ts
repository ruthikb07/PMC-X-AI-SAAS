import type { ProjectRole } from "./roles.ts";
import type { Overview } from "./views.ts";

export type Source = {
  kind: string;
  entityId: string;
  revision?: number;
  title: string;
  excerpt: string;
};
export type Answer = {
  text: string;
  sources: Source[];
  draft?: string;
  turnId?: string;
  generated?: boolean;
  needsSelection?: boolean;
};
export type Evidence = {
  id?: string;
  provider?: { kind: string };
  needsSelection?: boolean;
  abstained: boolean;
  uncertaintyReason?: string | null;
  conflictingEvidenceDetected?: boolean;
  untrustedSignalsDetected?: string[];
  answer: string;
  citations: Source[];
};
export const canAsk = (role: ProjectRole) =>
  role === "manager" || role === "engineer";
export function restrictAction(query: string) {
  return /\b(approve|certify|pay|disburse|authori[sz]e|issue (?:a |the )?permit|delete|submit|send|transfer|sign off)\b/i.test(
    query,
  );
}
export function assistantRole(question: string, role: ProjectRole) {
  if (!canAsk(role)) return null;
  if (
    /\b(cash|costs?|payments?|money|committed|budget|spend|expenses?|bills?|finance|financial|profit)\b/i.test(
      question,
    )
  )
    return role === "manager" ? "commercial" : null;
  if (
    /\b(drawings?|documents?|blueprints?|sheet|revision|plans?)\b/i.test(
      question,
    )
  )
    return "document";
  if (/\b(schedule|late|delays?|deadline|slip|finish)\b/i.test(question))
    return "planning";
  return "site";
}
export function explain(record: Evidence): Answer {
  if (record.abstained || !record.citations?.length)
    return {
      text:
        "I couldn’t verify that from the records you can access. " +
        (record.uncertaintyReason || "Try a task name or drawing title."),
      sources: [],
    };
  if (record.needsSelection)
    return {
      text: record.answer,
      needsSelection: true,
      sources: record.citations.filter((s) => s.kind === "task"),
    };
  const text = record.answer.replace(
    /^\[[^\]]+\] Grounded summary across \d+ authorized citation\(s\):\s*/,
    "",
  );
  const warning = record.conflictingEvidenceDetected
    ? "Some reports disagree. Check the original reports before using these figures. "
    : "";
  const body = text.startsWith(record.citations[0].title + ":")
    ? "Here are the matching records."
    : text;
  return {
    text: warning + body,
    // The constrained local model receives and cites only the first source.
    // Preserve the complete result set for search and in the server audit.
    sources:
      record.provider?.kind === "local-language-model"
        ? record.citations.slice(0, 1)
        : record.citations,
    ...(record.id
      ? {
          turnId: record.id,
          generated: record.provider?.kind === "local-language-model",
        }
      : {}),
  };
}
export function summarize(
  kind: "overdue" | "reports" | "today",
  data: Pick<Overview, "tasks" | "reports">,
  role: ProjectRole,
): Answer {
  if (!canAsk(role))
    return { text: "Ask the project manager about this work.", sources: [] };
  const late = data.tasks.filter((t) => t.overdue);
  const pending = data.reports.filter((r) =>
    role === "manager"
      ? r.status === "submitted" && !r.own
      : r.status === "returned",
  );
  const items: Source[] = late.map((t) => ({
    kind: "task",
    entityId: t.id,
    title: t.name,
    excerpt:
      "Due " +
      t.due +
      " · Approved " +
      t.approved +
      " of " +
      t.planned +
      " " +
      t.unit,
  }));
  const reports: Source[] = pending.map((r) => ({
    kind: "report",
    entityId: r.id,
    title: r.task,
    excerpt: r.work_date + " · " + r.quantity + " " + r.unit + " · " + r.status,
  }));
  const line = late.length
    ? late.length + " overdue task" + (late.length === 1 ? "" : "s") + "."
    : "No overdue tasks in this project view.";
  const review =
    pending.length +
    " site report" +
    (pending.length === 1 ? "" : "s") +
    (role === "manager"
      ? " waiting for your review."
      : " returned for changes.");
  return kind === "overdue"
    ? { text: line, sources: items }
    : kind === "reports"
      ? { text: review, sources: reports }
      : { text: line + " " + review, sources: [...reports, ...items] };
}

// A reviewable, unsent summary of dated reports. Never add quantities across
// different units or describe current approvals as work approved during the week.
export function weeklyUpdate(
  data: Pick<Overview, "projectDate" | "reports">,
  role: ProjectRole,
): Answer {
  const end = data.projectDate;
  if (role !== "manager" || !end || !/^\d{4}-\d{2}-\d{2}$/.test(end))
    return {
      text: "A project manager and a current project date are needed to draft an update.",
      sources: [],
    };
  const from = new Date(end + "T00:00:00Z");
  if (Number.isNaN(from.getTime()))
    return { text: "Check the project date first.", sources: [] };
  from.setUTCDate(from.getUTCDate() - 6);
  const start = from.toISOString().slice(0, 10);
  const states = {
    approved: "Approved",
    submitted: "Awaiting review",
    returned: "Returned for changes",
  };
  const records = data.reports.filter(
    (r) =>
      r.work_date >= start && r.work_date <= end && r.status !== "superseded",
  );
  const sources: Source[] = [],
    lines: string[] = [];
  for (const [state, label] of Object.entries(states)) {
    for (const r of records.filter((r) => r.status === state)) {
      const excerpt =
        r.work_date + " · " + r.quantity + " " + r.unit + " · " + label;
      sources.push({ kind: "report", entityId: r.id, title: r.task, excerpt });
      lines.push(
        label +
          " · " +
          r.work_date +
          " · " +
          r.task.replace(/[\r\n]+/g, " ") +
          " · " +
          r.quantity +
          " " +
          r.unit +
          " [" +
          sources.length +
          "]",
      );
    }
  }
  if (!lines.length)
    return {
      text: "I couldn’t find site reports dated " + start + " to " + end + ".",
      sources: [],
    };
  return {
    text: "Here’s a draft for your review. It uses work dates and the current status of each report. Edits stay here until you leave this project page.",
    draft: ["Site update · " + start + " to " + end, ...lines].join("\n"),
    sources,
  };
}

// Offer a useful next question for the latest verified task only.
export function taskPrompt(question: string, answer: Answer) {
  if (!answer.turnId || answer.sources[0]?.kind !== "task") return null;
  return /\b(when|due|deadline)\b/i.test(question)
    ? "What is its progress?"
    : "When is it due?";
}

export function clarifyTask(question: string, source: Source, answer: Answer) {
  if (!answer.needsSelection || source.kind !== "task") return null;
  const title = source.title.trim();
  if (
    !title ||
    restrictAction(title) ||
    answer.sources.filter(
      (s) => s.title.trim().toLowerCase() === title.toLowerCase(),
    ).length !== 1
  )
    return null;
  return /\b(when|due|deadline)\b/i.test(question)
    ? "When is " + title + " due?"
    : "Show progress for " + title;
}
