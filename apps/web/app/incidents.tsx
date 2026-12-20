"use client";
import { NextStep } from "./components/next-step";
import { useEffect, useRef, useState, type FormEvent } from "react";
import type {
  IncidentRegister,
  IncidentAction,
  IncidentCategory,
} from "../../../packages/contracts/safety-incidents";
import type { Request } from "./rfqs";
import { localDateTime, offsetText, select, siteTimestamp } from "./site-form";
import { readImage } from "./read-image";

const categories: Record<IncidentCategory, string> = {
  near_miss: "Near miss",
  injury: "Injury",
  property_damage: "Property damage",
  environmental: "Environmental incident",
  other: "Other incident",
};
const labels = {
  reported: "Reported",
  assigned: "Investigator appointed",
  investigated: "Investigation submitted",
  returned: "Returned for investigation",
  reviewed: "Investigation reviewed",
};
type Editor =
  { kind: "report" } | { kind: IncidentAction; id: string; revision: number };
export default function Incidents({
  project,
  request,
}: {
  project: string;
  request: Request;
}) {
  const base = "/v1/projects/" + project,
    url = base + "/safety-incidents";
  const [data, setData] = useState<IncidentRegister | null>(null),
    [editor, edit] = useState<Editor | null>(null),
    [busy, setBusy] = useState(false),
    [message, say] = useState(""),
    [error, fail] = useState(""),
    [scope, setScope] = useState({ location: "", workPackage: "", time: "" });
  const retry = useRef<{ key: string; operation: string } | null>(null);
  useEffect(() => {
    let live = true;
    request<IncidentRegister>(url)
      .then((r) => {
        if (live) setData(r);
      })
      .catch((e) => {
        if (live) fail(e.message);
      });
    return () => {
      live = false;
    };
  }, [url, request]);
  function open(next: Editor | null) {
    retry.current = null;
    say("");
    fail("");
    edit(next);
    if (next?.kind === "report") {
      const d = new Date();
      setScope({
        location: "",
        workPackage: "",
        time: localDateTime(d, -d.getTimezoneOffset()),
      });
    }
  }
  async function update(form?: FormData) {
    if (busy) return;
    setBusy(true);
    say("");
    fail("");
    try {
      if (form && editor) {
        const val = (name: string) => String(form.get(name) ?? "").trim();
        let endpoint = url,
          body: Record<string, unknown>;
        if (editor.kind === "report") {
          const photo = form.get("photo") as File | null;
          body = {
            reference: val("reference"),
            category: val("category"),
            account: val("account"),
            actualImpact: val("impact"),
            immediateAction: val("response"),
            location: scope.location,
            package: scope.workPackage,
            observedAt: siteTimestamp(scope.time),
            ...(val("observation") ? { observation: val("observation") } : {}),
            ...(photo?.size ? { photo: await readImage(photo) } : {}),
          };
        } else {
          endpoint += "/" + editor.id + "/events";
          body = { action: editor.kind, expectedRevision: editor.revision };
          if (editor.kind === "investigated") {
            const [document, revision] = val("document").split("/");
            Object.assign(body, {
              findings: val("findings"),
              correctiveAction: val("corrective"),
              document,
              documentRevision: Number(revision),
            });
          } else {
            body.note = val("note");
            if (editor.kind === "assigned")
              Object.assign(body, {
                investigator: val("investigator"),
                due: val("due"),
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
      setData(await request<IncidentRegister>(url));
      open(null);
      say(form ? "Incident record saved." : "Incidents refreshed.");
    } catch (e) {
      if ([401, 403, 404].includes((e as { status: number }).status)) {
        setData(null);
        edit(null);
      }
      fail((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    void update(new FormData(e.currentTarget));
  }
  function action(
    r: IncidentRegister["incidents"][number],
    kind: IncidentAction,
    text: string,
  ) {
    return (
      <button
        disabled={busy || !!editor}
        onClick={() => open({ kind, id: r.id, revision: r.revision })}
      >
        {text}
      </button>
    );
  }
  return (
    <section
      className="panel boq safety-register"
      aria-label="Incident register"
    >
      <h2>Incident reports</h2>
      <button disabled={busy} onClick={() => void update()}>
        Refresh incidents
      </button>
      {error && <p role="alert">{error}</p>}
      {message && <p role="status">{message}</p>}
      {!data && !error && <p role="status">Loading incidents…</p>}
      {data && (
        <>
          {data.locations.length && data.packages.length ? (
            <button
              disabled={busy || !!editor}
              onClick={() => open({ kind: "report" })}
            >
              Report an incident
            </button>
          ) : (
            <p>
              Add a project location and work package in Project setup first.
              <NextStep to="Project setup" />
            </p>
          )}
          {editor?.kind === "report" && (
            <form onSubmit={submit}>
              <h3>Original incident report</h3>
              <label>
                Incident reference
                <input name="reference" required maxLength={80} />
              </label>
              {select(
                "Incident category",
                "category",
                Object.entries(categories).map(([id, name]) => ({ id, name })),
              )}
              <label>
                Incident location
                <select
                  aria-label="Incident location"
                  required
                  value={scope.location}
                  onChange={(e) =>
                    setScope({ ...scope, location: e.target.value })
                  }
                >
                  <option value="" disabled>
                    Select location
                  </option>
                  {data.locations.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Incident work package
                <select
                  aria-label="Incident work package"
                  required
                  value={scope.workPackage}
                  onChange={(e) =>
                    setScope({ ...scope, workPackage: e.target.value })
                  }
                >
                  <option value="" disabled>
                    Select package
                  </option>
                  {data.packages.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Occurrence time (local)
                <input
                  required
                  type="datetime-local"
                  value={scope.time}
                  onChange={(e) => setScope({ ...scope, time: e.target.value })}
                />
              </label>
              <label>
                Related observation (optional)
                <select
                  name="observation"
                  aria-label="Related observation (optional)"
                  key={[scope.location, scope.workPackage, scope.time].join(
                    "/",
                  )}
                  defaultValue=""
                >
                  <option value="">No linked observation</option>
                  {data.observations
                    .filter(
                      (o) =>
                        o.location_id === scope.location &&
                        o.package_id === scope.workPackage &&
                        Date.parse(o.observed_at) <= Date.parse(scope.time),
                    )
                    .map((o) => (
                      <option key={o.id} value={o.id}>
                        {o.hazard}
                      </option>
                    ))}
                </select>
              </label>
              <label>
                What happened
                <textarea name="account" maxLength={2000} required />
              </label>
              <label>
                Actual impact
                <textarea name="impact" maxLength={2000} required />
              </label>
              <label>
                Immediate response
                <textarea name="response" maxLength={2000} required />
              </label>
              <label>
                Incident photograph (optional)
                <input type="file" name="photo" accept="image/png,image/jpeg" />
              </label>
              <button disabled={busy}>Submit incident</button>
              <button type="button" disabled={busy} onClick={() => open(null)}>
                Cancel
              </button>
            </form>
          )}
          {!data.incidents.length && <p>No incidents in your register.</p>}
          {data.incidents.map((r) => (
            <article
              className="safety-entry"
              aria-label={r.reference}
              key={r.id}
            >
              <h3>
                {r.reference} · {categories[r.category]}
              </h3>
              <p>
                {labels[r.status]} · {r.location} · {r.work_package}
              </p>
              <p>{r.account}</p>
              <p>Actual impact · {r.actual_impact}</p>
              <p>Immediate response · {r.immediate_action}</p>
              <p>
                Reported by {r.reporter} ·{" "}
                {localDateTime(
                  new Date(r.occurred_at),
                  r.offset_minutes,
                ).replace("T", " ")}{" "}
                (UTC{offsetText(r.offset_minutes)})
              </p>
              {r.related_hazard && (
                <p>Prior observation · {r.related_hazard}</p>
              )}
              {r.photo_hash && (
                <a
                  href={url + "/" + r.id + "/photo"}
                  target="_blank"
                  rel="noreferrer"
                >
                  Original incident photograph
                </a>
              )}
              {r.investigator && (
                <p>
                  Investigator · {r.investigator} · Due {r.due_on}
                </p>
              )}
              <div className="actions">
                {data.manager &&
                  ["reported", "assigned", "returned"].includes(r.status) &&
                  action(
                    r,
                    "assigned",
                    r.investigator
                      ? "Revise investigator"
                      : "Appoint investigator",
                  )}
                {r.mine &&
                  ["assigned", "returned"].includes(r.status) &&
                  action(r, "investigated", "Submit investigation")}
                {r.can_review && (
                  <>
                    {action(r, "returned", "Return investigation")}
                    {action(r, "reviewed", "Review investigation")}
                  </>
                )}
              </div>
              {editor && editor.kind !== "report" && editor.id === r.id && (
                <form onSubmit={submit}>
                  <h4>{labels[editor.kind]}</h4>
                  {editor.kind === "investigated" ? (
                    <>
                      <label>
                        Investigation findings
                        <textarea name="findings" maxLength={2000} required />
                      </label>
                      <label>
                        Corrective action
                        <textarea name="corrective" maxLength={2000} required />
                      </label>
                      {select(
                        "Issued investigation evidence",
                        "document",
                        data.documents.map((d) => ({
                          id: d.id + "/" + d.revision,
                          name: d.name + " · R" + d.revision,
                        })),
                      )}
                    </>
                  ) : (
                    <label>
                      Decision note
                      <textarea name="note" maxLength={2000} required />
                    </label>
                  )}
                  {editor.kind === "assigned" && (
                    <>
                      {select("Investigator", "investigator", data.members)}
                      <label>
                        Investigation due
                        <input type="date" name="due" required />
                      </label>
                    </>
                  )}
                  <button disabled={busy}>Save investigation record</button>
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
                  <summary>Investigation history ({r.revision})</summary>
                  {data.events
                    .filter((e) => e.incident_id === r.id)
                    .map((e) => (
                      <div key={e.revision} className="safety-event">
                        <p>
                          R{e.revision} · {labels[e.action]} · {e.author} ·{" "}
                          {new Date(e.recorded_at).toLocaleString()}
                        </p>
                        {e.note && <p>{e.note}</p>}
                        {e.investigator && (
                          <p>
                            {e.investigator} · Due {e.due_on}
                          </p>
                        )}
                        {e.findings && <p>{e.findings}</p>}
                        {e.corrective_action && (
                          <p>Corrective action · {e.corrective_action}</p>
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
