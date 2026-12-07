"use client";
import { useEffect, useState } from "react";
import type { Request } from "./rfqs";
import {
  HistoricalBaselines,
  type HistoricalBaseline,
} from "./historical-baselines";

type Snapshot = {
  baselines: HistoricalBaseline[];
  at: string;
  page: number;
  pageSize: number;
  total: number;
  tasks: {
    id: string;
    name: string;
    unit: string;
    approved: string;
    report_count: number;
  }[];
  reports: {
    id: string;
    task: string;
    unit: string;
    recorded_quantity: string;
    notes: string;
    status: string;
    work_date: string;
    submitter: string;
    submitted_at: string;
    reviewer: string | null;
    reviewed_at: string | null;
    reason: string | null;
    corrects: string | null;
    replaced_by: string | null;
    replaced_at: string | null;
  }[];
};
export default function FieldHistory({
  project,
  request,
}: {
  project: string;
  request: Request;
}) {
  const [query, setQuery] = useState({ at: "", page: 1 });
  const [input, setInput] = useState("");
  const [data, setData] = useState<Snapshot | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let live = true;
    setError("");
    setData(null);
    const params = new URLSearchParams({ page: String(query.page) });
    if (query.at) params.set("at", query.at);
    request<Snapshot>("/v1/projects/" + project + "/field-history?" + params)
      .then((snapshot) => {
        if (live) {
          setData(snapshot);
          setInput(snapshot.at);
        }
      })
      .catch((e) => {
        if (live) setError(e.message);
      });
    return () => {
      live = false;
    };
  }, [project, query, request]);
  return (
    <section className="panel">
      <h2>Recorded project history</h2>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          setQuery({ at: input.trim(), page: 1 });
        }}
      >
        <label>
          Snapshot time (UTC)
          <input
            required
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="YYYY-MM-DDTHH:mm:ssZ"
          />
        </label>
        <button>View snapshot</button>
        <button
          className="quiet"
          type="button"
          onClick={() => setQuery({ at: "", page: 1 })}
        >
          View latest
        </button>
      </form>
      {error && <p role="alert">{error}</p>}
      {!data && !error && (
        <p role="status">Reconstructing recorded field work…</p>
      )}
      {data && (
        <>
          <p>
            Records through <time dateTime={data.at}>{data.at}</time>.
            Quantities follow the review decisions recorded by this time.
          </p>
          <HistoricalBaselines
            baselines={data.baselines}
            viewAt={(at) => setQuery({ at, page: 1 })}
          />
          <h3>Field progress</h3>
          {!data.total && (
            <p>No field reports had been recorded by this time.</p>
          )}
          {data.tasks.length > 0 && (
            <div className="boq-ledger">
              <table aria-label="Approved field quantities at snapshot">
                <thead>
                  <tr>
                    <th>Task</th>
                    <th>Approved quantity</th>
                    <th>Reports recorded</th>
                  </tr>
                </thead>
                <tbody>
                  {data.tasks.map((t) => (
                    <tr key={t.id}>
                      <th scope="row">{t.name}</th>
                      <td>
                        {t.approved} {t.unit}
                      </td>
                      <td>{t.report_count}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {data.reports.map((r) => (
            <article
              key={r.id}
              className="task"
              aria-label={r.task + " · " + r.status}
            >
              <h3>
                {r.task} · {r.status}
              </h3>
              <p>
                {r.recorded_quantity} {r.unit} · Work date {r.work_date} ·
                Submitted by {r.submitter}
              </p>
              <p>{r.notes}</p>
              {r.reviewer && (
                <p>
                  Reviewed by {r.reviewer}
                  {r.reason && " · " + r.reason}
                </p>
              )}
              <a
                href={"/v1/projects/" + project + "/reports/" + r.id + "/photo"}
                target="_blank"
                rel="noreferrer"
              >
                Original site photograph
              </a>
              <details>
                <summary>Evidence and decision times</summary>
                <p>Report {r.id}</p>
                {r.corrects && <p>Correction to {r.corrects}</p>}
                {r.replaced_by && <p>Replaced by {r.replaced_by}</p>}
                <ul>
                  {[
                    ["Submission", r.submitted_at],
                    ["Review", r.reviewed_at],
                    ["Replacement", r.replaced_at],
                  ].map(
                    ([label, at]) =>
                      at && (
                        <li key={label}>
                          <button
                            className="quiet"
                            onClick={() => setQuery({ at, page: 1 })}
                          >
                            {label} · {at}
                          </button>
                        </li>
                      ),
                  )}
                </ul>
              </details>
            </article>
          ))}
          {data.total > data.pageSize && (
            <div className="split">
              <button
                disabled={data.page <= 1}
                onClick={() => setQuery({ at: data.at, page: data.page - 1 })}
              >
                Previous reports
              </button>
              <p>
                Page {data.page} of {Math.ceil(data.total / data.pageSize)}
              </p>
              <button
                disabled={data.page * data.pageSize >= data.total}
                onClick={() => setQuery({ at: data.at, page: data.page + 1 })}
              >
                Next reports
              </button>
            </div>
          )}
        </>
      )}
    </section>
  );
}
