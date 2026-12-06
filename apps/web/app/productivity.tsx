"use client";
import { useEffect, useState } from "react";
import type { Request } from "./rfqs";

type Labor = {
  task_id: string | null;
  worker: string;
  name: string;
  worker_revision: number;
  crew: string;
  minutes: number;
  revision: number;
  allocation: string | null;
  allocation_revision: number | null;
  activity: string | null;
  activity_revision: number | null;
  reason: string;
};
type Day = {
  day: string;
  tasks: {
    task_id: string;
    name: string;
    unit: string;
    quantity: string | null;
    minutes: string | null;
    rate: string | null;
    unattributed_minutes: string;
  }[];
  labor: Labor[];
  reports: {
    task_id: string;
    id: string;
    quantity: string;
    notes: string;
    author: string;
    reviewer: string;
    corrects: string | null;
  }[];
};

function TimeEntries({ entries }: { entries: Labor[] }) {
  return (
    <ul>
      {entries.map((e) => (
        <li key={e.worker}>
          <strong>
            {e.name} · {e.minutes} min
          </strong>
          <br />
          {e.worker} (roster R{e.worker_revision}) · {e.crew} · attendance R
          {e.revision} · {e.reason}
          <br />
          {e.allocation
            ? `${e.allocation} R${e.allocation_revision} → ${e.activity} R${e.activity_revision}`
            : "No reservation"}
        </li>
      ))}
    </ul>
  );
}

export default function Productivity({
  project,
  request,
}: {
  project: string;
  request: Request;
}) {
  const [day, setDay] = useState(() => {
    const now = new Date();
    return [
      now.getFullYear(),
      String(now.getMonth() + 1).padStart(2, "0"),
      String(now.getDate()).padStart(2, "0"),
    ].join("-");
  });
  const [refresh, setRefresh] = useState(0),
    [data, setData] = useState<Day | null>(null),
    [error, setError] = useState("");
  useEffect(() => {
    let current = true;
    setError("");
    setData(null);
    if (day)
      request<Day>(
        "/v1/projects/" +
          project +
          "/productivity?day=" +
          encodeURIComponent(day),
      )
        .then((result) => {
          if (current) setData(result);
        })
        .catch((e) => {
          if (current)
            setError(
              e instanceof Error ? e.message : "Could not load productivity.",
            );
        });
    return () => {
      current = false;
    };
  }, [day, project, request, refresh]);
  const visible = data?.day === day ? data : null;
  const unassigned = visible?.labor.filter((e) => !e.task_id) ?? [];
  return (
    <section className="panel boq" aria-label="Workforce productivity">
      <h2>Workforce productivity</h2>
      <p>
        Approved field quantities per recorded worker-hour, grouped by task and
        work date.
      </p>
      <label>
        Productivity work date
        <input
          type="date"
          value={day}
          onChange={(e) => setDay(e.target.value)}
        />
      </label>
      <button disabled={!day} onClick={() => setRefresh((n) => n + 1)}>
        Refresh productivity
      </button>
      {error && <p role="alert">{error}</p>}
      {day && !visible && !error && <p role="status">Loading daily records…</p>}
      {!!unassigned.length && (
        <article>
          <h3>Worker time without a linked task</h3>
          <p>
            {unassigned.reduce((sum, e) => sum + e.minutes, 0)} minutes have no
            assigned task. Daily rates are withheld until the time can be
            attributed.
          </p>
          <TimeEntries entries={unassigned} />
        </article>
      )}
      {visible && !visible.tasks.length && !unassigned.length && (
        <p>No approved output or recorded worker time for this date.</p>
      )}
      {visible?.tasks.map((t) => (
        <article key={t.task_id} aria-label={t.name + " productivity"}>
          <h3>{t.name}</h3>
          {t.rate !== null ? (
            <strong>
              {t.rate} {t.unit} per worker-hour
            </strong>
          ) : (
            <strong>Rate unavailable</strong>
          )}
          <p>
            {t.quantity === null
              ? "No approved output"
              : t.quantity + " " + t.unit + " approved"}{" "}
            ·{" "}
            {t.minutes === null
              ? "No linked worker time"
              : t.minutes + " linked worker minutes"}
          </p>
          <details>
            <summary>Calculation evidence</summary>
            <h4>Approved reports</h4>
            {t.quantity === null ? (
              <p>No approved report for this task and date.</p>
            ) : (
              <ul>
                {visible.reports
                  .filter((r) => r.task_id === t.task_id)
                  .map((r) => (
                    <li key={r.id}>
                      <strong>
                        {r.quantity} {t.unit} · {r.notes}
                      </strong>
                      <br />
                      {r.author} · reviewed by {r.reviewer}
                      <br />
                      <a
                        href={
                          "/v1/projects/" +
                          project +
                          "/reports/" +
                          r.id +
                          "/photo"
                        }
                        target="_blank"
                        rel="noreferrer"
                      >
                        Report photograph · {r.id}
                      </a>
                      {r.corrects && <p>Corrects report {r.corrects}</p>}
                    </li>
                  ))}
              </ul>
            )}
            <h4>Recorded worker time</h4>
            {t.minutes === null ? (
              <p>No attendance linked to this task.</p>
            ) : (
              <TimeEntries
                entries={visible.labor.filter((e) => e.task_id === t.task_id)}
              />
            )}
          </details>
        </article>
      ))}
    </section>
  );
}
