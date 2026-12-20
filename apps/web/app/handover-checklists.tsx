"use client";
import { NextStep } from "./components/next-step";
import { useEffect, useState, useRef, type FormEvent } from "react";
import type { Request } from "./rfqs";
import { select } from "./site-form";
type Option = { id: string; name: string };
type List = {
  id: string;
  reference: string;
  title: string;
  due_on: string;
  items: string[];
  package: string;
  issuer: string;
  closed_at: string | null;
  closure_reason: string | null;
  closed_by: string | null;
};
type Action = "submitted" | "verified" | "returned" | "reopened";
type Event = {
  checklist_id: string;
  item_number: number;
  revision: number;
  action: Action;
  reason: string;
  actor: string;
  author: string;
  recorded_at: string;
  document_id: string | null;
  document_revision: number | null;
  document_name: string | null;
  superseded: boolean;
};
type Register = {
  manager: boolean;
  viewer: string;
  lists: List[];
  events: Event[];
  documents: (Option & { revision: number })[];
};
type Editor =
  | { kind: "issue" }
  | { kind: "close"; list: string }
  | { kind: Action; list: string; item: number; revision: number };
const labels: Record<Action, string> = {
  submitted: "Awaiting independent review",
  verified: "Verified",
  returned: "Returned",
  reopened: "Reopened",
};
export default function HandoverChecklists({
  project,
  packages,
  request,
}: {
  project: string;
  packages: Option[];
  request: Request;
}) {
  const base = "/v1/projects/" + project,
    url = base + "/handover-checklists";
  const [data, setData] = useState<Register | null>(null),
    [editor, edit] = useState<Editor | null>(null),
    [error, fail] = useState(""),
    [notice, say] = useState("");
  const [busy, setBusy] = useState(false),
    [refresh, reload] = useState(0);
  const retry = useRef<{ key: string; operation: string } | null>(null);
  useEffect(() => {
    let live = true;
    setData(null);
    edit(null);
    fail("");
    request<Register>(url)
      .then((r) => {
        if (live) setData(r);
      })
      .catch((e) => {
        if (live) fail(e.message);
      });
    return () => {
      live = false;
    };
  }, [url, refresh, request]);
  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!editor || busy) return;
    const form = new FormData(e.currentTarget),
      val = (k: string) => String(form.get(k) ?? "").trim();
    let path = url,
      body: Record<string, unknown>;
    if (editor.kind === "issue")
      body = {
        reference: val("reference"),
        title: val("title"),
        due: val("due"),
        package: val("package"),
        items: val("items")
          .split(/\r?\n/)
          .map((i) => i.trim())
          .filter(Boolean),
      };
    else if (editor.kind === "close") {
      path += "/" + editor.list + "/close";
      body = { reason: val("reason") };
    } else {
      path += "/" + editor.list + "/items";
      body = {
        action: editor.kind,
        item: editor.item,
        expectedRevision: editor.revision,
        reason: val("reason"),
      };
      if (editor.kind === "submitted") {
        const [doc, rev] = val("document").split("/");
        body.document = doc;
        body.documentRevision = Number(rev);
      }
    }
    const key = JSON.stringify([path, body]);
    if (retry.current?.key !== key)
      retry.current = { key, operation: crypto.randomUUID() };
    setBusy(true);
    fail("");
    say("");
    try {
      await request(path, { ...body, operation: retry.current.operation });
      retry.current = null;
      edit(null);
      say("Checklist record saved.");
      reload((n) => n + 1);
    } catch (e) {
      if ([401, 403, 404].includes((e as { status?: number }).status ?? 0)) {
        setData(null);
        edit(null);
      }
      fail((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const activeList =
    editor && "list" in editor
      ? data?.lists.find((l) => l.id === editor.list)
      : null;
  return (
    <section className="panel boq" aria-label="Package completion register">
      <h2>Package completion checklists</h2>
      <button
        disabled={busy}
        onClick={() => {
          say("");
          reload((n) => n + 1);
        }}
      >
        Refresh checklists
      </button>
      {error && <p role="alert">{error}</p>}
      {notice && <p role="status">{notice}</p>}
      {!data && !error && <p role="status">Loading completion checklists…</p>}
      {data?.manager &&
        !editor &&
        (packages.length ? (
          <button onClick={() => edit({ kind: "issue" })}>
            New completion checklist
          </button>
        ) : (
          <p>
            Create a work package in Project setup to issue a checklist.{" "}
            <NextStep to="Project setup" />
          </p>
        ))}
      {data && editor && (
        <form onSubmit={save}>
          <fieldset disabled={busy}>
            <legend>
              {editor.kind === "issue"
                ? "Issue a completion checklist"
                : activeList?.reference +
                  " · " +
                  ("item" in editor
                    ? activeList?.items[editor.item - 1]
                    : "Close checklist")}
            </legend>
            {editor.kind === "issue" ? (
              <>
                <label>
                  Checklist reference
                  <input name="reference" required maxLength={80} />
                </label>
                <label>
                  Checklist title
                  <input name="title" required maxLength={160} />
                </label>
                {select("Completion work package", "package", packages)}
                <label>
                  Completion due date
                  <input name="due" type="date" required />
                </label>
                <label>
                  Completion checks, one per line
                  <textarea name="items" required rows={5} />
                </label>
              </>
            ) : (
              <>
                {editor.kind === "submitted" &&
                  select(
                    "Completion evidence",
                    "document",
                    data.documents.map((d) => ({
                      id: d.id + "/" + d.revision,
                      name: d.name + " · R" + d.revision,
                    })),
                  )}
                <label>
                  Record reason
                  <textarea name="reason" required maxLength={2000} />
                </label>
              </>
            )}
            <button>
              {editor.kind === "issue"
                ? "Issue completion checklist"
                : editor.kind === "close"
                  ? "Confirm checklist closure"
                  : editor.kind === "submitted"
                    ? "Submit item evidence"
                    : editor.kind === "verified"
                      ? "Confirm item verification"
                      : editor.kind === "returned"
                        ? "Confirm item return"
                        : "Confirm item reopening"}
            </button>
            <button type="button" onClick={() => edit(null)}>
              Cancel
            </button>
          </fieldset>
        </form>
      )}
      {data && !data.lists.length && (
        <p>No completion checklists have been issued.</p>
      )}
      {data?.lists.map((l) => {
        const events = data.events.filter((e) => e.checklist_id === l.id);
        const items = l.items.map((title, i) => {
          const history = events.filter((e) => e.item_number === i + 1);
          return {
            title,
            number: i + 1,
            history,
            last: history[0],
            source: history.find((e) => e.action === "submitted"),
          };
        });
        const verified = items.filter(
          (i) => i.last?.action === "verified",
        ).length;
        const canClose =
          verified === items.length &&
          items.every((i) => i.source && !i.source.superseded);
        return (
          <article key={l.id} aria-label={"Checklist " + l.reference}>
            <h3>
              {l.reference} · {l.title}
            </h3>
            <p>
              {l.package} · Due {l.due_on} · Issued by {l.issuer}
            </p>
            <p>
              {l.closed_at ? "Closed" : "Open"} · {verified} of {items.length}{" "}
              verified
            </p>
            {l.closed_at && (
              <p>
                Closed by {l.closed_by} ·{" "}
                {new Date(l.closed_at).toLocaleString()} · {l.closure_reason}
              </p>
            )}
            {items.map((i) => {
              const launch = (kind: Action) =>
                edit({
                  kind,
                  list: l.id,
                  item: i.number,
                  revision: i.last?.revision ?? 0,
                });
              return (
                <section key={i.number} aria-label={i.title}>
                  <h4>{i.title}</h4>
                  <p>{i.last ? labels[i.last.action] : "Evidence required"}</p>
                  {i.source?.superseded && (
                    <p>
                      {l.closed_at
                        ? "A newer source revision was issued."
                        : "Evidence superseded. Submit the current revision before closure."}
                    </p>
                  )}
                  {!editor && !l.closed_at && (
                    <>
                      {(!i.last ||
                        ["returned", "reopened"].includes(i.last.action)) &&
                        (data.documents.length ? (
                          <button onClick={() => launch("submitted")}>
                            Attach evidence
                          </button>
                        ) : (
                          <p>
                            Issue a project-team document to supply evidence.
                          </p>
                        ))}
                      {i.last?.action === "submitted" &&
                        data.manager &&
                        i.last.actor !== data.viewer && (
                          <>
                            <button
                              disabled={i.last.superseded}
                              onClick={() => launch("verified")}
                            >
                              Verify item
                            </button>
                            <button onClick={() => launch("returned")}>
                              Return item
                            </button>
                          </>
                        )}
                      {i.last?.action === "verified" && data.manager && (
                        <button onClick={() => launch("reopened")}>
                          Reopen item
                        </button>
                      )}
                    </>
                  )}
                  {!!i.history.length && (
                    <details>
                      <summary>Item history ({i.history.length})</summary>
                      {i.history.map((e) => (
                        <p key={e.revision}>
                          {labels[e.action]} · {e.author} ·{" "}
                          {new Date(e.recorded_at).toLocaleString()} ·{" "}
                          {e.reason}{" "}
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
                              {e.document_name} · R{e.document_revision}
                            </a>
                          )}
                        </p>
                      ))}
                    </details>
                  )}
                </section>
              );
            })}
            {data.manager && !l.closed_at && !editor && (
              <button
                disabled={!canClose}
                onClick={() => edit({ kind: "close", list: l.id })}
              >
                Close checklist
              </button>
            )}
          </article>
        );
      })}
    </section>
  );
}
