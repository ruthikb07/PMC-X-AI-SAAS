"use client";
import { NextStep } from "./components/next-step";
import { useState, useEffect, useRef, type FormEvent } from "react";
import type { Request } from "./rfqs";
import ScheduleTimeline from "./schedule-timeline";
import ScheduleExchange from "./schedule-exchange";
import PlanningResources from "./planning-resources";
import ScheduleProgress from "./schedule-progress";
import ScheduleDelays, { type DelayRevision } from "./schedule-delays";
import ScheduleRecovery, { type RecoveryPlan } from "./schedule-recovery";
import ScheduleScenarios from "./schedule-scenarios";
import {
  calendarDayVariance,
  formatActivityDependencies,
  normalizeDependencyLinks,
  type ActivityInput,
  type ActivityDates,
  type DependencyLink,
  type DependencyType,
} from "../../../packages/contracts/critical-path";
type Activity = ActivityInput & {
  revision: number;
  name: string;
  task_id: string | null;
  task: string | null;
  reason: string;
  author: string;
};
export type ActivityNetworkData = {
  imports: {
    id: string;
    reason: string;
    author: string;
    recorded_at: string;
    revisions: { code: string; revision: number }[];
  }[];
  recoveryPlans: RecoveryPlan[];
  delays: DelayRevision[];
  delayDocuments: { id: string; name: string; revision: number }[];
  scenarios: {
    id: string;
    name: string;
    original_finish: string;
    simulated_finish: string;
    network_hash: string;
  }[];
  networkHash: string;
  baselines: {
    version: number;
    name: string;
    reason: string;
    author: string;
    reviewer: string | null;
    review_reason: string | null;
    status: "pending" | "approved" | "returned";
    can_review: boolean;
    network_hash: string;
    finish: string;
    activities: (Activity & ActivityDates)[];
  }[];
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
type Data = ActivityNetworkData;
function variance(planned: string, current: string) {
  const days = calendarDayVariance(planned, current);
  return days === 0
    ? "On plan"
    : Math.abs(days) +
        (Math.abs(days) === 1 ? " day" : " days") +
        (days > 0 ? " later" : " earlier");
}
function Baselines({
  data,
  busy,
  save,
}: {
  data: Data;
  busy: boolean;
  save: (body: Record<string, unknown>, path: string) => void;
}) {
  const [version, setVersion] = useState(0);
  const selected =
    data.baselines.find((b) => b.version === version) ?? data.baselines[0];
  const current = new Map(data.dates.map((row) => [row.code, row]));
  const captured = new Set(selected?.activities.map((a) => a.code));
  const canSubmit =
    data.manager &&
    !data.baselines.some(
      (b) => b.network_hash === data.networkHash && b.status !== "returned",
    );
  return (
    <section aria-label="Schedule baselines">
      <h3>Schedule baselines</h3>
      {canSubmit && (
        <details>
          <summary>Submit the current schedule</summary>
          <form
            onSubmit={(event) => {
              event.preventDefault();
              const f = new FormData(event.currentTarget);
              setVersion(0);
              save(
                {
                  name: f.get("name"),
                  reason: f.get("reason"),
                  networkHash: data.networkHash,
                },
                "/baselines",
              );
            }}
          >
            <fieldset disabled={busy}>
              <legend>Request independent review</legend>
              <label>
                Baseline name
                <input name="name" maxLength={140} required />
              </label>
              <label>
                Submission reason
                <input name="reason" maxLength={600} required />
              </label>
              <button>Submit baseline</button>
            </fieldset>
          </form>
        </details>
      )}
      {!selected ? (
        <p>No baseline available.</p>
      ) : (
        <>
          <label>
            Baseline version
            <select
              aria-label="Baseline version"
              value={selected.version}
              disabled={busy}
              onChange={(e) => setVersion(Number(e.target.value))}
            >
              {data.baselines.map((b) => (
                <option key={b.version} value={b.version}>
                  V{b.version} · {b.name} · {b.status}
                </option>
              ))}
            </select>
          </label>
          <p>
            Submitted by {selected.author} · {selected.reason}
          </p>
          {selected.reviewer && (
            <p>
              Reviewed by {selected.reviewer} · {selected.review_reason}
            </p>
          )}
          {selected.status === "pending" &&
            selected.network_hash !== data.networkHash && (
              <p role="alert">
                The schedule changed after submission. Return this version for
                revision.
              </p>
            )}
          {selected.status === "pending" && !selected.can_review && (
            <p>Awaiting review by another project manager.</p>
          )}
          <h4>
            {selected.status === "approved" ? "Approved" : "Submitted"} finish ·{" "}
            {selected.finish}
          </h4>
          <p>
            Current finish · {data.finish} ·{" "}
            {variance(selected.finish, data.finish!)} (calendar days)
          </p>
          <div className="boq-ledger activity-dates">
            <table aria-label="Baseline comparison">
              <thead>
                <tr>
                  {[
                    "Frozen activity",
                    "Predecessors",
                    "Start",
                    "Finish",
                    "Current start",
                    "Current finish",
                    "Finish variance",
                  ].map((title) => (
                    <th key={title} scope="col">
                      {title}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {selected.activities.map((a) => {
                  const now = current.get(a.code);
                  return (
                    <tr key={a.code}>
                      <th scope="row">
                        {a.code} r{a.revision} · {a.name}
                        <small>
                          {a.calendar_code} r{a.calendar_revision} ·{" "}
                          {a.duration ? a.duration + "d" : "Milestone"}
                        </small>
                      </th>
                      <td>{formatActivityDependencies(a) || "—"}</td>
                      <td>{a.earlyStart}</td>
                      <td>{a.earlyFinish}</td>
                      <td>{now?.earlyStart ?? "—"}</td>
                      <td>{now?.earlyFinish ?? "—"}</td>
                      <td>
                        {now
                          ? variance(a.earlyFinish, now.earlyFinish)
                          : "Removed"}
                      </td>
                    </tr>
                  );
                })}
                {data.activities
                  .filter((a) => !captured.has(a.code))
                  .map((a) => (
                    <tr key={a.code}>
                      <th scope="row">
                        {a.code} · {a.name}
                      </th>
                      <td colSpan={3}>Added after submission</td>
                      <td>{current.get(a.code)?.earlyStart}</td>
                      <td>{current.get(a.code)?.earlyFinish}</td>
                      <td>—</td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
          {selected.can_review && (
            <form
              key={selected.version}
              onSubmit={(event) => {
                event.preventDefault();
                const f = new FormData(event.currentTarget);
                save(
                  {
                    version: selected.version,
                    decision: f.get("decision"),
                    reason: f.get("reason"),
                  },
                  "/baselines/reviews",
                );
              }}
            >
              <fieldset disabled={busy}>
                <legend>Review version {selected.version}</legend>
                <label>
                  Baseline decision
                  <select
                    name="decision"
                    aria-label="Baseline decision"
                    required
                    defaultValue=""
                  >
                    <option value="">Choose a decision</option>
                    <option
                      value="approved"
                      disabled={selected.network_hash !== data.networkHash}
                    >
                      Approve
                    </option>
                    <option value="returned">Return</option>
                  </select>
                </label>
                <label>
                  Review reason
                  <input required name="reason" maxLength={600} />
                </label>
                <button>Record baseline decision</button>
              </fieldset>
            </form>
          )}
        </>
      )}
    </section>
  );
}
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
  const initialLinks = current ? normalizeDependencyLinks(current) : [];
  const [links, setLinks] = useState<Record<string, DependencyLink>>(() =>
    Object.fromEntries(initialLinks.map((l) => [l.code, l])),
  );
  function togglePred(predCode: string, checked: boolean) {
    setLinks((prev) => {
      if (!checked) {
        const next = { ...prev };
        delete next[predCode];
        return next;
      }
      return {
        ...prev,
        [predCode]: prev[predCode] ?? {
          code: predCode,
          type: "FS",
          lag: 0,
        },
      };
    });
  }
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget),
      [calendar, revision] = String(form.get("calendar")).split("/");
    const dependencyLinks = Object.values(links);
    save({
      expectedRevision: current?.revision ?? 0,
      code: form.get("code"),
      name: form.get("name"),
      task: form.get("task") || null,
      calendar,
      calendarRevision: Number(revision),
      earliestStart: form.get("start"),
      duration: Number(form.get("duration")),
      predecessors: dependencyLinks.map((l) => l.code),
      dependencyLinks,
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
          <legend>Predecessors and dependency logic</legend>
          {data.activities
            .filter((a) => a.code !== current?.code)
            .map((a) => {
              const chosen = links[a.code];
              return (
                <div key={a.code}>
                  <label>
                    <input
                      name="predecessor"
                      type="checkbox"
                      value={a.code}
                      checked={Boolean(chosen)}
                      onChange={(e) => togglePred(a.code, e.target.checked)}
                    />
                    {a.code} · {a.name}
                  </label>
                  {chosen && (
                    <div>
                      <label>
                        Relationship for {a.code}
                        <select
                          aria-label={"Relationship for " + a.code}
                          value={chosen.type}
                          onChange={(e) =>
                            setLinks((prev) => ({
                              ...prev,
                              [a.code]: {
                                ...chosen,
                                type: e.target.value as DependencyType,
                              },
                            }))
                          }
                        >
                          <option value="FS">Finish-to-start (FS)</option>
                          <option value="SS">Start-to-start (SS)</option>
                          <option value="FF">Finish-to-finish (FF)</option>
                          <option value="SF">Start-to-finish (SF)</option>
                        </select>
                      </label>
                      <label>
                        Lag days for {a.code}
                        <input
                          type="number"
                          aria-label={"Lag days for " + a.code}
                          min={-365}
                          max={365}
                          step={1}
                          value={chosen.lag}
                          onChange={(e) =>
                            setLinks((prev) => ({
                              ...prev,
                              [a.code]: {
                                ...chosen,
                                lag: Number(e.target.value || 0),
                              },
                            }))
                          }
                        />
                      </label>
                    </div>
                  )}
                </div>
              );
            })}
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
  async function load(body?: Record<string, unknown>, path = "") {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      let notice = "";
      if (body) {
        const key = JSON.stringify([path, body]);
        if (retry.current?.key !== key)
          retry.current = { key, operation: crypto.randomUUID() };
        const saved = await request<{
          code: string;
          reference: string;
          status?: string;
          revision: number;
          version: number;
          decision?: string;
        }>(url + path, {
          ...body,
          operation: retry.current.operation,
        });
        notice = path.startsWith("/recovery-plans")
          ? "Recovery plan " + saved.status + "."
          : path === "/delays"
            ? "Saved " + saved.reference + " revision " + saved.revision + "."
            : path
              ? "Baseline V" +
                saved.version +
                " " +
                (saved.decision ?? "submitted") +
                "."
              : "Saved " + saved.code + " revision " + saved.revision + ".";
      }
      const result = await request<Data>(url);
      if (live.current) {
        setData(result);
        setSequence((s) => s + 1);
        retry.current = null;
        if (notice) {
          setMessage(notice);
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
    <section className="panel boq schedule-panel">
      <h2>Activity schedule</h2>
      <button disabled={busy} onClick={() => void load()}>
        Refresh schedule
      </button>
      {busy && !data && <p>Loading schedule…</p>}
      {error && <p role="alert">{error}</p>}
      {message && <p role="status">{message}</p>}
      {data && (
        <>
          {data.finish && (
            <div className="schedule-lead">
              <ScheduleTimeline data={data} />
              <section className="schedule-summary">
                <h3>Schedule position</h3>
                <dl>
                  <dt>Calculated finish</dt>
                  <dd>{data.finish}</dd>
                  <dt>Activities</dt>
                  <dd>{data.activities.length}</dd>
                  <dt>Driving activities</dt>
                  <dd>{data.dates.filter((day) => day.drivesFinish).length}</dd>
                </dl>
              </section>
            </div>
          )}
          <PlanningResources
            key={project + "-resources"}
            project={project}
            data={data}
            request={request}
            denied={() => {
              setData(null);
              setError(
                "Project resources unavailable. Refresh to check access.",
              );
            }}
          />
          {data.manager && (
            <ScheduleExchange
              key={project}
              project={project}
              data={data}
              request={request}
              refresh={() => load()}
              denied={() => {
                setData(null);
                setError(
                  "Project schedule unavailable. Refresh to check access.",
                );
              }}
            />
          )}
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
              <p>
                Publish a working calendar to schedule the first activity.{" "}
                <NextStep to="Calendars" />
              </p>
            ))}
          {data.finish ? (
            <>
              <h3>Calculated finish · {data.finish}</h3>
              {data.manager && (
                <ScheduleRecovery
                  data={data}
                  project={project}
                  busy={busy}
                  save={load}
                />
              )}
              <ScheduleDelays
                project={project}
                data={data}
                sequence={sequence}
                busy={busy}
                save={(v) => void load(v, "/delays")}
              />
              <ScheduleProgress
                project={project}
                data={data}
                request={request}
                onDenied={() => {
                  setData(null);
                  setError(
                    "Project field progress is unavailable. Refresh to check access.",
                  );
                }}
              />
              {data.manager && (
                <ScheduleScenarios
                  data={data}
                  url={url + "/scenarios"}
                  request={request}
                  refresh={() => load()}
                  onDenied={() => setData(null)}
                />
              )}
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
                    {formatActivityDependencies(a) || "none"}
                    <br />
                    {a.author} · {a.reason}
                  </p>
                ))}
              </details>
              <Baselines
                data={data}
                busy={busy}
                save={(body, path) => void load(body, path)}
              />
            </>
          ) : (
            <p>No activities have been scheduled.</p>
          )}
        </>
      )}
    </section>
  );
}
