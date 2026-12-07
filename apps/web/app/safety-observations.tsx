"use client";
import { useEffect, useRef, useState, type FormEvent } from "react";
import type {
  SafetyAction,
  SafetyRegister,
} from "../../../packages/contracts/safety-observations";
import type { Request } from "./rfqs";
import { readImage } from "./read-image";

type Editor =
  { kind: "report" } | { kind: SafetyAction; item: string; revision: number };
const labels = {
  reported: "Reported",
  assigned: "Assigned",
  responded: "Awaiting review",
  returned: "Returned",
  reviewed: "Follow-up reviewed",
};
function localDateTime(date: Date, offset: number) {
  return new Date(date.getTime() + offset * 60000).toISOString().slice(0, 16);
}
function offsetText(offset: number) {
  const absolute = Math.abs(offset);
  return (
    (offset < 0 ? "-" : "+") +
    String(Math.floor(absolute / 60)).padStart(2, "0") +
    ":" +
    String(absolute % 60).padStart(2, "0")
  );
}
export default function SafetyObservations({
  project,
  request,
}: {
  project: string;
  request: Request;
}) {
  const base = "/v1/projects/" + project,
    url = base + "/safety-observations";
  const [data, setData] = useState<SafetyRegister | null>(null),
    [editor, edit] = useState<Editor | null>(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [notice, setNotice] = useState("");
  const retry = useRef<{ key: string; operation: string } | null>(null);
  useEffect(() => {
    let live = true;
    request<SafetyRegister>(url)
      .then((x) => {
        if (live) setData(x);
      })
      .catch((e) => {
        if (live) setError(e.message);
      });
    return () => {
      live = false;
    };
  }, [url, request]);
  function open(next: Editor | null) {
    edit(next);
    setError("");
    setNotice("");
    retry.current = null;
  }
  async function update(form?: FormData) {
    if (busy) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      if (form && editor) {
        const value = (name: string) => String(form.get(name) ?? "").trim();
        let body: Record<string, unknown>,
          endpoint = url;
        if (editor.kind === "report") {
          const time = value("time"),
            entered = new Date(time);
          if (
            !Number.isFinite(entered.getTime()) ||
            localDateTime(entered, -entered.getTimezoneOffset()) !== time
          )
            throw Error("Enter a valid local observation time.");
          const photo = form.get("photo") as File | null;
          body = {
            hazard: value("hazard"),
            immediateAction: value("immediateAction"),
            severity: value("severity"),
            observedAt: time + ":00" + offsetText(-entered.getTimezoneOffset()),
            location: value("location"),
            package: value("package"),
            ...(photo?.size ? { photo: await readImage(photo) } : {}),
          };
        } else {
          endpoint += "/" + editor.item + "/events";
          body = {
            action: editor.kind,
            expectedRevision: editor.revision,
            note: value("note"),
          };
          if (editor.kind === "assigned")
            Object.assign(body, {
              assignee: value("assignee"),
              due: value("due"),
            });
          if (editor.kind === "responded") {
            const [document, revision] = value("document").split("/");
            Object.assign(body, {
              document,
              documentRevision: Number(revision),
            });
          }
        }
        const key = JSON.stringify([endpoint, body]);
        if (retry.current?.key !== key)
          retry.current = { key, operation: crypto.randomUUID() };
        await request(endpoint, {
          ...body,
          operation: retry.current.operation,
        });
      }
      setData(await request<SafetyRegister>(url));
      open(null);
      setNotice(form ? "Observation record saved." : "Observations refreshed.");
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
    void update(new FormData(e.currentTarget));
  }
  function select(
    label: string,
    name: string,
    options: { id: string; name: string }[],
  ) {
    return (
      <label>
        {label}
        <select aria-label={label} name={name} required defaultValue="">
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
  const now = new Date(),
    localNow = localDateTime(now, -now.getTimezoneOffset());
  return (
    <section
      className="panel boq safety-register"
      aria-label="Project safety observations"
    >
      <h2>Safety observations</h2>
      <button disabled={busy} onClick={() => void update()}>
        Refresh observations
      </button>
      {error && <p role="alert">{error}</p>}
      {notice && <p role="status">{notice}</p>}
      {!data && !error && <p role="status">Loading observations…</p>}
      {data && (
        <>
          {data.locations.length > 0 && data.packages.length > 0 ? (
            <button
              disabled={busy || !!editor}
              onClick={() => open({ kind: "report" })}
            >
              Report a hazard
            </button>
          ) : (
            <p>
              Add a location and work package in Project setup to report a
              hazard.
            </p>
          )}
          {editor?.kind === "report" && (
            <form onSubmit={submit}>
              <h3>Field observation</h3>
              <label>
                Observed hazard
                <textarea name="hazard" maxLength={2000} required />
              </label>
              {select(
                "Observed severity",
                "severity",
                ["low", "moderate", "high", "critical"].map((id) => ({
                  id,
                  name: id,
                })),
              )}
              {select("Observed location", "location", data.locations)}
              {select("Work package", "package", data.packages)}
              <label>
                Observed at (local time)
                <input
                  type="datetime-local"
                  name="time"
                  defaultValue={localNow}
                  max={localNow}
                  required
                />
              </label>
              <label>
                Immediate action taken
                <textarea name="immediateAction" maxLength={2000} required />
              </label>
              <label>
                Photograph (optional)
                <input type="file" name="photo" accept="image/png,image/jpeg" />
              </label>
              <button disabled={busy}>Submit observation</button>
              <button type="button" disabled={busy} onClick={() => open(null)}>
                Cancel
              </button>
            </form>
          )}
          {!data.records.length && (
            <p>No safety observations in your register.</p>
          )}
          {data.records.map((r) => (
            <article key={r.id} aria-label={r.hazard} className="safety-entry">
              <h3>{r.hazard}</h3>
              <p>
                <strong className="safety-severity" data-severity={r.severity}>
                  {r.severity.toUpperCase()}
                </strong>{" "}
                · {labels[r.status]} · {r.location} · {r.work_package}
              </p>
              <p>
                Observed by {r.observer} ·{" "}
                {localDateTime(
                  new Date(r.observed_at),
                  r.observed_offset_minutes,
                ).replace("T", " ")}{" "}
                (UTC{offsetText(r.observed_offset_minutes)})
              </p>
              <p>Immediate action · {r.immediate_action}</p>
              {r.owner && (
                <p>
                  Response owner · {r.owner} · Due {r.due_on}
                </p>
              )}
              {r.photo_hash && (
                <a
                  href={url + "/" + r.id + "/photo"}
                  target="_blank"
                  rel="noreferrer"
                >
                  Original hazard photograph
                </a>
              )}
              {(() => {
                const action = (kind: SafetyAction, label: string) => (
                  <button
                    disabled={busy || !!editor}
                    onClick={() =>
                      open({ kind, item: r.id, revision: r.revision })
                    }
                  >
                    {label}
                  </button>
                );
                return (
                  <div className="actions">
                    {data.manager &&
                      ["reported", "assigned", "returned"].includes(r.status) &&
                      action(
                        "assigned",
                        r.owner ? "Revise assignment" : "Assign follow-up",
                      )}
                    {r.mine &&
                      ["assigned", "returned"].includes(r.status) &&
                      action("responded", "Record response")}
                    {r.can_review && (
                      <>
                        {action("returned", "Return response")}
                        {action("reviewed", "Review follow-up")}
                      </>
                    )}
                  </div>
                );
              })()}
              {editor && editor.kind !== "report" && editor.item === r.id && (
                <form onSubmit={submit}>
                  <h4>{labels[editor.kind]}</h4>
                  <label>
                    Follow-up note
                    <textarea name="note" required maxLength={2000} />
                  </label>
                  {editor.kind === "assigned" && (
                    <>
                      {select("Response owner", "assignee", data.members)}
                      <label>
                        Response due
                        <input type="date" name="due" required />
                      </label>
                    </>
                  )}
                  {editor.kind === "responded" &&
                    select(
                      "Issued response evidence",
                      "document",
                      data.documents.map((d) => ({
                        id: d.id + "/" + d.revision,
                        name: d.name + " · R" + d.revision,
                      })),
                    )}
                  {editor.kind === "reviewed" && (
                    <p>
                      This decision records the follow-up review. Work release
                      requires its own authorization.
                    </p>
                  )}
                  <button disabled={busy}>Save follow-up</button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => open(null)}
                  >
                    Cancel
                  </button>
                </form>
              )}
              {r.revision > 0 && (
                <details>
                  <summary>Follow-up history ({r.revision})</summary>
                  {data.events
                    .filter((e) => e.observation_id === r.id)
                    .map((e) => (
                      <div key={e.revision} className="safety-event">
                        <p>
                          R{e.revision} · {labels[e.action]} · {e.author} ·{" "}
                          {new Date(e.recorded_at).toLocaleString()}
                        </p>
                        <p>{e.note}</p>
                        {e.owner && (
                          <p>
                            {e.owner} · Due {e.due_on}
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
                            {e.document_name} · R{e.document_revision}
                          </a>
                        )}
                      </div>
                    ))}
                </details>
              )}
            </article>
          ))}
        </>
      )}
    </section>
  );
}
