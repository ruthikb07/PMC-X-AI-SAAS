"use client";
import { useState } from "react";
import type { Request } from "./rfqs";
import type { ActivityNetworkData } from "./activity-network";
import type { ActivityDates as Dates } from "../../../packages/contracts/critical-path";
type Reference = { key: string; name: string };
type Inspection = {
  sourceProject: string;
  count: number;
  tasks: Reference[];
  calendars: Reference[];
};
function revisionCount(count: number) {
  return count + " activity revision" + (count === 1 ? "" : "s");
}
type Inputs = {
  name: string;
  task_id: string | null;
  calendar_code: string;
  calendar_revision: number;
  earliest_start: string;
  duration: number;
  predecessors: string[];
};
type Preview = {
  preview: string;
  changed: number;
  finishBefore: string | null;
  finishAfter: string | null;
  impacts: {
    code: string;
    action: string;
    before: Dates | null;
    after: Dates;
    oldInputs: Inputs | null;
    newInputs: Inputs | null;
  }[];
};
export default function ScheduleExchange({
  project,
  data,
  request,
  refresh,
  denied,
}: {
  project: string;
  data: ActivityNetworkData;
  request: Request;
  refresh: () => Promise<void>;
  denied: () => void;
}) {
  const url = "/v1/projects/" + project + "/activity-network/exchange";
  const [file, setFile] = useState<unknown>(null),
    [inspection, setInspection] = useState<Inspection | null>(null),
    [preview, setPreview] = useState<Preview | null>(null),
    [taskMap, setTasks] = useState<Record<string, string>>({}),
    [calendarMap, setCalendars] = useState<Record<string, string>>({}),
    [busy, setBusy] = useState(false),
    [message, setMessage] = useState(""),
    [error, setError] = useState(""),
    [op, setOp] = useState("");
  async function run(work: () => Promise<void>) {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      await work();
    } catch (e) {
      const issue = e as Error & { status?: number };
      if ([401, 403, 404].includes(issue.status ?? 0)) denied();
      else {
        if (issue.status === 409) setPreview(null);
        setError(issue.message);
      }
    } finally {
      setBusy(false);
    }
  }
  async function inspect(source?: File) {
    setPreview(null);
    setInspection(null);
    setFile(null);
    if (!source) return;
    if (source.size > 5 * 1024 * 1024)
      throw Error("Choose a schedule file smaller than 5 MiB.");
    const content = JSON.parse((await source.text()).replace(/^\uFEFF/, "")),
      refs = await request<Inspection>(url + "/inspect", content);
    const same = refs.sourceProject === project;
    setTasks(
      Object.fromEntries(
        refs.tasks.map((r) => [
          r.key,
          same && data.tasks.some((t) => t.id === r.key) ? r.key : "",
        ]),
      ),
    );
    setCalendars(
      Object.fromEntries(
        refs.calendars.map((r) => [
          r.key,
          same &&
          data.calendars.some((c) => c.code + "/" + c.revision === r.key)
            ? r.key
            : "",
        ]),
      ),
    );
    setFile(content);
    setInspection(refs);
  }
  function payload() {
    return {
      file,
      tasks: (inspection?.tasks ?? []).map((r) => ({
        source: r.key,
        target: taskMap[r.key] === "none" ? null : taskMap[r.key],
      })),
      calendars: (inspection?.calendars ?? []).map((r) => {
        const [target, rev] = calendarMap[r.key].split("/");
        return { source: r.key, target, revision: Number(rev) };
      }),
    };
  }
  function describe(v: Inputs) {
    return [
      v.name,
      data.tasks.find((t) => t.id === v.task_id)?.name ?? "Unassigned",
      v.calendar_code + " R" + v.calendar_revision,
      "Earliest " + v.earliest_start,
      v.duration + " working days",
      "Predecessors " + (v.predecessors.join(", ") || "none"),
    ].join(" · ");
  }
  function dates(d: Dates) {
    return (
      d.earlyStart +
      " – " +
      d.earlyFinish +
      " · Latest " +
      d.lateStart +
      " – " +
      d.lateFinish +
      " · Float " +
      d.float +
      " working days" +
      (d.drivers.length ? " · Driven by " + d.drivers.join(", ") : "") +
      (d.drivesFinish ? " · Drives finish" : "")
    );
  }
  return (
    <details>
      <summary>Schedule import and export</summary>
      <section aria-label="Schedule exchange">
        <h3>Schedule exchange</h3>
        <button
          disabled={busy}
          onClick={() =>
            void run(async () => {
              const documentFile = await request(url);
              const href = URL.createObjectURL(
                new Blob([JSON.stringify(documentFile, null, 2)], {
                  type: "application/json",
                }),
              );
              const a = document.createElement("a");
              a.href = href;
              a.download = "construction-schedule-v1.json";
              a.click();
              setTimeout(() => URL.revokeObjectURL(href), 1000);
            })
          }
        >
          Export schedule JSON
        </button>
        <fieldset disabled={busy}>
          <legend>Import activities</legend>
          <label>
            Schedule file
            <input
              type="file"
              accept=".json,application/json"
              onChange={(e) => {
                const source = e.currentTarget.files?.[0];
                void run(() => inspect(source));
              }}
            />
          </label>
          {inspection && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void run(async () => {
                  setPreview(null);
                  const result = await request<Preview>(
                    url + "/preview",
                    payload(),
                  );
                  setOp(crypto.randomUUID());
                  setPreview(result);
                });
              }}
            >
              <p>
                {inspection.count} source{" "}
                {inspection.count === 1 ? "activity" : "activities"} ·{" "}
                {inspection.sourceProject === project
                  ? "This project"
                  : "Another project"}{" "}
                · Existing activities omitted from the file are retained.
              </p>
              {inspection.tasks.map((r) => (
                <label key={r.key}>
                  Destination task for {r.name}
                  <select
                    aria-label={"Destination task for " + r.name}
                    required
                    value={taskMap[r.key]}
                    onChange={(e) => {
                      setTasks({ ...taskMap, [r.key]: e.target.value });
                      setPreview(null);
                    }}
                  >
                    <option value="" disabled>
                      Choose a task
                    </option>
                    <option value="none">Leave unassigned</option>
                    {data.tasks.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name}
                      </option>
                    ))}
                  </select>
                </label>
              ))}
              {inspection.calendars.map((r) => (
                <label key={r.key}>
                  Calendar for {r.key} · {r.name}
                  <select
                    aria-label={"Destination calendar for " + r.key}
                    required
                    value={calendarMap[r.key]}
                    onChange={(e) => {
                      setCalendars({ ...calendarMap, [r.key]: e.target.value });
                      setPreview(null);
                    }}
                  >
                    <option disabled value="">
                      Choose a calendar revision
                    </option>
                    {data.calendars.map((c) => (
                      <option
                        key={c.code + "/" + c.revision}
                        value={c.code + "/" + c.revision}
                      >
                        {c.code} R{c.revision} · {c.name} · {c.time_zone}
                      </option>
                    ))}
                  </select>
                </label>
              ))}
              <button>Preview schedule import</button>
            </form>
          )}
          {preview && (
            <>
              <h4>Import impact</h4>
              <p>
                {revisionCount(preview.changed)} · Project finish{" "}
                {preview.finishBefore ?? "unscheduled"} →{" "}
                {preview.finishAfter ?? "unscheduled"}
              </p>
              {preview.impacts.map((r) => (
                <article className="field-quantity" key={r.code}>
                  <h4>
                    {r.code} · {r.action}
                  </h4>
                  {r.oldInputs && (
                    <p>Current inputs · {describe(r.oldInputs)}</p>
                  )}
                  {r.newInputs && (
                    <p>Proposed inputs · {describe(r.newInputs)}</p>
                  )}
                  <p>
                    {r.before
                      ? "Current dates · " + dates(r.before)
                      : "New activity"}
                    <br />
                    Proposed dates · {dates(r.after)}
                  </p>
                </article>
              ))}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const reason = new FormData(e.currentTarget).get("reason");
                  void run(async () => {
                    const saved = await request<{ revisions: unknown[] }>(
                      url + "/apply",
                      {
                        ...payload(),
                        operation: op,
                        preview: preview.preview,
                        reason,
                      },
                    );
                    setPreview(null);
                    setMessage(
                      "Import recorded · " +
                        revisionCount(saved.revisions.length) +
                        ".",
                    );
                    await refresh();
                  });
                }}
              >
                <label>
                  Schedule import reason
                  <input name="reason" required maxLength={600} />
                </label>
                <button>Apply reviewed schedule import</button>
              </form>
            </>
          )}
        </fieldset>
        {busy && <p role="status">Processing schedule exchange…</p>}
        {error && <p role="alert">{error}</p>}
        {message && <p role="status">{message}</p>}
        {data.imports.length > 0 && (
          <details>
            <summary>Recorded imports ({data.imports.length})</summary>
            {data.imports.map((i) => (
              <article key={i.id}>
                <h4>{i.reason}</h4>
                <p>
                  {i.author} · {new Date(i.recorded_at).toLocaleString()} ·{" "}
                  {revisionCount(i.revisions.length)}
                </p>
                <p>
                  {i.revisions
                    .map((r) => r.code + " R" + r.revision)
                    .join(", ")}
                </p>
              </article>
            ))}
          </details>
        )}
      </section>
    </details>
  );
}
