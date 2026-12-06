"use client";
import { useState, useEffect, useRef, type FormEvent } from "react";
import type { ActivityNetworkData } from "./activity-network";
import type { ActivityDates } from "../../../packages/contracts/critical-path";
import type { Request } from "./rfqs";
type Change = { code: string; earliestStart: string; duration: number };
type Saved = {
  name: string;
  author: string;
  reason: string;
  original_finish: string;
  simulated_finish: string;
  network_hash: string;
  changes: Change[];
  results: {
    code: string;
    name: string;
    duration: number;
    earliestStart: string;
    before: ActivityDates;
    after: ActivityDates;
    revision: number;
    calendar: string;
    calendarRevision: number;
  }[];
};

export default function ScheduleScenarios({
  data,
  url,
  request,
  refresh,
  onDenied,
}: {
  data: ActivityNetworkData;
  url: string;
  request: Request;
  refresh: () => Promise<void>;
  onDenied: () => void;
}) {
  const [changes, setChanges] = useState<Change[]>([]),
    [selection, setSelection] = useState(""),
    [saved, setSaved] = useState<Saved | null>(null);
  const [sourceHash, setSourceHash] = useState(data.networkHash);
  const [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [formSeq, setFormSeq] = useState(0);
  const active = useRef(true),
    retry = useRef<{ key: string; operation: string } | null>(null);
  const denied = useRef(onDenied);
  useEffect(() => {
    denied.current = onDenied;
  }, [onDenied]);
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
    };
  }, []);
  useEffect(() => {
    let current = true;
    setSaved(null);
    setError("");
    if (selection)
      request<Saved>(url + "/" + selection)
        .then((result) => {
          if (current) setSaved(result);
        })
        .catch((e) => {
          if (!current) return;
          if ([401, 403].includes(e.status)) denied.current();
          else setError(e.message);
        });
    return () => {
      current = false;
    };
  }, [selection, url, request]);
  const candidates = data.activities.filter(
    (a) => !changes.some((c) => c.code === a.code),
  );
  function add(code: string) {
    if (!changes.length) setSourceHash(data.networkHash);
    const a = data.activities.find((row) => row.code === code);
    if (a)
      setChanges([
        ...changes,
        { code: a.code, earliestStart: a.earliest_start, duration: a.duration },
      ]);
  }
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const f = new FormData(event.currentTarget);
    const body = {
      networkHash: sourceHash,
      name: f.get("name"),
      reason: f.get("reason"),
      changes,
    };
    const key = JSON.stringify(body);
    if (retry.current?.key !== key)
      retry.current = { key, operation: crypto.randomUUID() };
    setError("");
    setBusy(true);
    try {
      const row = await request<{ id: string }>(url, {
        ...body,
        operation: retry.current.operation,
      });
      await refresh();
      if (!active.current) return;
      retry.current = null;
      setChanges([]);
      setFormSeq((n) => n + 1);
      setSelection(row.id);
    } catch (e) {
      if (active.current) {
        if ([401, 403, 404].includes((e as { status: number }).status))
          denied.current();
        else setError((e as Error).message);
      }
    } finally {
      if (active.current) setBusy(false);
    }
  }
  return (
    <section aria-label="What-if schedules">
      <h3>What-if schedules</h3>
      <details>
        <summary>Model a schedule change</summary>
        <form key={formSeq} onSubmit={submit}>
          <fieldset disabled={busy}>
            <legend>Scenario assumptions</legend>
            <label>
              Scenario name
              <input required maxLength={140} name="name" />
            </label>
            <label>
              Reason for scenario
              <input required maxLength={600} name="reason" />
            </label>
            <label>
              Add scenario activity
              <select
                aria-label="Add scenario activity"
                value=""
                onChange={(e) => add(e.target.value)}
                disabled={!candidates.length || changes.length >= 200}
              >
                <option value="">Choose activity</option>
                {candidates.map((a) => (
                  <option key={a.code} value={a.code}>
                    {a.code} · {a.name}
                  </option>
                ))}
              </select>
            </label>
            {changes.map((c, i) => (
              <fieldset key={c.code}>
                <legend>{c.code}</legend>
                <label>
                  Scenario start for {c.code}
                  <input
                    type="date"
                    required
                    value={c.earliestStart}
                    onChange={(e) =>
                      setChanges(
                        changes.map((item, j) =>
                          j === i
                            ? { ...item, earliestStart: e.target.value }
                            : item,
                        ),
                      )
                    }
                  />
                </label>
                <label>
                  Scenario duration for {c.code}
                  <input
                    type="number"
                    min={0}
                    max={36500}
                    step={1}
                    required
                    value={Number.isNaN(c.duration) ? "" : c.duration}
                    onChange={(e) =>
                      setChanges(
                        changes.map((item, j) =>
                          j === i
                            ? { ...item, duration: e.target.valueAsNumber }
                            : item,
                        ),
                      )
                    }
                  />
                </label>
                <button
                  type="button"
                  onClick={() =>
                    setChanges(changes.filter((item) => item.code !== c.code))
                  }
                >
                  Remove {c.code}
                </button>
              </fieldset>
            ))}
            {changes.length > 0 && sourceHash !== data.networkHash && (
              <>
                <p>
                  The schedule changed. Select activities again to use the
                  current dates.
                </p>
                <button type="button" onClick={() => setChanges([])}>
                  Discard scenario inputs
                </button>
              </>
            )}
            <button
              disabled={!changes.length || sourceHash !== data.networkHash}
            >
              Run and save scenario
            </button>
          </fieldset>
        </form>
      </details>
      {error && <p role="alert">{error}</p>}
      {data.scenarios.length > 0 ? (
        <label>
          Saved scenario
          <select
            aria-label="Saved scenario"
            value={selection}
            onChange={(e) => setSelection(e.target.value)}
          >
            <option value="">Choose a scenario</option>
            {data.scenarios.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name} · {s.simulated_finish}
              </option>
            ))}
          </select>
        </label>
      ) : (
        <p>No saved scenarios.</p>
      )}
      {selection && !saved && !error && <p>Loading scenario…</p>}
      {saved && (
        <>
          <h4>{saved.name}</h4>
          <p>
            {saved.author} · {saved.reason}
          </p>
          <p>Original finish · {saved.original_finish}</p>
          <p>Simulated finish · {saved.simulated_finish}</p>
          {saved.network_hash !== data.networkHash && (
            <p>The live schedule has changed since this scenario was saved.</p>
          )}
          <ul>
            {saved.changes.map((c) => {
              const old = saved.results.find((r) => r.code === c.code)!;
              return (
                <li key={c.code}>
                  {c.code} r{old.revision} · Earliest start {old.earliestStart}{" "}
                  → {c.earliestStart} · Working days {old.duration} →{" "}
                  {c.duration}
                </li>
              );
            })}
          </ul>
          <div className="boq-ledger">
            <table aria-label="Scenario impact">
              <thead>
                <tr>
                  {[
                    "Activity",
                    "Original finish",
                    "Scenario finish",
                    "Float in working days",
                    "Drives project finish",
                    "Driving predecessors",
                  ].map((h) => (
                    <th key={h} scope="col">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {saved.results.map((r) => (
                  <tr key={r.code}>
                    <th scope="row">
                      {r.code} · {r.name}
                    </th>
                    <td>{r.before.earlyFinish}</td>
                    <td>{r.after.earlyFinish}</td>
                    <td>
                      {r.before.float} → {r.after.float}
                    </td>
                    <td>
                      {r.before.drivesFinish ? "Yes" : "No"} →{" "}
                      {r.after.drivesFinish ? "Yes" : "No"}
                    </td>
                    <td>
                      {r.before.drivers.join(", ") || "—"} →{" "}
                      {r.after.drivers.join(", ") || "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
}
