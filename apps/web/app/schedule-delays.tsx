"use client";
import { useState } from "react";
import type { ActivityNetworkData } from "./activity-network";
export type DelayRevision = {
  reference: string;
  revision: number;
  baseline: number;
  activity: string;
  activity_revision: number;
  baseline_finish: string;
  scheduled_finish: string;
  finish_variance: number;
  started: string;
  observed_through: string;
  observed_days: number;
  status: "ongoing" | "ended";
  cause: string;
  follow_up_owner: string;
  document_id: string;
  document_revision: number;
  document_name: string;
  reason: string;
  author: string;
  recorded_at: string;
};
function DelayEditor({
  data,
  row,
  busy,
  save,
}: {
  data: ActivityNetworkData;
  row?: DelayRevision;
  busy: boolean;
  save: (v: Record<string, unknown>) => void;
}) {
  const approved = data.baselines.filter((b) => b.status === "approved");
  const [version, setVersion] = useState(row?.baseline ?? approved[0]?.version);
  const baseline = approved.find((b) => b.version === version);
  if (!baseline || !data.delayDocuments.length)
    return (
      <p>
        Approve a schedule baseline and issue a project document to record a
        delay.
      </p>
    );
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        const f = new FormData(e.currentTarget);
        const [document, revision] = String(f.get("evidence")).split("/");
        save({
          reference: row?.reference ?? f.get("reference"),
          expectedRevision: row?.revision ?? 0,
          baseline: version,
          activity: row?.activity ?? f.get("activity"),
          networkHash: data.networkHash,
          started: f.get("started"),
          observedThrough: f.get("through"),
          status: f.get("status"),
          cause: f.get("cause"),
          followUpOwner: f.get("owner"),
          document,
          documentRevision: Number(revision),
          reason: f.get("reason"),
        });
      }}
    >
      <fieldset disabled={busy}>
        <legend>{row ? "Revise " + row.reference : "Record a delay"}</legend>
        {row ? (
          <p>
            {row.activity} · Approved V{version} · Revising R{row.revision}
          </p>
        ) : (
          <>
            <label>
              Delay reference
              <input
                required
                name="reference"
                pattern="[A-Za-z0-9][A-Za-z0-9._\-]{0,39}"
                maxLength={40}
              />
            </label>
            <label>
              Delay baseline
              <select
                aria-label="Delay baseline"
                value={version}
                onChange={(e) => setVersion(Number(e.target.value))}
              >
                {approved.map((b) => (
                  <option key={b.version} value={b.version}>
                    V{b.version} · {b.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Delayed activity
              <select
                aria-label="Delayed activity"
                key={version}
                required
                name="activity"
              >
                {baseline.activities.map((a) => (
                  <option key={a.code} value={a.code}>
                    {a.code} · {a.name}
                  </option>
                ))}
              </select>
            </label>
          </>
        )}
        <label>
          Delay started
          <input
            required
            type="date"
            name="started"
            defaultValue={row?.started}
          />
        </label>
        <label>
          Observed through
          <input
            required
            type="date"
            name="through"
            defaultValue={row?.observed_through}
          />
        </label>
        <label>
          Delay status
          <select
            aria-label="Delay status"
            name="status"
            defaultValue={row?.status ?? "ongoing"}
          >
            <option value="ongoing">Ongoing</option>
            <option value="ended">Ended</option>
          </select>
        </label>
        <label>
          Reported cause
          <input
            required
            name="cause"
            maxLength={600}
            defaultValue={row?.cause}
          />
        </label>
        <label>
          Responsible for follow-up
          <input
            required
            name="owner"
            maxLength={140}
            defaultValue={row?.follow_up_owner}
          />
        </label>
        <label>
          Delay evidence
          <select
            aria-label="Delay evidence"
            required
            name="evidence"
            defaultValue={
              row ? row.document_id + "/" + row.document_revision : ""
            }
          >
            <option disabled value="">
              Choose an issued document
            </option>
            {data.delayDocuments.map((d) => (
              <option
                key={d.id + "/" + d.revision}
                value={d.id + "/" + d.revision}
              >
                {d.name} · R{d.revision}
              </option>
            ))}
          </select>
        </label>
        <label>
          Reason for this record
          <input required name="reason" maxLength={600} />
        </label>
        <button>Save delay revision</button>
      </fieldset>
    </form>
  );
}
export default function ScheduleDelays({
  data,
  project,
  busy,
  save,
  sequence,
}: {
  data: ActivityNetworkData;
  project: string;
  busy: boolean;
  save: (v: Record<string, unknown>) => void;
  sequence: number;
}) {
  const [selected, setSelected] = useState("");
  const references = Array.from(new Set(data.delays.map((r) => r.reference)));
  const row = data.delays.find((r) => r.reference === selected);
  return (
    <details>
      <summary>Delay register ({references.length})</summary>
      <section aria-label="Project delays">
        <h3>Project delays</h3>
        {data.manager && (
          <>
            <label>
              Record to edit
              <select
                aria-label="Record to edit"
                value={selected}
                onChange={(e) => setSelected(e.target.value)}
              >
                <option value="">New delay</option>
                {references.map((ref) => (
                  <option key={ref}>{ref}</option>
                ))}
              </select>
            </label>
            <DelayEditor
              key={JSON.stringify([sequence, selected])}
              data={data}
              row={row}
              busy={busy}
              save={save}
            />
          </>
        )}
        {!references.length && <p>No delays recorded.</p>}
        {references.map((ref) => (
          <article key={ref} aria-label={ref}>
            <h4>{ref}</h4>
            {data.delays
              .filter((r) => r.reference === ref)
              .map((r, i) => (
                <details key={r.revision} open={i === 0}>
                  <summary>
                    R{r.revision} · {r.status} · {r.activity}
                  </summary>
                  <p>
                    {r.started} to {r.observed_through} · {r.observed_days}{" "}
                    observed calendar {r.observed_days === 1 ? "day" : "days"}
                  </p>
                  <p>
                    {r.cause} · Follow-up by {r.follow_up_owner}
                  </p>
                  <p>
                    Baseline V{r.baseline} finish · {r.baseline_finish}
                    <br />
                    Scheduled finish at entry · {r.scheduled_finish} ·{" "}
                    {r.finish_variance > 0 ? "+" : ""}
                    {r.finish_variance} calendar days against baseline
                  </p>
                  <p>
                    Activity R{r.activity_revision} ·{" "}
                    <a
                      href={
                        "/v1/projects/" +
                        project +
                        "/documents/" +
                        r.document_id +
                        "/" +
                        r.document_revision
                      }
                      target="_blank"
                      rel="noreferrer"
                    >
                      {r.document_name} · R{r.document_revision}
                    </a>
                  </p>
                  <p>
                    {r.reason} · {r.author} ·{" "}
                    {new Date(r.recorded_at).toLocaleString()}
                  </p>
                </details>
              ))}
          </article>
        ))}
      </section>
    </details>
  );
}
