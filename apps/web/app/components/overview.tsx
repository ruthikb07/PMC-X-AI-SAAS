"use client";
import type { ScreenProps } from "../lib/workspace-routes";
export default function Overview({ overview: data, navigate }: ScreenProps) {
  const pending = data.reports.filter((r) => r.status === "submitted");
  return (
    <>
      <div className="metrics">
        {[
          ["Assigned tasks", data.tasks.length],
          ["Awaiting review", pending.length],
          ["Overdue tasks", data.tasks.filter((t) => t.overdue).length],
          [
            "Approved reports",
            data.reports.filter((r) => r.status === "approved").length,
          ],
        ].map(([label, n]) => (
          <div key={label} className="metric">
            <span>{label}</span>
            <b>{String(n).padStart(2, "0")}</b>
          </div>
        ))}
      </div>
      <div className="columns">
        <section>
          <div className="section-head">
            <h2>Work packages</h2>
            <small>Approved / planned</small>
          </div>
          {data.tasks.length === 0 ? (
            <p>No tasks assigned yet.</p>
          ) : (
            data.tasks.map((t) => (
              <div className="task" key={t.id}>
                <small>
                  {t.package} · {t.location}
                </small>
                <h3>{t.name}</h3>
                <div className="bar">
                  <span
                    style={{
                      width:
                        Math.min(
                          100,
                          (100 * Number(t.approved)) / Number(t.planned),
                        ) + "%",
                    }}
                  />
                </div>
                <div className="split">
                  <span>
                    {Number(t.approved)} / {Number(t.planned)} {t.unit}
                  </span>
                  <span>Due {t.due}</span>
                </div>
              </div>
            ))
          )}
        </section>
        <section>
          <div className="section-head">
            <h2>Review inbox</h2>
            <small>{pending.length} pending</small>
          </div>
          {pending.length ? (
            pending.slice(0, 3).map((r) => (
              <div className="task" key={r.id}>
                <small>{r.work_date}</small>
                <h3>{r.task}</h3>
                <p>
                  {Number(r.quantity)} {r.unit} submitted
                </p>
                <button className="quiet" onClick={() => navigate("Reports")}>
                  Open report →
                </button>
              </div>
            ))
          ) : (
            <p>All caught up. Submitted reports appear here.</p>
          )}
        </section>
      </div>
      {!!data.reorderAlerts?.length && (
        <section className="panel">
          <h2>Low warehouse stock</h2>
          {data.reorderAlerts.map((a) => (
            <p key={JSON.stringify([a.warehouse_code, a.code])}>
              {a.warehouse_code} · {a.code} · {a.on_hand} {a.unit} on hand ·
              Reorder point {a.minimum}
            </p>
          ))}
          <button onClick={() => navigate("Reorder levels")}>
            Review reorder alerts
          </button>
        </section>
      )}
    </>
  );
}
