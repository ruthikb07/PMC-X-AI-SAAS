"use client";
import { useEffect, useRef, useState } from "react";
import type { Request } from "./rfqs";
type Worker = {
  code: string;
  name: string;
  crew: string;
  revision: number;
  active: boolean;
  effective_from: string;
  reason?: string;
  author?: string;
};
type Entry = {
  worker: string;
  name: string;
  crew: string;
  revision: number;
  worker_revision: number;
  status: "present" | "absent" | "void";
  minutes: number;
  allocation: string | null;
  allocation_revision: number | null;
  planned_workers: number;
  reason: string;
  author: string;
  can_edit: boolean;
};
type Data = {
  day: string;
  manager: boolean;
  crews: { code: string; name: string }[];
  workers: Worker[];
  roster: Worker[];
  entries: Entry[];
  bookings: {
    reference: string;
    revision: number;
    crew: string;
    quantity: number;
    activity: string;
  }[];
  summary: {
    crew: string;
    planned: number;
    present: number;
    absent: number;
    minutes: number;
    variance: number;
  }[];
};
const worked = (m: number) =>
  Math.floor(m / 60) + "h " + String(m % 60).padStart(2, "0") + "m";
function localDay() {
  const now = new Date();
  return [
    now.getFullYear(),
    String(now.getMonth() + 1).padStart(2, "0"),
    String(now.getDate()).padStart(2, "0"),
  ].join("-");
}
function DayEntry({
  data,
  worker,
  previous,
  busy,
  save,
}: {
  data: Data;
  worker: Worker;
  previous?: Entry;
  busy: boolean;
  save: (body: Record<string, unknown>) => void;
}) {
  const [status, setStatus] = useState<Entry["status"]>(
    previous?.status === "absent" ? "absent" : "present",
  );
  const bookings = data.bookings
    .filter((b) => b.crew === worker.crew)
    .map((b) => ({
      value: b.reference + "/" + b.revision,
      label: b.reference + " R" + b.revision + " · " + b.activity,
    }));
  const original =
    previous?.allocation && previous.status !== "void"
      ? previous.allocation + "/" + previous.allocation_revision
      : "";
  if (original && !bookings.some((b) => b.value === original))
    bookings.push({
      value: original,
      label: original + " · Original reservation",
    });
  if (previous && !previous.can_edit)
    return <p>A manager or the last recorder can correct this entry.</p>;
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        const f = new FormData(e.currentTarget),
          key = String(f.get("allocation") ?? ""),
          [ref, rev] = key.split("/");
        save({
          day: data.day,
          worker: worker.code,
          expectedRevision: previous?.revision ?? 0,
          status,
          minutes:
            status === "present"
              ? Number(f.get("hours")) * 60 + Number(f.get("minutes"))
              : 0,
          allocation:
            status !== "void" && ref
              ? { reference: ref, revision: Number(rev) }
              : null,
          reason: f.get("reason"),
        });
      }}
    >
      <fieldset disabled={busy}>
        <legend>
          {previous ? "Correct daily entry" : "Record daily entry"}
        </legend>
        <p>
          {worker.name} · {worker.crew} · {data.day}
        </p>
        <label>
          Attendance status
          <select
            aria-label="Attendance status"
            value={status}
            onChange={(e) => setStatus(e.target.value as Entry["status"])}
          >
            <option value="present">Present</option>
            <option value="absent">Absent</option>
            {previous && previous.status !== "void" && (
              <option value="void">Void entry</option>
            )}
          </select>
        </label>
        {status === "present" && (
          <>
            <label>
              Worked hours
              <input
                name="hours"
                type="number"
                min={0}
                max={24}
                required
                defaultValue={Math.floor((previous?.minutes ?? 0) / 60)}
              />
            </label>
            <label>
              Additional minutes
              <input
                name="minutes"
                type="number"
                min={0}
                max={59}
                required
                defaultValue={(previous?.minutes ?? 0) % 60}
              />
            </label>
          </>
        )}
        {status !== "void" && (
          <label>
            Attendance reservation
            <select
              aria-label="Attendance reservation"
              name="allocation"
              defaultValue={original}
            >
              <option value="">No linked reservation</option>
              {bookings.map((b) => (
                <option key={b.value} value={b.value}>
                  {b.label}
                </option>
              ))}
            </select>
          </label>
        )}
        <label>
          Attendance note
          <input name="reason" required maxLength={600} />
        </label>
        <button>Save attendance</button>
      </fieldset>
    </form>
  );
}
export default function Attendance({
  project,
  request,
}: {
  project: string;
  request: Request;
}) {
  const url = "/v1/projects/" + project + "/attendance";
  const [day, setDay] = useState(localDay),
    [data, setData] = useState<Data | null>(null),
    [worker, setWorker] = useState(""),
    [edit, setEdit] = useState(""),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [message, setMessage] = useState(""),
    [seq, refresh] = useState(0);
  const retry = useRef<{ key: string; operation: string } | null>(null),
    live = useRef(true);
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);
  useEffect(() => {
    let current = true;
    setData(null);
    setError("");
    if (!day) return;
    setBusy(true);
    request<Data>(url + "?day=" + day)
      .then((v) => {
        if (current) setData(v);
      })
      .catch((e) => {
        if (current) setError(e.message);
      })
      .finally(() => {
        if (current) setBusy(false);
      });
    return () => {
      current = false;
    };
  }, [url, request, day, seq]);
  async function save(path: string, body: Record<string, unknown>) {
    const key = JSON.stringify([path, body]);
    if (retry.current?.key !== key)
      retry.current = { key, operation: crypto.randomUUID() };
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const saved = await request<{ worker: string; revision: number }>(
        url + path,
        { ...body, operation: retry.current.operation },
      );
      if (!live.current) return;
      retry.current = null;
      setMessage("Saved " + saved.worker + " revision " + saved.revision + ".");
      setEdit("");
      setWorker(saved.worker);
      refresh((n) => n + 1);
    } catch (e) {
      if (!live.current) return;
      const x = e as Error & { status?: number };
      if ([401, 403, 404].includes(x.status ?? 0)) setData(null);
      setError(x.message);
    } finally {
      if (live.current) setBusy(false);
    }
  }
  const workers = data?.workers.filter((w) => w.active) ?? [],
    selected = workers.find((w) => w.code === worker) ?? workers[0];
  const roster =
      data?.roster.filter((w, i, a) => i === 0 || w.code !== a[i - 1].code) ??
      [],
    editing = roster.find((w) => w.code === edit);
  const previous = data?.entries.find((e) => e.worker === selected?.code);
  const latest =
    data?.entries.filter(
      (e, i, a) => i === 0 || e.worker !== a[i - 1].worker,
    ) ?? [];
  return (
    <section className="panel boq" aria-label="Workforce attendance">
      <h2>Workforce attendance</h2>
      <label>
        Attendance date
        <input
          type="date"
          value={day}
          disabled={busy}
          onChange={(e) => {
            setDay(e.target.value);
            setMessage("");
            setWorker("");
          }}
        />
      </label>
      <button disabled={busy || !day} onClick={() => refresh((s) => s + 1)}>
        Refresh attendance
      </button>
      {busy && <p role="status">Loading attendance…</p>}
      {message && <p role="status">{message}</p>}
      {error && <p role="alert">{error}</p>}
      {data && (
        <>
          <h3>Planned and actual crew</h3>
          {!data.summary.length ? (
            <p>No reservations or attendance for this day.</p>
          ) : (
            <div className="boq-ledger">
              <table aria-label="Crew attendance comparison">
                <thead>
                  <tr>
                    {[
                      "Crew",
                      "Reserved workers",
                      "Present",
                      "Absent",
                      "Present minus reserved",
                      "Actual hours",
                    ].map((h) => (
                      <th key={h}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {data.summary.map((s) => (
                    <tr key={s.crew}>
                      <th scope="row">{s.crew}</th>
                      {[
                        s.planned,
                        s.present,
                        s.absent,
                        s.variance,
                        worked(s.minutes),
                      ].map((v, i) => (
                        <td key={i}>{v}</td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {data.manager && (
            <details>
              <summary>Manage worker roster</summary>
              {data.crews.length ? (
                <>
                  <label>
                    Roster record
                    <select
                      aria-label="Roster record"
                      value={edit}
                      onChange={(e) => setEdit(e.target.value)}
                    >
                      <option value="">New worker</option>
                      {roster.map((w) => (
                        <option key={w.code} value={w.code}>
                          {w.code} · {w.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <form
                    key={edit + seq}
                    onSubmit={(e) => {
                      e.preventDefault();
                      const f = new FormData(e.currentTarget);
                      void save("/roster", {
                        worker: editing?.code ?? f.get("worker"),
                        name: f.get("name"),
                        crew: f.get("crew"),
                        active: f.get("status") === "active",
                        effectiveFrom: f.get("effective"),
                        expectedRevision: editing?.revision ?? 0,
                        reason: f.get("reason"),
                      });
                    }}
                  >
                    <fieldset disabled={busy}>
                      <legend>
                        {editing ? "Revise " + editing.code : "Register worker"}
                      </legend>
                      {!editing && (
                        <label>
                          Worker code
                          <input name="worker" required maxLength={40} />
                        </label>
                      )}
                      <label>
                        Worker name
                        <input
                          name="name"
                          required
                          maxLength={140}
                          defaultValue={editing?.name}
                        />
                      </label>
                      <label>
                        Roster crew
                        <select
                          name="crew"
                          aria-label="Roster crew"
                          defaultValue={editing?.crew}
                        >
                          {data.crews.map((c) => (
                            <option key={c.code} value={c.code}>
                              {c.code} · {c.name}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label>
                        Roster status
                        <select
                          aria-label="Roster status"
                          name="status"
                          defaultValue={
                            editing && !editing.active ? "inactive" : "active"
                          }
                        >
                          <option value="active">Active</option>
                          <option value="inactive">Inactive</option>
                        </select>
                      </label>
                      <label>
                        Roster effective from
                        <input
                          required
                          name="effective"
                          type="date"
                          min={editing?.effective_from}
                          defaultValue={editing?.effective_from ?? day}
                        />
                      </label>
                      <label>
                        Roster change reason
                        <input required name="reason" maxLength={600} />
                      </label>
                      <button>Save worker roster</button>
                    </fieldset>
                  </form>
                </>
              ) : (
                <p>Register a crew in Schedule to add workers.</p>
              )}
              {roster.length > 0 && (
                <details>
                  <summary>Roster revisions</summary>
                  {data.roster.map((w) => (
                    <p key={w.code + w.revision}>
                      {w.code} R{w.revision} · {w.name} · {w.crew} ·{" "}
                      {w.active ? "Active" : "Inactive"} from {w.effective_from}{" "}
                      · {w.reason} · {w.author}
                    </p>
                  ))}
                </details>
              )}
            </details>
          )}
          {selected ? (
            <>
              <label>
                Attendance worker
                <select
                  aria-label="Attendance worker"
                  value={selected.code}
                  onChange={(e) => setWorker(e.target.value)}
                >
                  {workers.map((w) => (
                    <option key={w.code} value={w.code}>
                      {w.code} · {w.name}
                    </option>
                  ))}
                </select>
              </label>
              <DayEntry
                key={JSON.stringify([selected.code, day, previous?.revision])}
                data={data}
                worker={selected}
                previous={previous}
                busy={busy}
                save={(body) => void save("", body)}
              />
            </>
          ) : (
            <p>No active workers on this date.</p>
          )}
          <h3>Daily register</h3>
          {!latest.length && <p>No attendance recorded.</p>}
          {latest.map((e) => (
            <article
              className="field-quantity"
              key={e.worker}
              aria-label={e.worker + " attendance"}
            >
              <h4>
                {e.worker} · {e.name}
              </h4>
              <p>
                {e.status} · {worked(e.minutes)} · {e.crew}
              </p>
              <details>
                <summary>Attendance revisions</summary>
                {data.entries
                  .filter((r) => r.worker === e.worker)
                  .map((r) => (
                    <p key={r.revision}>
                      R{r.revision} · {r.status} · {worked(r.minutes)} ·{" "}
                      {r.crew} · Roster R{r.worker_revision} ·{" "}
                      {r.allocation
                        ? r.allocation + " R" + r.allocation_revision
                        : "No linked reservation"}{" "}
                      · {r.planned_workers} reserved at entry · {r.reason} ·{" "}
                      {r.author}
                    </p>
                  ))}
              </details>
            </article>
          ))}
        </>
      )}
    </section>
  );
}
