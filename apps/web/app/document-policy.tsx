"use client";
import { useState, type FormEvent } from "react";
export type Manager = { id: string; name: string };
export const routeLabels = {
  default: "Audience default",
  initial: "First issue",
  revision: "Subsequent revisions",
};
type Route = keyof typeof routeLabels;
export type Policy = {
  route_kind: Route;
  id: string;
  audience: string;
  revision: number;
  reviewers: string[];
  names: string[];
  reason: string;
  author: string;
  deadline_minutes: number | null;
  escalation_recipient: string | null;
  escalation_name: string | null;
};
export default function DocumentPolicy({
  policies,
  managers,
  owner,
  save,
}: {
  policies: Policy[];
  managers: Manager[];
  owner: boolean;
  save: (body: unknown) => Promise<void>;
}) {
  const [scope, setScope] = useState("project");
  const [route, setRoute] = useState<Route>("default");
  const history = policies.filter(
    (p) => p.audience === scope && p.route_kind === route,
  );
  return (
    <details className="safety-entry">
      <summary>Review policy</summary>
      <label>
        Policy audience
        <select
          aria-label="Policy audience"
          value={scope}
          onChange={(e) => setScope(e.target.value)}
        >
          <option value="project">Project team</option>
          <option value="procurement">Procurement managers</option>
        </select>
      </label>
      <label>
        Apply policy to
        <select
          value={route}
          onChange={(e) => setRoute(e.target.value as Route)}
        >
          {Object.entries(routeLabels).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </label>
      {history.length === 0 && route !== "default" && (
        <p>This route uses the audience default.</p>
      )}
      {history.length === 0 && route === "default" && (
        <p>Managers may select an independent reviewer for each submission.</p>
      )}
      {history.map((p) => (
        <p key={p.id}>
          <strong>Policy revision {p.revision}</strong> ·{" "}
          {p.names.length
            ? p.names.join(" → ")
            : route === "default"
              ? "Reviewer selected per submission"
              : "Uses audience default"}
          <br />
          {p.author} · {p.reason}
          {p.deadline_minutes && (
            <>
              <br />
              Each step has {p.deadline_minutes} minutes. Overdue notices go to{" "}
              {p.escalation_name}.
            </>
          )}
        </p>
      ))}
      {owner && (
        <PolicyEditor
          key={scope + route + "-" + history[0]?.revision}
          route={route}
          scope={scope}
          current={history[0]}
          managers={managers}
          save={save}
        />
      )}
    </details>
  );
}
function PolicyEditor({
  route,
  scope,
  current,
  managers,
  save,
}: {
  scope: string;
  route: Route;
  current?: Policy;
  managers: Manager[];
  save: (body: unknown) => Promise<void>;
}) {
  const [steps, setSteps] = useState<string[]>(current?.reviewers ?? []),
    [timed, setTimed] = useState(Boolean(current?.deadline_minutes)),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  async function record(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    const fields = new FormData(e.currentTarget);
    try {
      await save({
        operation: crypto.randomUUID(),
        audience: scope,
        route,
        expectedRevision: current?.revision ?? 0,
        reviewers: steps,
        reason: fields.get("reason"),
        ...(steps.length && timed
          ? {
              deadlineMinutes: Number(fields.get("minutes")),
              escalationRecipient: fields.get("recipient"),
            }
          : {}),
      });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <form onSubmit={record}>
      <h3>Configure review order</h3>
      <p>
        The policy applies to new submissions for this audience. Each reviewer
        must be a different manager from the submitter.{" "}
        {route === "default"
          ? "Removing all steps restores individual reviewer selection."
          : "Removing all steps restores the audience default for this route."}
      </p>
      {steps.map((person, i) => (
        <label key={i}>
          Reviewer for step {i + 1}
          <select
            aria-label={"Reviewer for step " + (i + 1)}
            value={person}
            required
            onChange={(e) =>
              setSteps(steps.map((v, j) => (i === j ? e.target.value : v)))
            }
          >
            <option value="" disabled>
              Select a manager
            </option>
            {person && !managers.some((m) => m.id === person) && (
              <option disabled value={person}>
                Access revoked · select a replacement
              </option>
            )}
            {managers.map((m) => (
              <option
                key={m.id}
                value={m.id}
                disabled={steps.some((s, j) => s === m.id && j !== i)}
              >
                {m.name}
              </option>
            ))}
          </select>
        </label>
      ))}
      <div className="record-actions">
        <button
          type="button"
          disabled={busy || steps.length >= Math.min(12, managers.length)}
          onClick={() => setSteps([...steps, ""])}
        >
          Add review step
        </button>
        {steps.length > 0 && (
          <button
            type="button"
            disabled={busy}
            onClick={() => setSteps(steps.slice(0, -1))}
          >
            Remove last step
          </button>
        )}
      </div>
      {steps.length > 0 && (
        <>
          <label>
            <input
              type="checkbox"
              checked={timed}
              onChange={(e) => setTimed(e.target.checked)}
            />
            Notify a manager when a review is overdue
          </label>
          {timed && (
            <>
              <label>
                Minutes allowed per step
                <input
                  name="minutes"
                  type="number"
                  required
                  min={1}
                  max={525600}
                  step={1}
                  defaultValue={current?.deadline_minutes ?? 1440}
                />
              </label>
              <label>
                Escalation recipient
                <select
                  aria-label="Escalation recipient"
                  name="recipient"
                  defaultValue={
                    managers.some((m) => m.id === current?.escalation_recipient)
                      ? (current?.escalation_recipient ?? "")
                      : ""
                  }
                  required
                >
                  <option value="">Select a manager</option>
                  {managers.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name}
                    </option>
                  ))}
                </select>
              </label>
            </>
          )}
        </>
      )}
      <label>
        Policy change reason
        <textarea name="reason" maxLength={2000} required />
      </label>
      {error && <p role="alert">{error}</p>}
      <button
        disabled={
          busy || steps.some((id) => !managers.some((m) => m.id === id))
        }
      >
        Save policy revision
      </button>
    </form>
  );
}
