"use client";
import { useEffect, useRef, useState, type FormEvent } from "react";
import type {
  InformationRegister,
  InformationAction,
} from "../../../packages/contracts/information-requests";
import type { Request } from "./rfqs";
import { select } from "./site-form";
type Editor =
  | { kind: "new"; source?: string }
  | {
      kind: InformationAction;
      id: string;
      revision: number;
      reference: string;
    };
const labels = {
  new: "Open RFI",
  reassigned: "Reassign RFI",
  answered: "Submit answer",
  returned: "Return answer",
  closed: "Close RFI",
};
const statuses: Record<string, string> = {
  open: "Awaiting answer",
  reassigned: "Reassigned",
  answered: "Answer submitted",
  returned: "Returned for clarification",
  closed: "Closed",
};
const impacts: Record<string, string> = {
  unknown: "Unknown",
  none_reported: "None reported",
  possible: "Possible",
};
export default function InformationRequests({
  project,
  request,
  initialSource,
}: {
  project: string;
  request: Request;
  initialSource?: string;
}) {
  const base = "/v1/projects/" + project,
    url = base + "/rfis";
  const [data, setData] = useState<InformationRegister | null>(null),
    [editor, edit] = useState<Editor | null>(null),
    [error, fail] = useState(""),
    [message, say] = useState(""),
    [busy, setBusy] = useState(false);
  const retry = useRef<{ key: string; operation: string } | null>(null),
    saving = useRef(false);
  const [pendingSource, setPendingSource] = useState(initialSource);
  const ready =
    data &&
    data.locations.length > 0 &&
    data.packages.length > 0 &&
    data.members.length > 1;
  const available = data?.documents.some(
    (d) => d.id + "/" + d.revision === pendingSource,
  );
  useEffect(() => {
    if (pendingSource && available && ready && !editor) {
      edit({ kind: "new", source: pendingSource });
      setPendingSource(undefined);
    }
  }, [pendingSource, available, ready, editor]);
  useEffect(() => {
    let live = true;
    request<InformationRegister>(url)
      .then((d) => {
        if (live) setData(d);
      })
      .catch((e) => {
        if (live) fail(e.message);
      });
    return () => {
      live = false;
    };
  }, [url, request]);
  function open(value: Editor | null) {
    if (initialSource) {
      const current = new URL(window.location.href);
      current.searchParams.delete("source");
      window.history.replaceState(null, "", current);
      setPendingSource(undefined);
    }
    edit(value);
    retry.current = null;
    fail("");
    say("");
  }
  async function load() {
    try {
      setData(await request<InformationRegister>(url));
      fail("");
    } catch (e) {
      setData(null);
      fail((e as Error).message);
    }
  }
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!editor || saving.current) return;
    const f = new FormData(e.currentTarget),
      v = (k: string) => String(f.get(k) ?? "").trim(),
      attach = (k: string) => {
        const value = v(k);
        if (!value) return undefined;
        const [document, revision] = value.split("/");
        return { document, revision: Number(revision) };
      };
    let endpoint = url,
      body: Record<string, unknown>;
    if (editor.kind === "new")
      body = {
        reference: v("reference"),
        subject: v("subject"),
        question: v("question"),
        location: v("location"),
        package: v("package"),
        respondent: v("respondent"),
        responseDue: v("due"),
        source: attach("source"),
        costImpact: v("cost"),
        scheduleImpact: v("schedule"),
      };
    else {
      endpoint += "/" + editor.id + "/events";
      body = { action: editor.kind, expectedRevision: editor.revision };
      if (editor.kind === "answered")
        Object.assign(body, { answer: v("note"), evidence: attach("source") });
      else body.reason = v("note");
      if (editor.kind === "reassigned")
        Object.assign(body, {
          respondent: v("respondent"),
          responseDue: v("due"),
        });
    }
    saving.current = true;
    setBusy(true);
    fail("");
    say("");
    try {
      const key = JSON.stringify([endpoint, body]);
      if (retry.current?.key !== key)
        retry.current = { key, operation: crypto.randomUUID() };
      await request(endpoint, { ...body, operation: retry.current.operation });
      open(null);
      say("RFI recorded.");
      await load();
    } catch (err) {
      fail((err as Error).message);
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }
  const link = (doc: string, revision: number, name: string) => (
    <a
      href={base + "/documents/" + doc + "/" + revision}
      target="_blank"
      rel="noreferrer"
    >
      {name} · R{revision}
    </a>
  );
  const impactOptions = Object.entries(impacts).map(([id, name]) => ({
    id,
    name,
  }));
  const docSelect = (label: string) => (
    <label>
      {label}
      <select
        aria-label={label}
        name="source"
        defaultValue={editor?.kind === "new" ? (editor.source ?? "") : ""}
      >
        <option value="">No document attached</option>
        {data?.documents.map((d) => (
          <option value={d.id + "/" + d.revision} key={d.id}>
            {d.name} · R{d.revision}
          </option>
        ))}
      </select>
    </label>
  );
  function action(
    kind: InformationAction,
    r: InformationRegister["records"][number],
  ) {
    return (
      <button
        disabled={!!editor || busy}
        onClick={() =>
          open({ kind, id: r.id, revision: r.revision, reference: r.reference })
        }
      >
        {labels[kind]}
      </button>
    );
  }
  return (
    <section className="panel boq safety-register" aria-label="RFI register">
      <h2>Requests for information</h2>
      <button disabled={!!editor || busy} onClick={() => void load()}>
        Refresh RFIs
      </button>
      {error && <p role="alert">{error}</p>}
      {message && <p role="status">{message}</p>}
      {!data && !error && <p role="status">Loading RFIs…</p>}
      {data && (
        <>
          {pendingSource && !available && (
            <p role="alert">
              This revision is no longer available for a new RFI. Check the
              current drawing and your access before continuing.
            </p>
          )}
          {!editor &&
            (ready ? (
              <button onClick={() => open({ kind: "new" })}>Open RFI</button>
            ) : (
              <p>
                Add a location, work package and another project member to open
                an RFI.
              </p>
            ))}
          {editor && (
            <form onSubmit={submit}>
              <h3>
                {labels[editor.kind]}
                {editor.kind !== "new" && " · " + editor.reference}
              </h3>
              {editor.kind === "new" && (
                <>
                  <label>
                    RFI reference
                    <input name="reference" required maxLength={80} />
                  </label>
                  <label>
                    Subject
                    <input name="subject" maxLength={160} required />
                  </label>
                  <label>
                    Field question
                    <textarea name="question" required maxLength={4000} />
                  </label>
                  {select("RFI location", "location", data.locations)}
                  {select("RFI work package", "package", data.packages)}
                  {docSelect("Referenced drawing or document")}
                  {select("Reported cost impact", "cost", impactOptions)}
                  {select(
                    "Reported schedule impact",
                    "schedule",
                    impactOptions,
                  )}
                </>
              )}
              {(editor.kind === "new" || editor.kind === "reassigned") && (
                <>
                  {select(
                    "Respondent",
                    "respondent",
                    data.members.filter((m) =>
                      editor.kind === "new"
                        ? m.id !== data.viewer
                        : m.id !==
                          data.records.find((r) => r.id === editor.id)
                            ?.requester_id,
                    ),
                  )}
                  <label>
                    Response due
                    <input type="date" required name="due" />
                  </label>
                </>
              )}
              {editor.kind !== "new" && (
                <label>
                  {editor.kind === "answered"
                    ? "Clarification answer"
                    : "Decision reason"}
                  <textarea name="note" required maxLength={4000} />
                </label>
              )}
              {editor.kind === "answered" && docSelect("Answer evidence")}
              <button disabled={busy}>Save RFI record</button>
              <button type="button" disabled={busy} onClick={() => open(null)}>
                Cancel
              </button>
            </form>
          )}
          {!data.records.length && <p>No RFIs are visible in this project.</p>}
          {data.records.map((r) => (
            <article
              className="safety-entry"
              aria-label={"RFI " + r.reference}
              key={r.id}
            >
              <h3>
                {r.reference} · {r.subject}
              </h3>
              <strong>{statuses[r.status]}</strong>
              <p>{r.question}</p>
              <p>
                {r.location} · {r.work_package}
              </p>
              <p>Requester · {r.requester}</p>
              <p>
                Respondent · {r.respondent} · Due {r.due_on}
              </p>
              <p>
                Reported impact · Cost {impacts[r.cost_impact]} · Schedule{" "}
                {impacts[r.schedule_impact]}
              </p>
              {r.document_id &&
                link(r.document_id, r.document_revision!, r.document_name!)}
              <div className="record-actions">
                {r.can_assign && action("reassigned", r)}
                {r.can_answer && action("answered", r)}
                {r.can_review && (
                  <>
                    {action("returned", r)}
                    {action("closed", r)}
                  </>
                )}
              </div>
              <details>
                <summary>RFI history ({r.revision + 1})</summary>
                <div className="safety-event">
                  <p>
                    Opened · {r.requester} ·{" "}
                    {new Date(r.recorded_at).toLocaleString()}
                  </p>
                  <p>
                    Assigned to {r.original_respondent} · Due {r.original_due}
                  </p>
                </div>
                {data.events
                  .filter((e) => e.request_id === r.id)
                  .map((e) => (
                    <div className="safety-event" key={e.revision}>
                      <p>
                        R{e.revision} · {statuses[e.action]} · {e.author} ·{" "}
                        {new Date(e.recorded_at).toLocaleString()}
                      </p>
                      <p>{e.note}</p>
                      {e.respondent && (
                        <p>
                          {e.respondent} · Due {e.response_due}
                        </p>
                      )}
                      {e.document_id &&
                        link(
                          e.document_id,
                          e.document_revision!,
                          e.document_name!,
                        )}
                    </div>
                  ))}
              </details>
            </article>
          ))}
        </>
      )}
    </section>
  );
}
