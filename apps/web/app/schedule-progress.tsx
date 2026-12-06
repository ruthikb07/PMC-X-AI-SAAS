"use client";
import { useEffect, useRef, useState, type FormEvent } from "react";
import type { Request } from "./rfqs";
import type { ActivityNetworkData } from "./activity-network";
type Report = {
  id: string;
  work_date: string;
  quantity: string;
  author: string;
  reviewer: string;
  notes: string;
  corrects: string | null;
};
type Link = {
  code: string;
  name: string;
  milestone: boolean;
  start: string;
  finish: string;
  baselineStart: string | null;
  baselineFinish: string | null;
};
type Progress = {
  through: string | null;
  baseline: { version: number; name: string } | null;
  tasks: {
    id: string;
    name: string;
    unit: string;
    planned: string;
    approved: string;
    percent: string;
    latest_work_date: string | null;
    reports: Report[];
    activities: Link[];
  }[];
};
export default function ScheduleProgress({
  project,
  data,
  request,
  onDenied,
}: {
  project: string;
  data: ActivityNetworkData;
  request: Request;
  onDenied: () => void;
}) {
  const [open, setOpen] = useState(false),
    [query, setQuery] = useState(""),
    [revision, setRevision] = useState(0);
  const [result, setResult] = useState<Progress | null>(null),
    [error, setError] = useState(""),
    [loading, setLoading] = useState(false);
  const deny = useRef(onDenied);
  useEffect(() => {
    deny.current = onDenied;
  }, [onDenied]);
  useEffect(() => {
    if (!open) return;
    let current = true;
    setLoading(true);
    setResult(null);
    setError("");
    request<Progress>(
      "/v1/projects/" + project + "/activity-network/field-progress" + query,
    )
      .then((r) => {
        if (current) setResult(r);
      })
      .catch((e) => {
        if (!current) return;
        if ([401, 403, 404].includes(e.status)) deny.current();
        else setError(e.message);
      })
      .finally(() => {
        if (current) setLoading(false);
      });
    return () => {
      current = false;
    };
  }, [project, query, revision, data, open, request]);
  function apply(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget),
      params = new URLSearchParams();
    for (const key of ["through", "baseline"])
      if (f.get(key)) params.set(key, String(f.get(key)));
    setQuery(params.size ? "?" + params.toString() : "");
    setRevision((r) => r + 1);
  }
  return (
    <details onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>Field progress by task</summary>
      <section aria-label="Scheduled field progress">
        <h3>Scheduled field progress</h3>
        <p>
          Quantities are totals for each task. Linked activities share the same
          reports. The date filter uses work dates on currently approved
          records.
        </p>
        <form onSubmit={apply}>
          <label>
            Work through
            <input type="date" name="through" />
          </label>
          <label>
            Comparison baseline
            <select name="baseline" aria-label="Comparison baseline">
              <option value="">Latest approved</option>
              {data.baselines
                .filter((b) => b.status === "approved")
                .map((b) => (
                  <option value={b.version} key={b.version}>
                    V{b.version} · {b.name}
                  </option>
                ))}
            </select>
          </label>
          <button>Apply progress filters</button>
        </form>
        {loading && <p role="status">Loading field progress…</p>}
        {error && <p role="alert">{error}</p>}
        {result && (
          <>
            <p>
              {result.through
                ? "Work through " + result.through
                : "All work dates"}{" "}
              ·{" "}
              {result.baseline
                ? "Approved V" +
                  result.baseline.version +
                  " · " +
                  result.baseline.name
                : "No approved baseline"}
            </p>
            {!result.tasks.length && (
              <p>No linked tasks available for this account.</p>
            )}
            {result.tasks.map((t) => (
              <article
                key={t.id}
                aria-label={t.name}
                className="field-quantity"
              >
                <h4>{t.name}</h4>
                <p>
                  <strong>
                    {t.approved} / {t.planned} {t.unit}
                  </strong>{" "}
                  · {t.percent}% of planned quantity
                </p>
                <p>
                  {t.latest_work_date
                    ? "Latest approved work date · " + t.latest_work_date
                    : "No approved work in this period."}
                </p>
                <div className="boq-ledger">
                  <table aria-label={"Activity dates for " + t.name}>
                    <thead>
                      <tr>
                        {[
                          "Activity",
                          "Scheduled start",
                          "Scheduled finish",
                          "Baseline start",
                          "Baseline finish",
                        ].map((v) => (
                          <th scope="col" key={v}>
                            {v}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {t.activities.map((a) => (
                        <tr key={a.code}>
                          <th scope="row">
                            {a.code} · {a.name}
                            {a.milestone ? " · Milestone" : ""}
                          </th>
                          <td>{a.start}</td>
                          <td>{a.finish}</td>
                          <td>{a.baselineStart ?? "—"}</td>
                          <td>{a.baselineFinish ?? "—"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {!!t.reports.length && (
                  <details>
                    <summary>Approved reports ({t.reports.length})</summary>
                    {t.reports.map((r) => (
                      <p key={r.id}>
                        <strong>
                          {r.work_date} · {r.quantity} {t.unit}
                        </strong>{" "}
                        · {r.author} · Reviewed by {r.reviewer}
                        {r.corrects ? " · Correction" : ""}
                        <br />
                        {r.notes} ·{" "}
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
                          View report photograph
                        </a>
                      </p>
                    ))}
                  </details>
                )}
              </article>
            ))}
          </>
        )}
      </section>
    </details>
  );
}
