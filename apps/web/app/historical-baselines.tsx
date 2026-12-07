"use client";

export type HistoricalBaseline = {
  version: number;
  name: string;
  finish: string;
  status: string;
  effective: boolean;
  author: string;
  submitted_at: string;
  submission_reason: string;
  reviewer: string | null;
  reviewed_at: string | null;
  review_reason: string | null;
  activities:
    | {
        code: string;
        name: string;
        revision: number;
        start: string;
        finish: string;
        calendar: string;
        calendar_revision: number;
      }[]
    | null;
};
export function HistoricalBaselines({
  baselines,
  viewAt,
}: {
  baselines: HistoricalBaseline[];
  viewAt: (at: string) => void;
}) {
  const effective = baselines.find((b) => b.effective);
  return (
    <section aria-label="Historical schedule baseline">
      <h3>Schedule baseline</h3>
      <p>
        {effective
          ? "Approved finish · " +
            effective.finish +
            " · V" +
            effective.version +
            " · " +
            effective.name
          : "No approved baseline at this time."}
      </p>
      {effective?.activities && (
        <details>
          <summary>
            Approved activity dates ({effective.activities.length})
          </summary>
          <div className="boq-ledger">
            <table aria-label="Frozen baseline activities">
              <thead>
                <tr>
                  <th>Activity</th>
                  <th>Start</th>
                  <th>Finish</th>
                  <th>Calendar</th>
                </tr>
              </thead>
              <tbody>
                {effective.activities.map((a) => (
                  <tr key={a.code}>
                    <th scope="row">
                      {a.code} · {a.name} · r{a.revision}
                    </th>
                    <td>{a.start}</td>
                    <td>{a.finish}</td>
                    <td>
                      {a.calendar} · r{a.calendar_revision}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      )}
      {baselines.length > 0 && (
        <details>
          <summary>Baseline decisions ({baselines.length})</summary>
          {baselines.map((b) => (
            <article
              className="task"
              key={b.version}
              aria-label={"Baseline V" + b.version}
            >
              <h4>
                V{b.version} · {b.name} · {b.status}
              </h4>
              <p>
                Proposed finish {b.finish} · Submitted by {b.author} ·{" "}
                {b.submission_reason}
              </p>
              {b.reviewer && (
                <p>
                  Reviewed by {b.reviewer} · {b.review_reason}
                </p>
              )}
              <div className="split">
                <button
                  className="quiet"
                  onClick={() => viewAt(b.submitted_at)}
                >
                  Submission · {b.submitted_at}
                </button>
                {b.reviewed_at && (
                  <button
                    className="quiet"
                    onClick={() => viewAt(b.reviewed_at!)}
                  >
                    Decision · {b.reviewed_at}
                  </button>
                )}
              </div>
            </article>
          ))}
        </details>
      )}
    </section>
  );
}
