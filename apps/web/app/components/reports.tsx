"use client";
import type { Report } from "../../../../packages/contracts/views";
import type { ScreenProps } from "../lib/workspace-routes";
import { Entry } from "./forms";
export default function Reports({
  project,
  manager,
  post,
  overview: data,
}: ScreenProps) {
  const base = "/v1/projects/" + project;
  function reportCard(r: Report) {
    return (
      <article className="report" key={r.id}>
        <div>
          <span className={"pill " + r.status}>{r.status}</span>
          <span className="date">{r.work_date}</span>
        </div>
        <h3>{r.task}</h3>
        <p>
          <strong>
            {Number(r.quantity)} {r.unit}
          </strong>{" "}
          · {r.notes}
        </p>
        <a
          href={base + "/reports/" + r.id + "/photo"}
          target="_blank"
          rel="noreferrer"
        >
          View photograph ↗
        </a>
        {r.reason && <p>Review note · {r.reason}</p>}
        {manager && r.status === "submitted" && (
          <Entry
            label="Record decision"
            submit={(v) =>
              post("/reports/" + r.id + "/review", { ...v, version: 1 })
            }
          >
            <label>
              Decision
              <select aria-label="Decision" name="decision">
                <option value="approved">Approve</option>
                <option value="returned">Return for correction</option>
              </select>
            </label>
            <label>
              Review note
              <input name="reason" placeholder="Required when returning" />
            </label>
          </Entry>
        )}
      </article>
    );
  }
  return (
    <section>
      <h2>Field reports</h2>
      {data.reports.length ? (
        data.reports.map(reportCard)
      ) : (
        <p>No daily reports yet.</p>
      )}
    </section>
  );
}
