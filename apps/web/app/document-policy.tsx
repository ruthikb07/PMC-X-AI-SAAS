"use client";
import { useState, type FormEvent } from "react";
export type Manager = { id: string; name: string };
export const routeLabels = {
  default: "Audience default",
  initial: "First issue",
  revision: "Subsequent revisions",
};
type Route = keyof typeof routeLabels;
export type PolicyStep = {
  stepOrder: number;
  stepLabel: string;
  reviewerId: string;
  reviewerName?: string;
  requiredRole: "manager" | "owner";
  maxAmount: string | null;
  currency: string | null;
  requireEvidence: boolean;
  conditionType: "always" | "min_amount" | "classification";
  conditionAmount: string | null;
  conditionCurrency: string | null;
  conditionClassification: string | null;
  deadlineMinutes: number | null;
  escalationRecipient: string | null;
  escalationName?: string | null;
};
export type WorkflowAuthority = {
  id: string;
  member_id: string;
  member_name: string;
  currency: string;
  max_amount: string;
  revision: number;
  active: boolean;
  reason: string;
};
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
  workflow_name?: string;
  step_count?: number;
  steps?: PolicyStep[];
};
export default function DocumentPolicy({
  policies,
  managers,
  authorities = [],
  owner,
  save,
  saveAuthority,
}: {
  policies: Policy[];
  managers: Manager[];
  authorities?: WorkflowAuthority[];
  owner: boolean;
  save: (body: unknown) => Promise<void>;
  saveAuthority?: (body: unknown) => Promise<void>;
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
        <div key={p.id} className="safety-entry">
          <p>
            <strong>{p.workflow_name ?? "Standard approval chain"}</strong> ·{" "}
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
                Each step has {p.deadline_minutes} minutes. Overdue notices go
                to {p.escalation_name}.
              </>
            )}
          </p>
          {p.steps && p.steps.length > 0 && (
            <ol aria-label={"Visual chain revision " + p.revision}>
              {p.steps.map((st) => (
                <li key={st.stepOrder}>
                  <strong>{st.stepLabel}</strong> ·{" "}
                  {st.reviewerName ?? st.reviewerId} ({st.requiredRole})
                  {st.conditionType === "min_amount" &&
                    ` · Condition: >= ${st.conditionCurrency} ${st.conditionAmount}`}
                  {st.conditionType === "classification" &&
                    ` · Condition: type=${st.conditionClassification}`}
                  {st.maxAmount &&
                    ` · Limit: up to ${st.currency} ${st.maxAmount}`}
                  {st.requireEvidence && " · Mandatory evidence"}
                </li>
              ))}
            </ol>
          )}
        </div>
      ))}
      {owner && (
        <>
          <PolicyEditor
            key={scope + route + "-" + history[0]?.revision}
            route={route}
            scope={scope}
            current={history[0]}
            managers={managers}
            save={save}
          />
          {saveAuthority && (
            <AuthorityEditor
              managers={managers}
              authorities={authorities}
              saveAuthority={saveAuthority}
            />
          )}
        </>
      )}
    </details>
  );
}
type DraftStep = {
  stepLabel: string;
  reviewerId: string;
  requiredRole: "manager" | "owner";
  maxAmount: string;
  currency: string;
  requireEvidence: boolean;
  conditionType: "always" | "min_amount" | "classification";
  conditionAmount: string;
  conditionCurrency: string;
  conditionClassification: string;
};
function toDraftSteps(current?: Policy): DraftStep[] {
  if (current?.steps?.length) {
    return current.steps.map((st) => ({
      stepLabel: st.stepLabel,
      reviewerId: st.reviewerId,
      requiredRole: st.requiredRole,
      maxAmount: st.maxAmount ?? "",
      currency: st.currency ?? "INR",
      requireEvidence: st.requireEvidence,
      conditionType: st.conditionType,
      conditionAmount: st.conditionAmount ?? "",
      conditionCurrency: st.conditionCurrency ?? "INR",
      conditionClassification: st.conditionClassification ?? "work_instruction",
    }));
  }
  return (current?.reviewers ?? []).map((id, i) => ({
    stepLabel: "Step " + (i + 1),
    reviewerId: id,
    requiredRole: "manager",
    maxAmount: "",
    currency: "INR",
    requireEvidence: false,
    conditionType: "always",
    conditionAmount: "",
    conditionCurrency: "INR",
    conditionClassification: "work_instruction",
  }));
}
function AuthorityEditor({
  managers,
  authorities,
  saveAuthority,
}: {
  managers: Manager[];
  authorities: WorkflowAuthority[];
  saveAuthority: (body: unknown) => Promise<void>;
}) {
  const [memberId, setMemberId] = useState(""),
    [currency, setCurrency] = useState("INR"),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const current = authorities.find(
    (a) => a.member_id === memberId && a.currency === currency,
  );
  async function submitAuthority(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy || !memberId) return;
    setBusy(true);
    setError("");
    const fields = new FormData(e.currentTarget);
    try {
      await saveAuthority({
        operation: crypto.randomUUID(),
        memberId,
        currency,
        maxAmount: String(fields.get("maxAmount") ?? "").trim(),
        active: fields.get("active") === "on",
        expectedRevision: current?.revision ?? 0,
        reason: String(fields.get("reason") ?? "").trim(),
      });
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section aria-label="Workflow actor authorities">
      <h3>Manager financial approval limits</h3>
      {authorities.length > 0 && (
        <ul>
          {authorities.map((a) => (
            <li key={a.id}>
              {a.member_name} · {a.currency} {a.max_amount} · rev {a.revision} ·{" "}
              {a.active ? "Active" : "Suspended"} · {a.reason}
            </li>
          ))}
        </ul>
      )}
      <form onSubmit={submitAuthority}>
        <label>
          Authority manager
          <select
            aria-label="Authority manager"
            value={memberId}
            required
            onChange={(e) => setMemberId(e.target.value)}
          >
            <option value="">Select manager</option>
            {managers.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          Authority currency
          <select
            aria-label="Authority currency"
            value={currency}
            onChange={(e) => setCurrency(e.target.value)}
          >
            {["INR", "USD", "EUR", "GBP", "AED"].map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </label>
        <label>
          Maximum approval amount
          <input
            name="maxAmount"
            required
            pattern="^\d{1,16}(\.\d{1,2})?$"
            defaultValue={current?.max_amount ?? "100000.00"}
          />
        </label>
        <label>
          <input
            type="checkbox"
            name="active"
            defaultChecked={current ? current.active : true}
          />
          Authority active
        </label>
        <label>
          Authority change reason
          <input name="reason" maxLength={1000} required />
        </label>
        {error && <p role="alert">{error}</p>}
        <button disabled={busy || !memberId}>Save workflow authority</button>
      </form>
    </section>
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
  const [workflowName, setWorkflowName] = useState(
      current?.workflow_name ?? "Standard approval chain",
    ),
    [steps, setSteps] = useState<DraftStep[]>(() => toDraftSteps(current)),
    [timed, setTimed] = useState(Boolean(current?.deadline_minutes)),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const hasRevoked = steps.some(
    (st) => !managers.some((m) => m.id === st.reviewerId),
  );
  const missingAlways =
    steps.length > 0 && !steps.some((st) => st.conditionType === "always");
  async function record(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    if (missingAlways) {
      setError(
        "Approval chain requires at least one unconditional ('Always') step.",
      );
      return;
    }
    setBusy(true);
    setError("");
    const fields = new FormData(e.currentTarget);
    try {
      const deadlineMinutes =
        steps.length && timed ? Number(fields.get("minutes")) : undefined;
      const escalationRecipient =
        steps.length && timed ? String(fields.get("recipient")) : undefined;
      await save({
        operation: crypto.randomUUID(),
        audience: scope,
        route,
        workflowName: workflowName.trim() || "Standard approval chain",
        expectedRevision: current?.revision ?? 0,
        steps: steps.map((st) => ({
          stepLabel: st.stepLabel.trim() || "Approval step",
          reviewerId: st.reviewerId,
          requiredRole: st.requiredRole,
          ...(st.maxAmount.trim()
            ? { maxAmount: st.maxAmount.trim(), currency: st.currency }
            : {}),
          requireEvidence: st.requireEvidence,
          conditionType: st.conditionType,
          ...(st.conditionType === "min_amount"
            ? {
                conditionAmount: st.conditionAmount.trim(),
                conditionCurrency: st.conditionCurrency,
              }
            : {}),
          ...(st.conditionType === "classification"
            ? { conditionClassification: st.conditionClassification }
            : {}),
          ...(deadlineMinutes && escalationRecipient
            ? { deadlineMinutes, escalationRecipient }
            : {}),
        })),
        reason: fields.get("reason"),
        ...(deadlineMinutes && escalationRecipient
          ? { deadlineMinutes, escalationRecipient }
          : {}),
      });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  function updateStep(index: number, patch: Partial<DraftStep>) {
    setSteps(steps.map((s, j) => (index === j ? { ...s, ...patch } : s)));
  }
  function moveStep(index: number, delta: -1 | 1) {
    const target = index + delta;
    if (target < 0 || target >= steps.length) return;
    const next = [...steps];
    const tmp = next[index];
    next[index] = next[target];
    next[target] = tmp;
    setSteps(next);
  }
  return (
    <form onSubmit={record}>
      <h3>Visual workflow builder</h3>
      <p>
        The policy applies to new submissions for this audience and pins to
        in-flight candidates. Each reviewer must be a different manager from the
        submitter.{" "}
        {route === "default"
          ? "Removing all steps restores individual reviewer selection."
          : "Removing all steps restores the audience default for this route."}
      </p>
      <label>
        Workflow name
        <input
          value={workflowName}
          maxLength={120}
          required
          onChange={(e) => setWorkflowName(e.target.value)}
        />
      </label>
      <div
        role="region"
        aria-label="Visual workflow pipeline"
        className="safety-entry"
      >
        <strong>Visual chain pipeline</strong>
        <p>
          [Submission] →{" "}
          {steps.length
            ? steps
                .map((st, idx) => {
                  const who =
                    managers.find((m) => m.id === st.reviewerId)?.name ??
                    "Unassigned";
                  const cond =
                    st.conditionType === "always"
                      ? "Always"
                      : st.conditionType === "min_amount"
                        ? `>= ${st.conditionCurrency} ${st.conditionAmount || "?"}`
                        : `Type=${st.conditionClassification}`;
                  return `[${idx + 1}. ${st.stepLabel}: ${who} (${st.requiredRole}) · ${cond}${st.requireEvidence ? " · Evidence!" : ""}]`;
                })
                .join(" → ")
            : "[Per-submission reviewer]"}{" "}
          → [Issued revision]
        </p>
        <p>
          {missingAlways
            ? "Invalid chain: at least one step must run under 'Always'."
            : hasRevoked
              ? "Select active managers for all steps before activation."
              : "Chain validation ready."}
        </p>
      </div>
      {steps.map((step, i) => (
        <fieldset key={i} className="safety-entry">
          <legend>Step {i + 1}</legend>
          <label>
            Step {i + 1} label
            <input
              value={step.stepLabel}
              maxLength={80}
              required
              onChange={(e) => updateStep(i, { stepLabel: e.target.value })}
            />
          </label>
          <label>
            Reviewer for step {i + 1}
            <select
              aria-label={"Reviewer for step " + (i + 1)}
              value={step.reviewerId}
              required
              onChange={(e) => updateStep(i, { reviewerId: e.target.value })}
            >
              <option value="" disabled>
                Select a manager
              </option>
              {step.reviewerId &&
                !managers.some((m) => m.id === step.reviewerId) && (
                  <option disabled value={step.reviewerId}>
                    Access revoked · select a replacement
                  </option>
                )}
              {managers.map((m) => (
                <option
                  key={m.id}
                  value={m.id}
                  disabled={steps.some(
                    (s, j) => s.reviewerId === m.id && j !== i,
                  )}
                >
                  {m.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            Required role for step {i + 1}
            <select
              aria-label={"Required role for step " + (i + 1)}
              value={step.requiredRole}
              onChange={(e) =>
                updateStep(i, {
                  requiredRole: e.target.value as "manager" | "owner",
                })
              }
            >
              <option value="manager">Project manager</option>
              <option value="owner">Organization owner</option>
            </select>
          </label>
          <label>
            Condition for step {i + 1}
            <select
              aria-label={"Condition for step " + (i + 1)}
              value={step.conditionType}
              onChange={(e) =>
                updateStep(i, {
                  conditionType: e.target.value as
                    "always" | "min_amount" | "classification",
                })
              }
            >
              <option value="always">Always</option>
              <option value="min_amount">Minimum amount</option>
              <option value="classification">Document classification</option>
            </select>
          </label>
          {step.conditionType === "min_amount" && (
            <>
              <label>
                Condition currency for step {i + 1}
                <select
                  value={step.conditionCurrency}
                  onChange={(e) =>
                    updateStep(i, { conditionCurrency: e.target.value })
                  }
                >
                  {["INR", "USD", "EUR", "GBP", "AED"].map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Condition minimum amount for step {i + 1}
                <input
                  value={step.conditionAmount}
                  pattern="^\d{1,16}(\.\d{1,2})?$"
                  required
                  onChange={(e) =>
                    updateStep(i, { conditionAmount: e.target.value })
                  }
                />
              </label>
            </>
          )}
          {step.conditionType === "classification" && (
            <label>
              Condition document type for step {i + 1}
              <select
                value={step.conditionClassification}
                onChange={(e) =>
                  updateStep(i, { conditionClassification: e.target.value })
                }
              >
                <option value="general">General</option>
                <option value="drawing">Drawing</option>
                <option value="work_instruction">Work instruction</option>
                <option value="specification">Specification</option>
                <option value="submittal">Submittal</option>
                <option value="commercial">Commercial</option>
              </select>
            </label>
          )}
          <label>
            Step {i + 1} currency ceiling
            <select
              value={step.currency}
              onChange={(e) => updateStep(i, { currency: e.target.value })}
            >
              {["INR", "USD", "EUR", "GBP", "AED"].map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </label>
          <label>
            Step {i + 1} max approval amount (optional)
            <input
              value={step.maxAmount}
              pattern="^\d{1,16}(\.\d{1,2})?$"
              onChange={(e) => updateStep(i, { maxAmount: e.target.value })}
            />
          </label>
          <label>
            <input
              type="checkbox"
              checked={step.requireEvidence}
              onChange={(e) =>
                updateStep(i, { requireEvidence: e.target.checked })
              }
            />
            Require mandatory evidence on approval for step {i + 1}
          </label>
          <div className="record-actions">
            <button
              type="button"
              disabled={busy || i === 0}
              onClick={() => moveStep(i, -1)}
            >
              Move step {i + 1} up
            </button>
            <button
              type="button"
              disabled={busy || i === steps.length - 1}
              onClick={() => moveStep(i, 1)}
            >
              Move step {i + 1} down
            </button>
          </div>
        </fieldset>
      ))}
      <div className="record-actions">
        <button
          type="button"
          disabled={busy || steps.length >= Math.min(12, managers.length)}
          onClick={() =>
            setSteps([
              ...steps,
              {
                stepLabel: "Step " + (steps.length + 1),
                reviewerId: "",
                requiredRole: "manager",
                maxAmount: "",
                currency: "INR",
                requireEvidence: false,
                conditionType: "always",
                conditionAmount: "",
                conditionCurrency: "INR",
                conditionClassification: "work_instruction",
              },
            ])
          }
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
      <button disabled={busy || hasRevoked || missingAlways}>
        Save policy revision
      </button>
    </form>
  );
}
