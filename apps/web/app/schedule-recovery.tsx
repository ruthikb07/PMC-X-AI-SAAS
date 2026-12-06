"use client";
import { useState } from "react";
import type { ActivityNetworkData } from "./activity-network";
export type RecoveryPlan = {
  id: string;
  delay_reference: string;
  delay_revision: number;
  activity: string;
  baseline: number;
  baseline_activity_finish: string;
  cause: string;
  document_id: string;
  document_revision: number;
  evidence_name: string;
  scenario_name: string;
  network_hash: string;
  original_finish: string;
  simulated_finish: string;
  target_finish: string;
  target_variance: number;
  changes: { code: string; duration: number; earliestStart: string }[];
  mitigation: string;
  owner_name: string;
  author: string;
  status: "pending" | "returned" | "approved";
  reviewer: string | null;
  review_reason: string | null;
  can_review: boolean;
};
export default function ScheduleRecovery({
  data,
  project,
  busy,
  save,
}: {
  data: ActivityNetworkData;
  project: string;
  busy: boolean;
  save: (v: Record<string, unknown>, path: string) => void;
}) {
  const [chosen, setChosen] = useState("");
  const currentScenarios = data.scenarios.filter(
    (s) => s.network_hash === data.networkHash,
  );
  const scenario =
    currentScenarios.find((s) => s.id === chosen) ?? currentScenarios[0];
  const delays = new Map<string, number>();
  for (const row of data.delays)
    if (!delays.has(row.reference)) delays.set(row.reference, row.revision);
  return (
    <details>
      <summary>Recovery plans ({data.recoveryPlans.length})</summary>
      <section aria-label="Schedule recovery plans">
        <h3>Schedule recovery plans</h3>
        {delays.size && scenario ? (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const f = new FormData(e.currentTarget),
                delay = String(f.get("delay"));
              save(
                {
                  delay,
                  revision: delays.get(delay),
                  scenario: scenario.id,
                  owner: f.get("owner"),
                  target: f.get("target"),
                  mitigation: f.get("actions"),
                },
                "/recovery-plans",
              );
            }}
          >
            <fieldset disabled={busy}>
              <legend>Propose recovery</legend>
              <label>
                Recovery delay
                <select name="delay" aria-label="Recovery delay">
                  {[...delays].map(([ref, rev]) => (
                    <option key={ref} value={ref}>
                      {ref} · R{rev}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Recovery simulation
                <select
                  aria-label="Recovery simulation"
                  value={scenario.id}
                  onChange={(e) => setChosen(e.target.value)}
                >
                  {currentScenarios.map((s) => (
                    <option value={s.id} key={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </label>
              <p>
                Current project finish · {scenario.original_finish}
                <br />
                Simulated project finish · {scenario.simulated_finish}
              </p>
              <label>
                Mitigation actions
                <textarea name="actions" required maxLength={1600} />
              </label>
              <label>
                Recovery owner
                <input name="owner" required maxLength={140} />
              </label>
              <label>
                Target project finish
                <input type="date" name="target" required />
              </label>
              <button>Submit recovery plan</button>
            </fieldset>
          </form>
        ) : (
          <p>
            Record a delay and save a simulation using the current schedule to
            propose recovery.
          </p>
        )}
        {!data.recoveryPlans.length && <p>No recovery plans submitted.</p>}
        {data.recoveryPlans.map((r) => (
          <article
            key={r.id}
            className="field-quantity"
            aria-label={r.scenario_name + " recovery plan"}
          >
            <h4>
              {r.scenario_name} · {r.status}
            </h4>
            <p>
              {r.delay_reference} R{r.delay_revision} · {r.activity} · {r.cause}
            </p>
            <p>
              Activity baseline V{r.baseline} finish ·{" "}
              {r.baseline_activity_finish} ·{" "}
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
                {r.evidence_name} · R{r.document_revision}
              </a>
            </p>
            <p>
              Proposed by {r.author} · Follow-up by {r.owner_name}
            </p>
            <p>{r.mitigation}</p>
            <p>
              Project finish at submission · {r.original_finish}
              <br />
              Simulated finish · {r.simulated_finish}
              <br />
              Target project finish · {r.target_finish}
            </p>
            <p>
              {r.target_variance === 0
                ? "Forecast meets target"
                : Math.abs(r.target_variance) +
                  " calendar days " +
                  (r.target_variance > 0 ? "after" : "before") +
                  " target"}
            </p>
            <ul aria-label="Simulation assumptions">
              {r.changes.map((c) => (
                <li key={c.code}>
                  {c.code} · Earliest start {c.earliestStart} · {c.duration}{" "}
                  working days
                </li>
              ))}
            </ul>
            {(data.networkHash !== r.network_hash ||
              delays.get(r.delay_reference) !== r.delay_revision) && (
              <p>The schedule or delay has changed since submission.</p>
            )}
            {r.review_reason && (
              <p>
                Reviewed by {r.reviewer} · {r.review_reason}
              </p>
            )}
            {r.can_review && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const f = new FormData(e.currentTarget);
                  save(
                    {
                      plan: r.id,
                      decision: f.get("decision"),
                      reason: f.get("reason"),
                    },
                    "/recovery-plans/reviews",
                  );
                }}
              >
                <fieldset disabled={busy}>
                  <legend>Review recovery plan</legend>
                  <label>
                    Recovery decision
                    <select
                      name="decision"
                      aria-label="Recovery decision"
                      defaultValue=""
                      required
                    >
                      <option value="" disabled>
                        Select a decision
                      </option>
                      <option value="approved">Approve</option>
                      <option value="returned">Return</option>
                    </select>
                  </label>
                  <label>
                    Recovery review reason
                    <input required name="reason" maxLength={600} />
                  </label>
                  <button>Record recovery decision</button>
                </fieldset>
              </form>
            )}
          </article>
        ))}
      </section>
    </details>
  );
}
