"use client";
import { useEffect, useRef, useState, type FormEvent } from "react";
import type {
  CaseRegister,
  CaseRecord,
} from "../../../packages/contracts/nonconformances";
import type { Request } from "./rfqs";
const status = {
  opened: "Open",
  assigned: "Assigned",
  submitted: "Awaiting review",
  returned: "Returned",
  closed: "Closed",
};
function fields(e: FormEvent<HTMLFormElement>) {
  e.preventDefault();
  const f = new FormData(e.currentTarget);
  return (k: string) => String(f.get(k) ?? "").trim();
}

export default function Nonconformances({
  project,
  request,
  initialDefect,
}: {
  project: string;
  request: Request;
  initialDefect?: string;
}) {
  const base = "/v1/projects/" + project,
    url = base + "/nonconformances";
  const [data, setData] = useState<CaseRegister | null>(null),
    [form, setForm] = useState(""),
    [busy, setBusy] = useState(false),
    [notice, setNotice] = useState(""),
    [error, setError] = useState("");
  const pending = useRef<{ key: string; operation: string } | null>(null);
  useEffect(() => {
    let live = true;
    request<CaseRegister>(url)
      .then((d) => {
        if (!live) return;
        setData(d);
        if (initialDefect) {
          if (
            d.sources.some(
              (s) => s.kind === "defect" && s.source_id === initialDefect,
            )
          )
            setForm("open");
          else setNotice("This defect is no longer available for a new case.");
        }
      })
      .catch((e) => {
        if (live) setError(e.message);
      });
    return () => {
      live = false;
    };
  }, [request, url, initialDefect]);
  async function run(path?: string, body?: Record<string, unknown>) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      if (body) {
        const key = JSON.stringify([path, body]);
        if (pending.current?.key !== key)
          pending.current = { key, operation: crypto.randomUUID() };
        await request(url + path, {
          ...body,
          operation: pending.current.operation,
        });
      }
      setData(await request<CaseRegister>(url));
      setForm("");
      pending.current = null;
      setNotice(body ? "Case record saved." : "Register refreshed.");
    } catch (e) {
      if ([401, 403, 404].includes((e as { status?: number }).status ?? 0)) {
        setData(null);
        setForm("");
      }
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  function assignFields() {
    return (
      <>
        <label>
          Responsible person
          <select name="assignee" required defaultValue="">
            <option value="" disabled>
              Select a project member
            </option>
            {data?.members.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          Target date
          <input type="date" name="due" required />
        </label>
      </>
    );
  }
  function cancel() {
    return (
      <button type="button" disabled={busy} onClick={() => setForm("")}>
        Cancel
      </button>
    );
  }
  function transition(
    e: FormEvent<HTMLFormElement>,
    c: CaseRecord,
    action: string,
  ) {
    const f = fields(e),
      body: Record<string, unknown> = {
        expectedRevision: c.revision,
        action,
        reason: f("reason"),
      };
    if (action === "assigned") {
      body.assignee = f("assignee");
      body.due = f("due");
    }
    if (action === "submitted") {
      const [document, rev] = f("report").split("/");
      body.document = document;
      body.documentRevision = Number(rev);
    }
    if (action === "review") body.action = f("decision");
    void run("/" + c.id + "/events", body);
  }
  return (
    <section aria-label="Non-conformance register" className="panel boq">
      <h2>Non-conformances</h2>
      <button disabled={busy} onClick={() => void run()}>
        Refresh cases
      </button>
      {error && <p role="alert">{error}</p>}
      {notice && <p role="status">{notice}</p>}
      {!data && !error && <p role="status">Loading cases…</p>}
      {data && (
        <>
          {data.manager &&
            (data.sources.length ? (
              <button disabled={busy} onClick={() => setForm("open")}>
                Open non-conformance
              </button>
            ) : (
              <p>No unassigned failed findings are available for a new case.</p>
            ))}
          {form === "open" && (
            <form
              onSubmit={(e) => {
                const f = fields(e),
                  [kind, id, item] = f("source").split("/");
                void run("", {
                  source:
                    kind === "inspection"
                      ? { kind, id, item: Number(item) }
                      : { kind, id },
                  reference: f("reference"),
                  description: f("description"),
                  assignee: f("assignee"),
                  due: f("due"),
                });
              }}
            >
              <label>
                Original failed finding
                <select
                  name="source"
                  required
                  defaultValue={
                    initialDefect ? "defect/" + initialDefect + "/0" : ""
                  }
                >
                  <option value="" disabled>
                    Select a finding
                  </option>
                  {data.sources.map((s) => {
                    const key = [s.kind, s.source_id, s.item].join("/");
                    return (
                      <option key={key} value={key}>
                        {s.label} · {s.observed_on} · {s.finding}
                      </option>
                    );
                  })}
                </select>
              </label>
              <label>
                Case reference
                <input name="reference" maxLength={80} required />
              </label>
              <label>
                Non-conformance description
                <textarea name="description" maxLength={2000} required />
              </label>
              {assignFields()}
              <button disabled={busy}>Save new case</button>
              {cancel()}
            </form>
          )}
          {!data.records.length && <p>No non-conformances in your register.</p>}
          {data.records.map((c) => (
            <article key={c.id} aria-label={c.reference}>
              <h3>
                {c.reference} · {status[c.status]}
              </h3>
              <p>{c.description}</p>
              <p>
                <strong>{c.label}</strong> · {c.observed_on}
              </p>
              <p>{c.finding}</p>
              {c.source_path && (
                <a href={base + c.source_path} target="_blank" rel="noreferrer">
                  Original finding evidence
                </a>
              )}
              <p>
                Responsible: {c.responsible_name} · Target {c.current_due}
              </p>
              <details>
                <summary>
                  Case history (
                  {1 + data.events.filter((e) => e.case_id === c.id).length})
                </summary>
                <p>
                  Opened by {c.author} · Assigned to {c.initial_responsible} ·
                  Target {c.initial_due}
                </p>
                {data.events
                  .filter((e) => e.case_id === c.id)
                  .map((e) => (
                    <div key={e.revision}>
                      <h4>
                        {e.revision} · {status[e.action]}
                      </h4>
                      <p>
                        {e.author} · {new Date(e.recorded_at).toLocaleString()}{" "}
                        · {e.reason}
                      </p>
                      {e.responsible_name && (
                        <p>
                          Assigned to {e.responsible_name} · Target {e.due_on}
                        </p>
                      )}
                      {e.document_id && (
                        <a
                          href={
                            base +
                            "/documents/" +
                            e.document_id +
                            "/" +
                            e.document_revision
                          }
                          target="_blank"
                          rel="noreferrer"
                        >
                          Disposition evidence · {e.document_name} R
                          {e.document_revision}
                        </a>
                      )}
                    </div>
                  ))}
              </details>
              {c.status !== "closed" && c.status !== "submitted" && (
                <>
                  {data.manager && (
                    <button
                      disabled={busy}
                      onClick={() => setForm(c.id + "assign")}
                    >
                      Change assignment
                    </button>
                  )}
                  {c.mine &&
                    (data.documents.length ? (
                      <button
                        disabled={busy}
                        onClick={() => setForm(c.id + "submit")}
                      >
                        Propose disposition
                      </button>
                    ) : (
                      <p>
                        A manager must issue the supporting record in Drawings
                        before disposition.
                      </p>
                    ))}
                </>
              )}
              {form === c.id + "assign" && (
                <form onSubmit={(e) => transition(e, c, "assigned")}>
                  {assignFields()}
                  <label>
                    Assignment reason
                    <input name="reason" maxLength={2000} required />
                  </label>
                  <button disabled={busy}>Save assignment</button>
                  {cancel()}
                </form>
              )}
              {form === c.id + "submit" && (
                <form onSubmit={(e) => transition(e, c, "submitted")}>
                  <label>
                    Disposition and work performed
                    <textarea name="reason" maxLength={2000} required />
                  </label>
                  <label>
                    Supporting record
                    <select name="report" required defaultValue="">
                      <option disabled value="">
                        Select an issued revision
                      </option>
                      {data.documents.map((d) => (
                        <option
                          key={d.id + d.revision}
                          value={d.id + "/" + d.revision}
                        >
                          {d.name} · R{d.revision}
                        </option>
                      ))}
                    </select>
                  </label>
                  <button disabled={busy}>Submit disposition</button>
                  {cancel()}
                </form>
              )}
              {c.can_review && (
                <form onSubmit={(e) => transition(e, c, "review")}>
                  <label>
                    Disposition review
                    <select name="decision" defaultValue="" required>
                      <option disabled value="">
                        Select decision
                      </option>
                      <option value="returned">Return for further work</option>
                      <option value="closed">Close non-conformance</option>
                    </select>
                  </label>
                  <label>
                    Review reason
                    <textarea name="reason" maxLength={2000} required />
                  </label>
                  <button disabled={busy}>Record disposition review</button>
                </form>
              )}
            </article>
          ))}
        </>
      )}
    </section>
  );
}
