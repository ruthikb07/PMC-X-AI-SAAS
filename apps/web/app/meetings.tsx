"use client";
import { useEffect, useRef, useState, type FormEvent } from "react";
import type {
  MeetingRegister,
  MeetingEvent,
} from "../../../packages/contracts/meetings";
import type { Request } from "./rfqs";
import { select } from "./site-form";
type Action = MeetingRegister["actions"][number];
type Editor = { kind: "issue" } | { kind: MeetingEvent; action: Action };
const verbs: Record<MeetingEvent, string> = {
  update: "Record progress",
  complete: "Complete action",
  reopen: "Reopen action",
  reassign: "Change assignment",
};
const history: Record<MeetingEvent, string> = {
  update: "Progress recorded",
  complete: "Completed",
  reopen: "Reopened",
  reassign: "Assignment changed",
};

export default function Meetings({
  project,
  request,
}: {
  project: string;
  request: Request;
}) {
  const url = "/v1/projects/" + project + "/meetings";
  const [data, setData] = useState<MeetingRegister | null>(null),
    [editor, edit] = useState<Editor | null>(null),
    [rows, setRows] = useState<string[]>([]),
    [busy, setBusy] = useState(false),
    [message, say] = useState(""),
    [error, fail] = useState("");
  const saving = useRef(false),
    retry = useRef<{ key: string; operation: string } | null>(null);
  useEffect(() => {
    let live = true;
    request<MeetingRegister>(url)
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
  async function refresh() {
    try {
      setData(await request<MeetingRegister>(url));
      fail("");
    } catch (e) {
      setData(null);
      fail((e as Error).message);
    }
  }
  function open(next: Editor | null) {
    edit(next);
    setRows([]);
    retry.current = null;
    fail("");
    say("");
  }
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!editor || saving.current) return;
    const f = new FormData(e.currentTarget),
      val = (key: string) => String(f.get(key) ?? "").trim();
    let body: Record<string, unknown>,
      endpoint = url;
    if (editor.kind === "issue") {
      const attendees = f.getAll("attendee").map(String);
      if (!attendees.length) {
        fail("Choose at least one attendee.");
        return;
      }
      body = {
        reference: val("reference"),
        title: val("title"),
        heldOn: val("date"),
        minutes: val("minutes"),
        decisions: val("decisions")
          .split(/\r?\n/)
          .map((s) => s.trim())
          .filter(Boolean),
        attendees,
        actions: rows.map((id) => ({
          description: val("description-" + id),
          owner: val("owner-" + id),
          due: val("due-" + id),
        })),
      };
    } else {
      endpoint += "/actions/" + editor.action.id + "/events";
      body = {
        expectedRevision: editor.action.revision,
        kind: editor.kind,
        note: val("note"),
      };
      if (editor.kind === "reassign")
        Object.assign(body, { owner: val("owner"), due: val("due") });
    }
    saving.current = true;
    setBusy(true);
    fail("");
    say("");
    try {
      const key = JSON.stringify([endpoint, body]);
      if (key !== retry.current?.key)
        retry.current = { key, operation: crypto.randomUUID() };
      await request(endpoint, { ...body, operation: retry.current.operation });
      open(null);
      say(
        editor.kind === "issue" ? "Minutes issued." : "Action history updated.",
      );
      await refresh();
    } catch (e) {
      fail((e as Error).message);
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }
  return (
    <section
      className="panel boq safety-register"
      aria-label="Project meeting minutes"
    >
      <h2>Meeting minutes</h2>
      <button disabled={busy || !!editor} onClick={() => void refresh()}>
        Refresh meetings
      </button>
      {error && <p role="alert">{error}</p>}
      {message && <p role="status">{message}</p>}
      {!data && !error && <p role="status">Loading minutes…</p>}
      {data && (
        <>
          {data.manager && !editor && (
            <button onClick={() => open({ kind: "issue" })}>
              New meeting minutes
            </button>
          )}
          {editor && (
            <form onSubmit={submit}>
              <h3>
                {editor.kind === "issue"
                  ? "Issue meeting minutes"
                  : verbs[editor.kind] + " · " + editor.action.description}
              </h3>
              {editor.kind === "issue" ? (
                <>
                  <label>
                    Meeting reference
                    <input name="reference" required maxLength={80} />
                  </label>
                  <label>
                    Meeting title
                    <input name="title" required maxLength={160} />
                  </label>
                  <label>
                    Meeting date
                    <input type="date" name="date" required />
                  </label>
                  <fieldset className="submittal-files">
                    <legend>Attendees</legend>
                    {data.members.map((m) => (
                      <label key={m.id}>
                        <input type="checkbox" name="attendee" value={m.id} />
                        {m.name}
                      </label>
                    ))}
                  </fieldset>
                  <label>
                    Discussion minutes
                    <textarea name="minutes" required maxLength={12000} />
                  </label>
                  <label>
                    Decisions (one per line)
                    <textarea name="decisions" />
                  </label>
                  {rows.map((id, index) => (
                    <fieldset key={id}>
                      <legend>Action {index + 1}</legend>
                      <label>
                        Action description
                        <textarea
                          name={"description-" + id}
                          maxLength={2000}
                          required
                        />
                      </label>
                      {select("Action owner", "owner-" + id, data.members)}
                      <label>
                        Action due date
                        <input type="date" name={"due-" + id} required />
                      </label>
                      <button
                        type="button"
                        onClick={() =>
                          setRows((items) => items.filter((i) => i !== id))
                        }
                      >
                        Remove action
                      </button>
                    </fieldset>
                  ))}
                  <button
                    type="button"
                    disabled={rows.length >= 100}
                    onClick={() =>
                      setRows((items) => [...items, crypto.randomUUID()])
                    }
                  >
                    Add action
                  </button>
                </>
              ) : (
                <>
                  {editor.kind === "reassign" && (
                    <>
                      {select("Assigned owner", "owner", data.members)}
                      <label>
                        Revised due date
                        <input
                          type="date"
                          name="due"
                          required
                          defaultValue={editor.action.due}
                        />
                      </label>
                    </>
                  )}
                  <label>
                    Follow-up note
                    <textarea name="note" required maxLength={2000} />
                  </label>
                </>
              )}
              <button disabled={busy}>
                {editor.kind === "issue" ? "Issue minutes" : "Save follow-up"}
              </button>
              <button type="button" disabled={busy} onClick={() => open(null)}>
                Cancel
              </button>
            </form>
          )}
          {!data.meetings.length && (
            <p>No minutes have been issued in this project.</p>
          )}
          {data.meetings.map((m) => (
            <article
              key={m.id}
              className="safety-entry"
              aria-label={"Meeting " + m.reference}
            >
              <h3>
                {m.reference} · {m.title}
              </h3>
              <p>
                Held {m.held_on} · Issued by {m.issuer} on{" "}
                {new Date(m.issued_at).toLocaleString()}
              </p>
              <p>
                Attendees ·{" "}
                {data.attendees
                  .filter((a) => a.meeting_id === m.id)
                  .map((a) => a.name)
                  .join(", ")}
              </p>
              <p style={{ whiteSpace: "pre-wrap" }}>{m.minutes}</p>
              {m.decisions.length > 0 && (
                <>
                  <h4>Decisions</h4>
                  <ol>
                    {m.decisions.map((d, i) => (
                      <li key={i}>{d}</li>
                    ))}
                  </ol>
                </>
              )}
              {data.actions
                .filter((a) => a.meeting_id === m.id)
                .map((a) => (
                  <section key={a.id} aria-label={"Action " + a.position}>
                    <h4>
                      Action {a.position} · {a.description}
                    </h4>
                    <p>
                      {a.closed ? "Completed" : "Open"} · {a.owner_name} · Due{" "}
                      {a.due}
                    </p>
                    <details>
                      <summary>Issued assignment and follow-up history</summary>
                      <p>
                        Issued to {a.original_name} · Due {a.original_due}
                      </p>
                      <ol>
                        {data.events
                          .filter((e) => e.action_id === a.id)
                          .map((e) => (
                            <li key={e.revision}>
                              <strong>{history[e.kind]}</strong> ·{" "}
                              {e.actor_name} ·{" "}
                              {new Date(e.recorded_at).toLocaleString()}
                              <p>{e.note}</p>
                              {e.kind === "reassign" && (
                                <p>
                                  Assigned to {e.owner_name} · Due {e.due}
                                </p>
                              )}
                            </li>
                          ))}
                      </ol>
                    </details>
                    {!editor && (
                      <div className="record-actions">
                        {(!a.closed && a.owner === data.viewer
                          ? (["update", "complete"] as const)
                          : []
                        ).map((kind) => (
                          <button
                            key={kind}
                            onClick={() => open({ kind, action: a })}
                          >
                            {verbs[kind]}
                          </button>
                        ))}
                        {data.manager && (
                          <button
                            onClick={() =>
                              open({
                                kind: a.closed ? "reopen" : "reassign",
                                action: a,
                              })
                            }
                          >
                            {verbs[a.closed ? "reopen" : "reassign"]}
                          </button>
                        )}
                      </div>
                    )}
                  </section>
                ))}
            </article>
          ))}
        </>
      )}
    </section>
  );
}
