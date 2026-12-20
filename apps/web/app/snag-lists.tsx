"use client";
import { NextStep } from "./components/next-step";
import { useEffect, useRef, useState, type FormEvent } from "react";
import type {
  SnagRegister,
  SnagStatus,
} from "../../../packages/contracts/snag-lists";
import { fieldDay } from "../../../packages/contracts/field-day";
import type { Request } from "./rfqs";

const status: Record<SnagStatus, string> = {
  open: "Open",
  assigned: "Reassigned",
  repaired: "Awaiting verification",
  returned: "Returned for repair",
  verified: "Verified",
};
type Editor =
  | { kind: "list"; day: ReturnType<typeof fieldDay> }
  | { kind: "add" | "close"; list: string; count: number }
  | {
      kind: "assigned" | "repaired" | "returned" | "verified";
      item: string;
      revision: number;
    };

export default function SnagLists({
  project,
  request,
}: {
  project: string;
  request: Request;
}) {
  const base = "/v1/projects/" + project,
    url = base + "/snag-lists";
  const [data, setData] = useState<SnagRegister | null>(null),
    [editor, edit] = useState<Editor | null>(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [notice, setNotice] = useState("");
  const retry = useRef<{ key: string; operation: string } | null>(null);
  useEffect(() => {
    let live = true;
    request<SnagRegister>(url)
      .then((r) => {
        if (live) setData(r);
      })
      .catch((e) => {
        if (live) setError(e.message);
      });
    return () => {
      live = false;
    };
  }, [request, url]);
  async function update(path?: string, body?: Record<string, unknown>) {
    setBusy(true);
    setError("");
    setNotice("");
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
      setData(await request<SnagRegister>(url));
      edit(null);
      retry.current = null;
      setNotice(body ? "Walkdown record saved." : "Snag lists refreshed.");
    } catch (e) {
      if ([401, 403, 404].includes((e as { status?: number }).status ?? 0)) {
        setData(null);
        edit(null);
      }
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!editor || busy) return;
    const f = new FormData(e.currentTarget),
      v = (key: string) => String(f.get(key) ?? "").trim();
    if (editor.kind === "list") {
      void update("", {
        reference: v("reference"),
        location: v("location"),
        package: v("package"),
        day: v("day"),
        offsetMinutes: editor.day.offsetMinutes,
      });
      return;
    }
    if (editor.kind === "add") {
      void update("/" + editor.list + "/items", {
        defect: v("defect"),
        instruction: v("instruction"),
        assignee: v("owner"),
        due: v("due"),
      });
      return;
    }
    if (editor.kind === "close") {
      void update("/" + editor.list + "/close", {
        reason: v("reason"),
        itemCount: editor.count,
      });
      return;
    }
    if (!("item" in editor)) return;
    const body: Record<string, unknown> = {
      action: editor.kind,
      reason: v("reason"),
      expectedRevision: editor.revision,
    };
    if (editor.kind === "assigned") {
      body.assignee = v("owner");
      body.due = v("due");
    }
    if (editor.kind === "repaired") {
      const [document, revision] = v("document").split("/");
      body.document = document;
      body.documentRevision = Number(revision);
    }
    void update("/items/" + editor.item + "/events", body);
  }
  function select(
    label: string,
    name: string,
    options: { id: string; name: string }[],
  ) {
    return (
      <label>
        {label}
        <select name={name} aria-label={label} defaultValue="" required>
          <option value="" disabled>
            Choose an option
          </option>
          {options.map((o) => (
            <option key={o.id} value={o.id}>
              {o.name}
            </option>
          ))}
        </select>
      </label>
    );
  }
  const note = (label: string, name: string) => (
    <label>
      {label}
      <textarea name={name} required maxLength={2000} />
    </label>
  );
  const buttons = (label: string) => (
    <>
      <button disabled={busy}>{label}</button>
      <button type="button" disabled={busy} onClick={() => edit(null)}>
        Cancel
      </button>
    </>
  );
  const assignment = (min: string) => (
    <>
      {select("Rectification owner", "owner", data?.members ?? [])}
      <label>
        Repair due date
        <input type="date" name="due" min={min} required />
      </label>
    </>
  );
  return (
    <section className="panel boq" aria-label="Snag list register">
      <h2>Snag lists</h2>
      <button disabled={busy} onClick={() => void update()}>
        Refresh snag lists
      </button>
      {error && <p role="alert">{error}</p>}
      {notice && <p role="status">{notice}</p>}
      {!data && !error && <p role="status">Loading walkdowns…</p>}
      {data && (
        <>
          {data.manager &&
            (data.locations.length && data.packages.length ? (
              <button
                disabled={busy}
                onClick={() => edit({ kind: "list", day: fieldDay() })}
              >
                Open walkdown
              </button>
            ) : (
              <p>
                Add a project location and work package before opening a
                walkdown.
              </p>
            ))}
          {editor?.kind === "list" && (
            <form onSubmit={submit}>
              <label>
                Walkdown reference
                <input name="reference" required maxLength={80} />
              </label>
              {select("Walkdown location", "location", data.locations)}
              {select("Walkdown package", "package", data.packages)}
              <label>
                Walkdown date
                <input
                  type="date"
                  name="day"
                  defaultValue={editor.day.day}
                  max={editor.day.day}
                  required
                />
              </label>
              {buttons("Save walkdown")}
            </form>
          )}
          {!data.lists.length && <p>No snag lists in your register.</p>}
          {data.lists.map((l) => {
            const items = data.items.filter((i) => i.list_id === l.id),
              verified = items.filter((i) => i.status === "verified").length;
            const available = data.defects.filter(
              (d) =>
                d.location_id === l.location_id &&
                d.package_id === l.package_id &&
                !items.some((i) => i.defect_id === d.id),
            );
            return (
              <article aria-label={l.reference} key={l.id}>
                <h3>
                  {l.reference} · {l.closed_at ? "Closed" : "Open"}
                </h3>
                <p>
                  {l.location} · {l.work_package} · {l.walked_on} · {l.author}
                </p>
                <p>
                  {verified} of {items.length}{" "}
                  {data.manager ? "items" : "assigned items"} verified
                </p>
                {l.closed_at && (
                  <p>
                    Closed by {l.closed_by} · {l.closed_at} · {l.close_reason}
                  </p>
                )}
                {data.manager && !l.closed_at && (
                  <>
                    {available.length ? (
                      <button
                        disabled={busy}
                        onClick={() =>
                          edit({ kind: "add", list: l.id, count: items.length })
                        }
                      >
                        Add snag item
                      </button>
                    ) : (
                      <p>
                        No additional photographed defects for this location and
                        package.
                      </p>
                    )}
                    {items.length > 0 && verified === items.length && (
                      <button
                        disabled={busy}
                        onClick={() =>
                          edit({
                            kind: "close",
                            list: l.id,
                            count: items.length,
                          })
                        }
                      >
                        Close walkdown
                      </button>
                    )}
                  </>
                )}
                {editor && "list" in editor && editor.list === l.id && (
                  <form key={editor.kind} onSubmit={submit}>
                    {editor.kind === "add" ? (
                      <>
                        {select(
                          "Photographed defect",
                          "defect",
                          available.map((d) => ({
                            id: d.id,
                            name: d.title + " · " + d.observed_on,
                          })),
                        )}
                        {note("Rectification instruction", "instruction")}
                        {assignment(l.walked_on)}
                        {buttons("Save snag item")}
                      </>
                    ) : (
                      <>
                        {note("Closure finding", "reason")}
                        {buttons("Confirm closure")}
                      </>
                    )}
                  </form>
                )}
                {items.map((i) => {
                  const begin = (
                    kind: "assigned" | "repaired" | "returned" | "verified",
                  ) => edit({ kind, item: i.id, revision: i.revision });
                  const active =
                    i.status !== "verified" && i.status !== "repaired";
                  return (
                    <section key={i.id} aria-label={i.title}>
                      <h4>
                        {i.title} · {status[i.status]}
                      </h4>
                      <p>
                        {i.severity} · Observed {i.observed_on} ·{" "}
                        {i.description}
                      </p>
                      <a
                        href={url + "/items/" + i.id + "/photo"}
                        target="_blank"
                        rel="noreferrer"
                      >
                        Original snag photograph
                      </a>
                      <p>{i.instruction}</p>
                      <p>
                        {i.owner} · Due {i.due}
                      </p>
                      <details>
                        <summary>Repair history ({i.revision + 1})</summary>
                        <p>
                          Originally assigned to {i.initial_owner} · Due{" "}
                          {i.initial_due}
                        </p>
                        {data.events
                          .filter((e) => e.item_id === i.id)
                          .map((e) => (
                            <div key={e.revision}>
                              <p>
                                R{e.revision} · {status[e.action]} · {e.author}{" "}
                                · {e.recorded_at}
                              </p>
                              <p>{e.reason}</p>
                              {e.owner && (
                                <p>
                                  {e.owner} · Due {e.due}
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
                                >
                                  Repair evidence · {e.document_name} R
                                  {e.document_revision}
                                </a>
                              )}
                              {e.photo_hash && (
                                <a
                                  href={
                                    url +
                                    "/items/" +
                                    i.id +
                                    "/events/" +
                                    e.revision +
                                    "/photo"
                                  }
                                  target="_blank"
                                  rel="noreferrer"
                                >
                                  Repair photograph · R{e.revision}
                                </a>
                              )}
                            </div>
                          ))}
                      </details>
                      {active && data.manager && (
                        <button
                          disabled={busy}
                          onClick={() => begin("assigned")}
                        >
                          Reassign repair
                        </button>
                      )}
                      {active &&
                        i.mine &&
                        (data.documents.length ? (
                          <button
                            disabled={busy}
                            onClick={() => begin("repaired")}
                          >
                            Submit repair
                          </button>
                        ) : (
                          <p>
                            Issue the repair evidence in Drawings before
                            submitting.
                            <NextStep to="Drawings" />
                          </p>
                        ))}
                      {i.can_review && (
                        <>
                          <button
                            disabled={busy}
                            onClick={() => begin("returned")}
                          >
                            Return repair
                          </button>
                          <button
                            disabled={busy}
                            onClick={() => begin("verified")}
                          >
                            Verify repair
                          </button>
                        </>
                      )}
                      {editor && "item" in editor && editor.item === i.id && (
                        <form key={editor.kind} onSubmit={submit}>
                          {editor.kind === "assigned" &&
                            assignment(
                              l.walked_on > i.observed_on
                                ? l.walked_on
                                : i.observed_on,
                            )}
                          {note(
                            editor.kind === "repaired"
                              ? "Repair performed"
                              : editor.kind === "assigned"
                                ? "Assignment reason"
                                : "Inspection finding",
                            "reason",
                          )}
                          {editor.kind === "repaired" &&
                            select(
                              "Repair evidence revision",
                              "document",
                              data.documents.map((d) => ({
                                id: d.id + "/" + d.revision,
                                name: d.name + " · R" + d.revision,
                              })),
                            )}
                          {buttons("Save repair record")}
                        </form>
                      )}
                    </section>
                  );
                })}
              </article>
            );
          })}
        </>
      )}
    </section>
  );
}
