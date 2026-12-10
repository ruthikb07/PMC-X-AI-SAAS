"use client";
import { useEffect, useRef, useState, type FormEvent } from "react";
import type { Request } from "./rfqs";
type Exception = { date: string; working: boolean; reason: string };
type Calendar = {
  code: string;
  name: string;
  revision: number;
  working_days: number[];
  time_zone: string;
  exceptions: Exception[];
  reason: string;
  author: string;
  local_today: string;
};
type Register = { manager: boolean; calendars: Calendar[] };
const weekdays = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

function Editor({
  current,
  save,
  busy,
}: {
  current?: Calendar;
  save: (v: Record<string, unknown>) => void;
  busy: boolean;
}) {
  const seq = useRef(current?.exceptions.length ?? 0),
    [exceptions, setExceptions] = useState(
      (current?.exceptions ?? []).map((row, index) => ({ ...row, id: index })),
    );
  function change(id: number, patch: Partial<Exception>) {
    setExceptions((rows) =>
      rows.map((r) => (r.id === id ? { ...r, ...patch } : r)),
    );
  }
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    save({
      code: f.get("code"),
      name: f.get("name"),
      expectedRevision: current?.revision ?? 0,
      timeZone: f.get("zone"),
      workingDays: f.getAll("days").map(Number),
      exceptions: exceptions.map(({ date, working, reason }) => ({
        date,
        working,
        reason,
      })),
      reason: f.get("reason"),
    });
  }
  return (
    <form onSubmit={submit}>
      <fieldset disabled={busy}>
        <legend>
          {current ? "Revise " + current.code : "New working calendar"}
        </legend>
        <label>
          Calendar code
          <input
            name="code"
            readOnly={!!current}
            defaultValue={current?.code}
            required
            maxLength={40}
          />
        </label>
        <label>
          Calendar name
          <input
            name="name"
            defaultValue={current?.name}
            required
            maxLength={140}
          />
        </label>
        <label>
          Project time zone
          <input
            name="zone"
            placeholder="Asia/Kolkata"
            defaultValue={
              current?.time_zone ??
              Intl.DateTimeFormat().resolvedOptions().timeZone
            }
            required
          />
        </label>
        <fieldset>
          <legend>Working weekdays</legend>
          {weekdays.map((day, i) => (
            <label key={day}>
              <input
                type="checkbox"
                name="days"
                value={i + 1}
                defaultChecked={(
                  current?.working_days ?? [1, 2, 3, 4, 5]
                ).includes(i + 1)}
              />
              {day}
            </label>
          ))}
        </fieldset>
        {exceptions.map((r, i) => (
          <fieldset key={r.id}>
            <legend>Exception {i + 1}</legend>
            <label>
              Exception date {i + 1}
              <input
                type="date"
                value={r.date}
                required
                onChange={(e) => change(r.id, { date: e.target.value })}
              />
            </label>
            <label>
              Day type
              <select
                aria-label={"Day type " + (i + 1)}
                value={r.working ? "work" : "off"}
                onChange={(e) =>
                  change(r.id, { working: e.target.value === "work" })
                }
              >
                <option value="off">Nonworking day</option>
                <option value="work">Working day</option>
              </select>
            </label>
            <label>
              Exception reason {i + 1}
              <input
                value={r.reason}
                required
                maxLength={300}
                onChange={(e) => change(r.id, { reason: e.target.value })}
              />
            </label>
            <button
              type="button"
              onClick={() =>
                setExceptions((rows) => rows.filter((x) => x.id !== r.id))
              }
            >
              Remove exception {i + 1}
            </button>
          </fieldset>
        ))}
        <button
          type="button"
          disabled={exceptions.length >= 730}
          onClick={() =>
            setExceptions((rows) => [
              ...rows,
              { id: ++seq.current, date: "", working: false, reason: "" },
            ])
          }
        >
          Add calendar exception
        </button>
        <label>
          Calendar change reason
          <input required maxLength={600} name="reason" />
        </label>
        <button>Publish calendar revision</button>
      </fieldset>
    </form>
  );
}
type Preview = {
  workingDays: number;
  days: { day: string; working: boolean; exception_reason: string | null }[];
};
function CalendarPreview({
  calendar,
  url,
  request,
  onDenied,
}: {
  calendar: Calendar;
  url: string;
  request: Request;
  onDenied: () => void;
}) {
  const [result, setResult] = useState<Preview | null>(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  async function preview(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget),
      params = new URLSearchParams({
        revision: String(calendar.revision),
        from: String(f.get("from")),
        to: String(f.get("to")),
      });
    setError("");
    setResult(null);
    setBusy(true);
    try {
      setResult(
        await request<Preview>(
          url + "/" + encodeURIComponent(calendar.code) + "/days?" + params,
        ),
      );
    } catch (e) {
      if ([401, 403, 404].includes((e as { status: number }).status))
        onDenied();
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <p>
        {calendar.name} · {calendar.time_zone} ·{" "}
        {calendar.working_days.map((d) => weekdays[d - 1]).join(", ")}
      </p>
      <p>
        {calendar.author} · {calendar.reason}
      </p>
      <form onSubmit={preview}>
        <label>
          From date
          <input
            type="date"
            name="from"
            defaultValue={calendar.local_today}
            required
          />
        </label>
        <label>
          Through date
          <input
            type="date"
            name="to"
            defaultValue={calendar.local_today}
            required
          />
        </label>
        <button disabled={busy}>Count working days</button>
      </form>
      {error && <p role="alert">{error}</p>}
      {result && (
        <>
          <p role="status">
            {result.workingDays} working days in {result.days.length} calendar
            days
          </p>
          <div className="boq-ledger">
            <table aria-label="Calendar day preview">
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Day type</th>
                  <th>Exception</th>
                </tr>
              </thead>
              <tbody>
                {result.days.map((d) => (
                  <tr key={d.day}>
                    <th scope="row">{d.day}</th>
                    <td>{d.working ? "Working" : "Nonworking"}</td>
                    <td>{d.exception_reason ?? "Regular week"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </>
  );
}
export default function ProjectCalendars({
  project,
  request,
}: {
  project: string;
  request: Request;
}) {
  const url = "/v1/projects/" + project + "/calendars";
  const [data, setData] = useState<Register | null>(null),
    [edit, setEdit] = useState<Calendar>(),
    [selected, setSelected] = useState(""),
    [busy, setBusy] = useState(true),
    [error, setError] = useState(""),
    [notice, setNotice] = useState(""),
    [formSeq, setFormSeq] = useState(0);
  const generation = useRef(0),
    retry = useRef<{ key: string; operation: string } | null>(null);
  async function load(body?: Record<string, unknown>) {
    const attempt = ++generation.current;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      let match = "";
      if (body) {
        const key = JSON.stringify(body);
        if (retry.current?.key !== key)
          retry.current = { key, operation: crypto.randomUUID() };
        const saved = await request<{ code: string; revision: number }>(url, {
          ...body,
          operation: retry.current.operation,
        });
        match = saved.code + "/" + saved.revision;
      }
      const r = await request<Register>(url);
      if (attempt === generation.current) {
        setData(r);
        setSelected(
          (old) =>
            match ||
            old ||
            (r.calendars.length
              ? r.calendars[0].code + "/" + r.calendars[0].revision
              : ""),
        );
        if (match) {
          setEdit(undefined);
          setFormSeq((n) => n + 1);
          setNotice("Calendar revision " + match + " published.");
          retry.current = null;
        }
      }
    } catch (e) {
      if (attempt === generation.current) {
        if ([401, 403, 404].includes((e as { status: number }).status))
          setData(null);
        setError((e as Error).message);
      }
    } finally {
      if (attempt === generation.current) setBusy(false);
    }
  }
  useEffect(() => {
    void load();
    return () => {
      ++generation.current;
    };
  }, [url, request]);
  const keys = [...new Set(data?.calendars.map((c) => c.code))],
    latestEdit = data?.calendars.find((c) => c.code === edit?.code),
    active = data?.calendars.find(
      (c) => c.code + "/" + c.revision === selected,
    );
  return (
    <section className="panel boq">
      <h2>Project working calendars</h2>
      <button disabled={busy} onClick={() => void load()}>
        Refresh calendars
      </button>
      {busy && !data && <p>Loading calendars…</p>}
      {error && <p role="alert">{error}</p>}
      {notice && <p role="status">{notice}</p>}
      {data && (
        <>
          {data.manager && (
            <details>
              <summary>Manage calendars</summary>
              <label>
                Calendar to edit
                <select
                  aria-label="Calendar to edit"
                  value={edit?.code ?? ""}
                  disabled={busy}
                  onChange={(e) =>
                    setEdit(
                      data.calendars.find((c) => c.code === e.target.value),
                    )
                  }
                >
                  <option value="">New calendar</option>
                  {keys.map((k) => (
                    <option key={k}>{k}</option>
                  ))}
                </select>
              </label>
              {edit && latestEdit && latestEdit.revision !== edit.revision && (
                <p role="status">
                  This draft uses revision {edit.revision}. Loading the latest
                  revision replaces your draft.{" "}
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => setEdit(latestEdit)}
                  >
                    Load revision {latestEdit.revision} into editor
                  </button>
                </p>
              )}
              <Editor
                key={JSON.stringify([edit?.code, edit?.revision, formSeq])}
                current={edit}
                busy={busy}
                save={(v) => void load(v)}
              />
            </details>
          )}
          {!keys.length ? (
            <p>No working calendars published for this project.</p>
          ) : (
            <>
              <label>
                Calendar revision
                <select
                  aria-label="Calendar revision"
                  value={selected}
                  onChange={(e) => setSelected(e.target.value)}
                >
                  {data.calendars.map((c) => (
                    <option
                      key={c.code + "/" + c.revision}
                      value={c.code + "/" + c.revision}
                    >
                      {c.code} · Revision {c.revision}
                    </option>
                  ))}
                </select>
              </label>
              {active && (
                <CalendarPreview
                  key={selected}
                  calendar={active}
                  url={url}
                  request={request}
                  onDenied={() => {
                    setData(null);
                    setError("Project calendar access changed.");
                  }}
                />
              )}
            </>
          )}
        </>
      )}
    </section>
  );
}
