"use client";
import { useState, type FormEvent } from "react";
export type Manager = { id: string; name: string };
export type Policy = {
  id: string;
  audience: string;
  revision: number;
  reviewers: string[];
  names: string[];
  reason: string;
  author: string;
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
  const history = policies.filter((p) => p.audience === scope);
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
      {history.length === 0 && (
        <p>Managers may select an independent reviewer for each submission.</p>
      )}
      {history.map((p) => (
        <p key={p.id}>
          <strong>Policy revision {p.revision}</strong> ·{" "}
          {p.names.length
            ? p.names.join(" → ")
            : "Reviewer selected per submission"}
          <br />
          {p.author} · {p.reason}
        </p>
      ))}
      {owner && (
        <PolicyEditor
          key={scope + "-" + history[0]?.revision}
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
  scope,
  current,
  managers,
  save,
}: {
  scope: string;
  current?: Policy;
  managers: Manager[];
  save: (body: unknown) => Promise<void>;
}) {
  const [steps, setSteps] = useState<string[]>(current?.reviewers ?? []),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  async function record(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await save({
        operation: crypto.randomUUID(),
        audience: scope,
        expectedRevision: current?.revision ?? 0,
        reviewers: steps,
        reason: new FormData(e.currentTarget).get("reason"),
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
        must be a different manager from the submitter. Removing all steps
        restores individual reviewer selection.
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
