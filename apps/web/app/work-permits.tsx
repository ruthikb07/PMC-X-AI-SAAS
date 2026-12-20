"use client";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from "react";
import type {
  PermitAction,
  PermitRegister,
} from "../../../packages/contracts/work-permits";
import type { Request } from "./rfqs";
import { select, siteTimestamp } from "./site-form";
import {
  permitActions as actions,
  permitStatuses as status,
} from "../../../packages/contracts/permit-labels";
type Editor =
  | { kind: "request" }
  | {
      kind: "appointment";
      member?: string;
      permitType?: string;
      revision: number;
      active: boolean;
    }
  | {
      kind: "decision";
      action: PermitAction;
      id: string;
      reference: string;
      revision: number;
    };
export default function WorkPermits({
  project,
  request,
}: {
  project: string;
  request: Request;
}) {
  const base = "/v1/projects/" + project,
    url = base + "/work-permits";
  const [data, setData] = useState<PermitRegister | null>(null),
    [error, fail] = useState(""),
    [message, say] = useState(""),
    [editor, edit] = useState<Editor | null>(null),
    [busy, setBusy] = useState(false);
  const sequence = useRef(0),
    retry = useRef<{ key: string; operation: string } | null>(null),
    saving = useRef(false);
  const load = useCallback(async () => {
    const n = ++sequence.current;
    try {
      const result = await request<PermitRegister>(url);
      if (n === sequence.current) {
        setData(result);
        fail("");
      }
    } catch (e) {
      if (n === sequence.current) {
        setData(null);
        fail((e as Error).message);
      }
    }
  }, [request, url]);
  useEffect(() => {
    void load();
    return () => {
      sequence.current++;
    };
  }, [load]);
  useEffect(() => {
    if (editor) return;
    const refresh = () => {
      if (document.visibilityState === "visible") void load();
    };
    const timer = window.setInterval(refresh, 15000);
    window.addEventListener("focus", refresh);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", refresh);
    };
  }, [load, editor]);
  function open(item: Editor | null) {
    retry.current = null;
    edit(item);
    say("");
    fail("");
  }
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!editor || saving.current) return;
    const f = new FormData(e.currentTarget),
      val = (k: string) => String(f.get(k) ?? "").trim();
    saving.current = true;
    setBusy(true);
    fail("");
    say("");
    try {
      let endpoint = url,
        body: Record<string, unknown>;
      if (editor.kind === "request")
        body = {
          reference: val("reference"),
          permitType: val("permitType"),
          location: val("location"),
          package: val("package"),
          holder: val("holder"),
          work: val("work"),
          hazards: val("hazards"),
          controls: val("controls"),
          validFrom: siteTimestamp(val("from")),
          validUntil: siteTimestamp(val("until")),
        };
      else if (editor.kind === "appointment") {
        endpoint += "/appointments";
        body = {
          member: editor.member ?? val("member"),
          permitType: editor.permitType ?? val("permitType"),
          reason: val("reason"),
          expectedRevision: editor.revision,
          active: editor.active,
        };
      } else {
        endpoint += "/" + editor.id + "/decisions";
        body = {
          action: editor.action,
          finding: val("finding"),
          expectedRevision: editor.revision,
        };
      }
      if (f.has("evidence")) {
        const [document, revision] = val("evidence").split("/");
        Object.assign(body, { document, documentRevision: Number(revision) });
      }
      const key = JSON.stringify([endpoint, body]);
      if (retry.current?.key !== key)
        retry.current = { key, operation: crypto.randomUUID() };
      await request(endpoint, { ...body, operation: retry.current.operation });
      open(null);
      say("Permit register updated.");
      await load();
    } catch (err) {
      fail((err as Error).message);
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }
  function evidence(doc: string, rev: number, name: string) {
    return (
      <a
        href={base + "/documents/" + doc + "/" + rev}
        target="_blank"
        rel="noreferrer"
      >
        {name} · R{rev}
      </a>
    );
  }
  const long = (label: string, name: string) => (
    <label>
      {label}
      <textarea required maxLength={2000} name={name} />
    </label>
  );
  const short = (label: string, name: string) => (
    <label>
      {label}
      <input required maxLength={80} name={name} />
    </label>
  );
  const docs =
    data?.documents.map((d) => ({
      id: d.id + "/" + d.revision,
      name: d.name + " · R" + d.revision,
    })) ?? [];
  return (
    <section
      className="panel boq safety-register"
      aria-label="Work permit register"
    >
      <h2>Work permits</h2>
      <button disabled={busy || !!editor} onClick={() => void load()}>
        Refresh permits
      </button>
      {error && <p role="alert">{error}</p>}
      {message && <p role="status">{message}</p>}
      {!data && !error && <p role="status">Loading permits…</p>}
      {data && (
        <>
          <p>Register checked {new Date(data.asOf).toLocaleString()}.</p>
          {!editor &&
            (data.locations.length && data.packages.length && docs.length ? (
              <button onClick={() => open({ kind: "request" })}>
                Request a permit
              </button>
            ) : (
              <p>
                Add a project location, work package and issued document to
                request a permit.
              </p>
            ))}
          <details>
            <summary>
              Issuing authorities (
              {data.appointments.filter((a) => a.active).length} current)
            </summary>
            {data.owner && !editor && (
              <button
                onClick={() =>
                  open({ kind: "appointment", active: true, revision: 0 })
                }
              >
                Appoint an issuer
              </button>
            )}
            {data.appointments.map((a) => (
              <p key={a.member_id + a.permit_type}>
                {a.member} · {a.permit_type} ·{" "}
                {a.active ? "Appointed" : "Inactive"} · R{a.revision} ·{" "}
                {a.reason}{" "}
                {data.owner &&
                  !editor &&
                  data.members.some((m) => m.id === a.member_id) && (
                    <button
                      onClick={() =>
                        open({
                          kind: "appointment",
                          active: !a.active,
                          revision: a.revision,
                          member: a.member_id,
                          permitType: a.permit_type,
                        })
                      }
                    >
                      {a.active ? "Revoke appointment" : "Renew appointment"}
                    </button>
                  )}
              </p>
            ))}
          </details>
          {editor && (
            <form onSubmit={submit}>
              <h3>
                {editor.kind === "request"
                  ? "Permit request"
                  : editor.kind === "decision"
                    ? actions[editor.action] + " · " + editor.reference
                    : editor.active
                      ? "Issuer appointment"
                      : "Revoke issuing authority"}
              </h3>
              {editor.kind === "request" && (
                <>
                  {short("Permit reference", "reference")}
                  {short("Permit type", "permitType")}
                  {select("Permit location", "location", data.locations)}
                  {select("Permit work package", "package", data.packages)}
                  {select("Permit holder", "holder", data.members)}
                  {long("Work description", "work")}
                  {long("Identified hazards", "hazards")}
                  {long("Recorded controls", "controls")}
                  <label>
                    Valid from (local)
                    <input required type="datetime-local" name="from" />
                  </label>
                  <label>
                    Valid until (local)
                    <input required type="datetime-local" name="until" />
                  </label>
                </>
              )}
              {editor.kind === "appointment" && (
                <>
                  {editor.member ? (
                    <p>
                      {data.members.find((m) => m.id === editor.member)?.name} ·{" "}
                      {editor.permitType}
                    </p>
                  ) : (
                    <>
                      {select("Named issuer", "member", data.members)}
                      {short("Permit type", "permitType")}
                    </>
                  )}
                  {long("Appointment reason", "reason")}
                </>
              )}
              {editor.kind === "decision" && long("Decision record", "finding")}
              {(editor.kind === "request" ||
                (editor.kind === "decision" && editor.action === "issued")) &&
                select("Issued evidence", "evidence", docs)}
              <button disabled={busy}>
                {editor.kind === "request"
                  ? "Submit permit request"
                  : editor.kind === "decision"
                    ? "Record decision"
                    : "Save appointment"}
              </button>
              <button type="button" disabled={busy} onClick={() => open(null)}>
                Cancel
              </button>
            </form>
          )}
          {!data.permits.length && (
            <p>No permits are visible to your account in this project.</p>
          )}
          {data.permits.map((w) => (
            <article
              key={w.id}
              className="safety-entry"
              aria-label={"Permit " + w.reference}
            >
              <h3>
                {w.reference} · {w.permit_type}
              </h3>
              <strong className="permit-state" data-state={w.status}>
                {status[w.status]}
              </strong>
              <p>{w.work}</p>
              <p>
                {w.location} · {w.work_package}
              </p>
              <p>
                {new Date(w.valid_from).toLocaleString()} –{" "}
                {new Date(w.valid_until).toLocaleString()}
              </p>
              <p>
                Requested by {w.requester} · Holder {w.holder}
                {w.issuer && " · Issued by " + w.issuer}
              </p>
              <p>Hazards · {w.hazards}</p>
              <p>Controls · {w.controls}</p>
              {w.document_id && w.document_revision && w.document_name ? (
                evidence(w.document_id, w.document_revision, w.document_name)
              ) : (
                <p>Request evidence restricted</p>
              )}
              <div className="record-actions">
                {!editor &&
                  w.actions.map((action) => (
                    <button
                      key={action}
                      onClick={() =>
                        open({
                          kind: "decision",
                          action,
                          id: w.id,
                          reference: w.reference,
                          revision: w.revision,
                        })
                      }
                    >
                      {actions[action]}
                    </button>
                  ))}
              </div>
              {w.revision > 0 && (
                <details>
                  <summary>Decision history ({w.revision})</summary>
                  {data.decisions
                    .filter((d) => d.permit_id === w.id)
                    .map((d) => (
                      <div className="safety-event" key={d.revision}>
                        <p>
                          R{d.revision} · {d.action} · {d.author} ·{" "}
                          {new Date(d.recorded_at).toLocaleString()}
                        </p>
                        <p>{d.finding}</p>
                        {d.appointment_revision && (
                          <p>Issuer appointment R{d.appointment_revision}</p>
                        )}
                        {d.document_id &&
                          evidence(
                            d.document_id,
                            d.document_revision!,
                            d.document_name!,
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
