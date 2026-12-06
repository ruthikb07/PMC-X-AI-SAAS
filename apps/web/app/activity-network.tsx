"use client";
import { useState, useEffect, useRef, type FormEvent } from "react";
import type { Request } from "./rfqs";
import type {
  ActivityInput,
  ActivityDates,
} from "../../../packages/contracts/critical-path";
type Activity = ActivityInput & {
  revision: number;
  name: string;
  task_id: string | null;
  task: string | null;
  reason: string;
  author: string;
};
type Data = {
  activities: Activity[];
  dates: ActivityDates[];
  finish: string | null;
  manager: boolean;
  history: Activity[];
  tasks: { id: string; name: string }[];
  calendars: {
    code: string;
    revision: number;
    name: string;
    time_zone: string;
  }[];
};
function Editor({
  data,
  current,
  busy,
  save,
}: {
  data: Data;
  current?: Activity;
  busy: boolean;
  save: (v: Record<string, unknown>) => void;
}) {
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget),
      [calendar, revision] = String(form.get("calendar")).split("/");
    save({
      expectedRevision: current?.revision ?? 0,
      code: form.get("code"),
      name: form.get("name"),
      task: form.get("task") || null,
      calendar,
      calendarRevision: Number(revision),
      earliestStart: form.get("start"),
      duration: Number(form.get("duration")),
      predecessors: form.getAll("predecessor"),
      reason: form.get("reason"),
    });
  }
  return (
    <form onSubmit={submit}>
      <fieldset disabled={busy}>
        <legend>
          {current ? "Revise " + current.code : "New activity or milestone"}
        </legend>
        <label>
          Activity code
          <input
            name="code"
            required
            readOnly={!!current}
            maxLength={40}
            defaultValue={current?.code}
          />
        </label>
        <label>
          Activity name
          <input
            name="name"
            required
            maxLength={140}
            defaultValue={current?.name}
          />
        </label>
        <label>
          Linked task
          <select
            name="task"
            aria-label="Linked task"
            defaultValue={current?.task_id ?? ""}
          >
            <option value="">No linked task</option>
            {data.tasks.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          Working calendar
          <select
            name="calendar"
            aria-label="Working calendar"
            defaultValue={
              current
                ? current.calendar_code + "/" + current.calendar_revision
                : undefined
            }
          >
            {data.calendars.map((c) => (
              <option
                key={c.code + "/" + c.revision}
                value={c.code + "/" + c.revision}
              >
                {c.code} · Revision {c.revision} · {c.time_zone}
              </option>
            ))}
          </select>
        </label>
        <label>
          Earliest permitted start
          <input
            name="start"
            type="date"
            required
            defaultValue={current?.earliest_start}
          />
        </label>
        <label>
          Duration in working days
          <input
            name="duration"
            type="number"
            required
            min={0}
            max={36500}
            step={1}
            defaultValue={current?.duration ?? 1}
          />
        </label>
        <p>
          Enter 0 for an end-of-day milestone. Work starts on the next working
          day after its predecessors finish.
        </p>
        <fieldset>
          <legend>Finish-to-start predecessors</legend>
          {data.activities
            .filter((a) => a.code !== current?.code)
            .map((a) => (
              <label key={a.code}>
                <input
                  name="predecessor"
                  type="checkbox"
                  value={a.code}
                  defaultChecked={current?.predecessors.includes(a.code)}
                />
                {a.code} · {a.name}
              </label>
            ))}
        </fieldset>
        <label>
          Activity change reason
          <input name="reason" required maxLength={600} />
        </label>
        <button>Save activity revision</button>
      </fieldset>
    </form>
  );
}
export default function ActivityNetwork({
  project,
  request,
}: {
  project: string;
  request: Request;
}) {
  const url = "/v1/projects/" + project + "/activity-network";
  const [data, setData] = useState<Data | null>(null),
    [busy, setBusy] = useState(true),
    [message, setMessage] = useState(""),
    [error, setError] = useState(""),
    [edit, setEdit] = useState(""),
    [sequence, setSequence] = useState(0);
  const live = useRef(false),
    retry = useRef<{ key: string; operation: string } | null>(null);
  async function load(body?: Record<string, unknown>) {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      let saved;
      if (body) {
        const key = JSON.stringify(body);
        if (retry.current?.key !== key)
          retry.current = { key, operation: crypto.randomUUID() };
        saved = await request<{ code: string; revision: number }>(url, {
          ...body,
          operation: retry.current.operation,
        });
      }
      const result = await request<Data>(url);
      if (live.current) {
        setData(result);
        setSequence((s) => s + 1);
        retry.current = null;
        if (saved) {
          setMessage(
            "Saved " + saved.code + " revision " + saved.revision + ".",
          );
          setEdit("");
        }
      }
    } catch (e) {
      if (live.current) {
        if ([401, 403, 404].includes((e as { status: number }).status))
          setData(null);
        setError((e as Error).message);
      }
    } finally {
      if (live.current) setBusy(false);
    }
  }
  useEffect(() => {
    live.current = true;
    void load();
    return () => {
      live.current = false;
    };
  }, [url, request]);
  const byCode = new Map(data?.activities.map((a) => [a.code, a]));
  return (
    <section className="panel boq">
      <h2>Activity schedule</h2>
      <button disabled={busy} onClick={() => void load()}>
        Refresh schedule
      </button>
      {busy && !data && <p>Loading schedule…</p>}
      {error && <p role="alert">{error}</p>}
      {message && <p role="status">{message}</p>}
      {data && (
        <>
          {data.manager &&
            (data.calendars.length ? (
              <details>
                <summary>Manage activities</summary>
                <label>
                  Activity to edit
                  <select
                    aria-label="Activity to edit"
                    value={edit}
                    onChange={(e) => setEdit(e.target.value)}
                  >
                    <option value="">New activity</option>
                    {data.activities.map((a) => (
                      <option key={a.code}>{a.code}</option>
                    ))}
                  </select>
                </label>
                <Editor
                  key={edit + "/" + sequence}
                  current={byCode.get(edit)}
                  data={data}
                  busy={busy}
                  save={(v) => void load(v)}
                />
              </details>
            ) : (
              <p>Publish a working calendar to schedule the first activity.</p>
            ))}
          {data.finish ? (
            <>
              <h3>Calculated finish · {data.finish}</h3>
              <p>
                Float is the number of working days an activity can move while
                preserving the project finish. Driving predecessors set its
                earliest start.
              </p>
              <div className="boq-ledger activity-dates">
                <table aria-label="Calculated activity dates">
                  <thead>
                    <tr>
                      {[
                        "Activity",
                        "Early start",
                        "Early finish",
                        "Late start",
                        "Late finish",
                        "Float (days)",
                        "Drives finish",
                        "Driving predecessors",
                      ].map((v) => (
                        <th key={v} scope="col">
                          {v}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {data.dates.map((d) => {
                      const a = byCode.get(d.code)!;
                      return (
                        <tr
                          key={a.code}
                          className={d.drivesFinish ? "driving" : undefined}
                        >
                          <th scope="row">
                            {a.code} · {a.name}
                            <small>
                              {a.duration
                                ? a.duration +
                                  (a.duration === 1
                                    ? " working day"
                                    : " working days")
                                : "End-of-day milestone"}{" "}
                              · {a.calendar_code} r{a.calendar_revision}
                              {a.task ? " · " + a.task : ""}
                            </small>
                          </th>
                          <td>{d.earlyStart}</td>
                          <td>{d.earlyFinish}</td>
                          <td>{d.lateStart}</td>
                          <td>{d.lateFinish}</td>
                          <td>{d.float}</td>
                          <td>{d.drivesFinish ? "Yes" : "No"}</td>
                          <td>{d.drivers.join(", ") || "—"}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <details>
                <summary>Activity revision history</summary>
                {data.history.map((a) => (
                  <p key={a.code + "/" + a.revision}>
                    <strong>
                      {a.code} · Revision {a.revision} · {a.name}
                    </strong>
                    <br />
                    {a.earliest_start} · {a.duration} working days ·{" "}
                    {a.calendar_code} r{a.calendar_revision} · Predecessors{" "}
                    {a.predecessors.join(", ") || "none"}
                    <br />
                    {a.author} · {a.reason}
                  </p>
                ))}
              </details>
            </>
          ) : (
            <p>No activities have been scheduled.</p>
          )}
        </>
      )}
    </section>
  );
}
