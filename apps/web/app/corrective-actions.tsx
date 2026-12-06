"use client";
import { useEffect, useRef, useState, type FormEvent } from "react";
import type {
  CorrectiveRegister,
  CorrectiveStatus,
} from "../../../packages/contracts/corrective-actions";
import type { Request } from "./rfqs";

const labels: Record<CorrectiveStatus, string> = {
  planned: "Planned",
  assigned: "Assigned",
  implemented: "Awaiting effectiveness review",
  returned: "Returned for rework",
  effective: "Verified effective",
};
type Step = "plan" | "assigned" | "implemented" | "returned" | "effective";
export default function CorrectiveActions({
  project,
  request,
}: {
  project: string;
  request: Request;
}) {
  const url = "/v1/projects/" + project + "/corrective-actions";
  const [register, setRegister] = useState<CorrectiveRegister | null>(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [notice, message] = useState("");
  const [editor, edit] = useState<{
    step: Step;
    id: string;
    revision: number;
  } | null>(null);
  const retry = useRef<{ key: string; operation: string } | null>(null);
  useEffect(() => {
    let live = true;
    request<CorrectiveRegister>(url)
      .then((r) => {
        if (live) setRegister(r);
      })
      .catch((e) => {
        if (live) setError(e.message);
      });
    return () => {
      live = false;
    };
  }, [url, request]);
  async function load(path?: string, body?: Record<string, unknown>) {
    setBusy(true);
    setError("");
    message("");
    try {
      if (body) {
        const key = JSON.stringify([path, body]);
        if (retry.current?.key !== key)
          retry.current = { key, operation: crypto.randomUUID() };
        await request(url + path, {
          ...body,
          operation: retry.current.operation,
        });
      }
      setRegister(await request<CorrectiveRegister>(url));
      edit(null);
      retry.current = null;
      message(body ? "Action record saved." : "Action register refreshed.");
    } catch (e) {
      if ([401, 403, 404].includes((e as { status?: number }).status ?? 0)) {
        setRegister(null);
        edit(null);
      }
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!editor) return;
    const data = new FormData(e.currentTarget),
      val = (k: string) => String(data.get(k) ?? "").trim();
    const { step, id, revision } = editor;
    if (step === "plan") {
      void load("", {
        case: val("case"),
        reference: val("reference"),
        cause: val("cause"),
        remedy: val("remedy"),
        criterion: val("criterion"),
        assignee: val("assignee"),
        due: val("due"),
      });
      return;
    }
    const body: Record<string, unknown> = {
      action: step,
      expectedRevision: revision,
      reason: val("reason"),
    };
    if (step === "assigned") {
      body.assignee = val("assignee");
      body.due = val("due");
    }
    if (step === "implemented" || step === "effective") {
      const [document, rev] = val("document").split("/");
      body.document = document;
      body.documentRevision = Number(rev);
    }
    void load("/" + id + "/events", body);
  }
  const assignment = () => (
    <>
      <label>
        Action owner
        <select
          aria-label="Action owner"
          name="assignee"
          defaultValue=""
          required
        >
          <option disabled value="">
            Select a project member
          </option>
          {register?.members.map((m) => (
            <option key={m.id} value={m.id}>
              {m.name}
            </option>
          ))}
        </select>
      </label>
      <label>
        Action due date
        <input type="date" name="due" required />
      </label>
    </>
  );
  const footer = (title: string) => (
    <>
      <button disabled={busy}>{title}</button>
      <button type="button" disabled={busy} onClick={() => edit(null)}>
        Cancel
      </button>
    </>
  );
  const textField = (label: string, name: string) => (
    <label>
      {label}
      <textarea name={name} required maxLength={2000} />
    </label>
  );
  const evidence = () => (
    <label>
      Evidence revision
      <select
        aria-label="Evidence revision"
        name="document"
        required
        defaultValue=""
      >
        <option disabled value="">
          Select an issued revision
        </option>
        {register?.documents.map((d) => (
          <option key={d.id + "/" + d.revision} value={d.id + "/" + d.revision}>
            {d.name} · R{d.revision}
          </option>
        ))}
      </select>
    </label>
  );
  return (
    <section aria-label="Corrective action register" className="panel boq">
      <h2>Corrective actions</h2>
      <button disabled={busy} onClick={() => void load()}>
        Refresh actions
      </button>
      {error && <p role="alert">{error}</p>}
      {notice && <p role="status">{notice}</p>}
      {!register && !error && <p role="status">Loading actions…</p>}
      {register && (
        <>
          {register.manager &&
            (register.cases.length ? (
              <button
                disabled={busy}
                onClick={() => edit({ step: "plan", id: "", revision: 0 })}
              >
                Plan corrective action
              </button>
            ) : (
              <p>
                Open a non-conformance to record an action against its finding.
              </p>
            ))}
          {editor?.step === "plan" && (
            <form onSubmit={submit}>
              <label>
                Source case
                <select
                  aria-label="Source case"
                  name="case"
                  required
                  defaultValue=""
                >
                  <option value="" disabled>
                    Select a case
                  </option>
                  {register.cases.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.reference} · {c.finding}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Action reference
                <input name="reference" required maxLength={80} />
              </label>
              {textField("Underlying cause", "cause")}
              {textField("Corrective work", "remedy")}
              {textField("Effectiveness criterion", "criterion")}
              {assignment()}
              {footer("Save action plan")}
            </form>
          )}
          {!register.plans.length && (
            <p>No corrective actions in your register.</p>
          )}
          {register.plans.map((p) => {
            const active =
              p.status !== "effective" && p.status !== "implemented";
            const begin = (step: Step) =>
              edit({ step, id: p.id, revision: p.revision });
            const history = register.events.filter((e) => e.plan_id === p.id);
            return (
              <article aria-label={p.reference} key={p.id}>
                <h3>
                  {p.reference} · {labels[p.status]}
                </h3>
                <p>
                  {p.case_reference} · {p.finding}
                </p>
                <p>
                  <strong>Underlying cause</strong> · {p.cause}
                </p>
                <p>
                  <strong>Corrective work</strong> · {p.remedy}
                </p>
                <p>
                  <strong>Effectiveness criterion</strong> · {p.criterion}
                </p>
                <p>
                  {p.responsible_name} · Due {p.current_due}
                </p>
                <details>
                  <summary>Action history ({history.length + 1})</summary>
                  <p>
                    Planned by {p.planner} · {p.initial_owner} · Due{" "}
                    {p.initial_due}
                  </p>
                  {history.map((e) => (
                    <div key={e.revision}>
                      <p>
                        R{e.revision} · {labels[e.action]} · {e.author} ·{" "}
                        {e.recorded_at}
                      </p>
                      <p>{e.reason}</p>
                      {e.responsible_name && (
                        <p>
                          {e.responsible_name} · Due {e.due_on}
                        </p>
                      )}
                      {e.document_id && (
                        <a
                          href={
                            "/v1/projects/" +
                            project +
                            "/documents/" +
                            e.document_id +
                            "/" +
                            e.document_revision
                          }
                        >
                          Evidence · {e.document_name} R{e.document_revision}
                        </a>
                      )}
                    </div>
                  ))}
                </details>
                {active && register.manager && (
                  <button disabled={busy} onClick={() => begin("assigned")}>
                    Revise action assignment
                  </button>
                )}
                {active &&
                  p.mine &&
                  (register.documents.length ? (
                    <button
                      disabled={busy}
                      onClick={() => begin("implemented")}
                    >
                      Record implementation
                    </button>
                  ) : (
                    <p>
                      An issued project document is required to record
                      implementation.
                    </p>
                  ))}
                {p.can_review && (
                  <>
                    <button disabled={busy} onClick={() => begin("returned")}>
                      Return for rework
                    </button>
                    <button disabled={busy} onClick={() => begin("effective")}>
                      Verify effectiveness
                    </button>
                  </>
                )}
                {editor?.id === p.id && (
                  <form key={editor.step} onSubmit={submit}>
                    {editor.step === "assigned" && assignment()}
                    {textField(
                      editor.step === "implemented"
                        ? "Work performed"
                        : editor.step === "effective"
                          ? "Effectiveness finding"
                          : editor.step === "returned"
                            ? "Reason for rework"
                            : "Assignment reason",
                      "reason",
                    )}
                    {(editor.step === "implemented" ||
                      editor.step === "effective") &&
                      evidence()}
                    {footer("Save action decision")}
                  </form>
                )}
              </article>
            );
          })}
        </>
      )}
    </section>
  );
}
