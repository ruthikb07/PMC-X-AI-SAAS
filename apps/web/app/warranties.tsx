"use client";
import { NextStep } from "./components/next-step";
import { useEffect, useState, useRef, type FormEvent } from "react";
import type { Warranty } from "../../../packages/contracts/warranties";
import type { Request } from "./rfqs";

type Source = { id: string; name: string; revision: number };

export default function Warranties({
  project,
  manager,
  locations,
  request,
}: {
  project: string;
  manager: boolean;
  locations: { id: string; name: string }[];
  request: Request;
}) {
  const base = "/v1/projects/" + project,
    url = base + "/warranties";
  const [rows, setRows] = useState<Warranty[] | null>(null);
  const [sources, setSources] = useState<Source[]>([]);
  const [editor, edit] = useState<Warranty | "new" | null>(null);
  const [refresh, setRefresh] = useState(0),
    [busy, setBusy] = useState(false);
  const [error, setError] = useState(""),
    [notice, setNotice] = useState("");
  const retry = useRef<{ payload: string; operation: string } | null>(null);
  useEffect(() => {
    let live = true;
    setRows(null);
    setSources([]);
    edit(null);
    setError("");
    Promise.all([
      request<Warranty[]>(url),
      manager
        ? request<Source[]>(base + "/documents?includePdf=true")
        : Promise.resolve([]),
    ])
      .then(([w, d]) => {
        if (live) {
          setRows(w);
          setSources(d);
        }
      })
      .catch((e) => {
        if (live) setError(e.message);
      });
    return () => {
      live = false;
    };
  }, [request, manager, base, url, refresh]);
  const initial = editor && editor !== "new" ? editor : undefined;
  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!editor || busy) return;
    const data = new FormData(e.currentTarget);
    const value = (key: string) => String(data.get(key) ?? "").trim();
    const [document, rev] = value("source").split("/");
    const body = {
      expectedRevision: initial?.revision ?? 0,
      code: value("code"),
      asset: value("asset"),
      issuer: value("issuer"),
      issuerReference: value("reference"),
      location: value("location") || null,
      startsOn: value("start"),
      endsOn: value("end") || null,
      coverage: value("coverage"),
      claimInstructions: value("claim"),
      document,
      documentRevision: Number(rev),
      archived: data.has("archived"),
      reason: value("reason"),
    };
    const payload = JSON.stringify(body);
    if (retry.current?.payload !== payload)
      retry.current = { payload, operation: crypto.randomUUID() };
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const saved = await request<{ code: string; revision: number }>(url, {
        ...body,
        operation: retry.current.operation,
      });
      edit(null);
      retry.current = null;
      setNotice(saved.code + " revision " + saved.revision + " saved.");
      setRefresh((n) => n + 1);
    } catch (err) {
      if ([401, 403, 404].includes((err as { status?: number }).status ?? 0)) {
        setRows(null);
        setSources([]);
        edit(null);
      }
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="panel" aria-label="Handover warranty register">
      <h2>Asset warranties</h2>
      <button
        type="button"
        disabled={busy}
        onClick={() => {
          setNotice("");
          setRefresh((n) => n + 1);
        }}
      >
        Refresh register
      </button>
      {error && <p role="alert">{error}</p>}
      {notice && <p role="status">{notice}</p>}
      {!rows && !error && <p role="status">Loading warranty register…</p>}
      {manager &&
        rows &&
        !editor &&
        (sources.length ? (
          <button type="button" onClick={() => edit("new")}>
            Record warranty
          </button>
        ) : (
          <p>
            Issue a project-team document in Drawings to record a warranty.{" "}
            <NextStep to="Drawings" />
          </p>
        ))}
      {manager && editor && (
        <form key={initial?.code ?? "new"} onSubmit={save}>
          <fieldset disabled={busy}>
            <legend>
              {initial ? "Revise " + initial.code : "Record warranty"}
            </legend>
            <label>
              Warranty code
              <input
                name="code"
                required
                maxLength={40}
                readOnly={!!initial}
                defaultValue={initial?.code}
                pattern="[A-Za-z0-9][A-Za-z0-9._\-]{0,39}"
              />
            </label>
            <label>
              Asset or system
              <input
                name="asset"
                required
                maxLength={200}
                defaultValue={initial?.asset}
              />
            </label>
            <label>
              Warranty issuer
              <input
                name="issuer"
                required
                maxLength={200}
                defaultValue={initial?.issuer}
              />
            </label>
            <label>
              Issuer reference
              <input
                name="reference"
                maxLength={180}
                defaultValue={initial?.issuer_reference}
              />
            </label>
            <label>
              Asset location
              <select name="location" defaultValue={initial?.location_id ?? ""}>
                <option value="">Unspecified</option>
                {locations.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Coverage starts
              <input
                type="date"
                name="start"
                required
                defaultValue={initial?.starts_on}
              />
            </label>
            <label>
              Coverage ends (if recorded)
              <input
                type="date"
                name="end"
                defaultValue={initial?.ends_on ?? ""}
              />
            </label>
            <label>
              Coverage terms
              <textarea
                required
                name="coverage"
                maxLength={3000}
                defaultValue={initial?.coverage}
              />
            </label>
            <label>
              Claim instructions
              <textarea
                name="claim"
                maxLength={2000}
                defaultValue={initial?.claim_instructions}
              />
            </label>
            <label>
              Warranty source
              <select
                name="source"
                required
                defaultValue={
                  initial
                    ? initial.document_id + "/" + initial.document_revision
                    : ""
                }
              >
                <option value="">Select issued document</option>
                {sources.map((s) => (
                  <option
                    key={s.id + "/" + s.revision}
                    value={s.id + "/" + s.revision}
                  >
                    {s.name} · R{s.revision}
                  </option>
                ))}
              </select>
            </label>
            {initial && (
              <label>
                <input
                  type="checkbox"
                  name="archived"
                  defaultChecked={initial.archived}
                />
                Archive entry
              </label>
            )}
            <label>
              Record reason
              <textarea required name="reason" maxLength={600} />
            </label>
            <button>Save warranty revision</button>
            <button type="button" onClick={() => edit(null)}>
              Cancel
            </button>
          </fieldset>
        </form>
      )}
      {rows?.length === 0 && <p>No warranties recorded for this project.</p>}
      {rows
        ?.filter((w) => w.current)
        .map((w) => (
          <article className="panel" key={w.code} aria-label={w.code}>
            <h3>
              {w.code} · {w.asset}
            </h3>
            <p>
              {w.date_status} · {w.starts_on} to {w.ends_on ?? "unspecified"}{" "}
              (UTC dates)
            </p>
            <p>
              {w.issuer}
              {w.issuer_reference && " · " + w.issuer_reference}
              {w.location && " · " + w.location}
            </p>
            <p>{w.coverage}</p>
            {w.claim_instructions && <p>Claims · {w.claim_instructions}</p>}
            {manager && !editor && (
              <button type="button" onClick={() => edit(w)}>
                Revise {w.code}
              </button>
            )}
            <details>
              <summary>Recorded revisions ({w.revision})</summary>
              {rows
                .filter((r) => r.code === w.code)
                .map((r) => (
                  <section key={r.revision}>
                    <h4>
                      Revision {r.revision} · {r.asset}
                    </h4>
                    <p>
                      {r.author} · {new Date(r.recorded_at).toLocaleString()} ·{" "}
                      {r.reason}
                      {r.archived && " · Archived"}
                    </p>
                    <p>
                      {r.issuer} {r.issuer_reference} ·{" "}
                      {r.location ?? "Location unspecified"} · {r.starts_on} to{" "}
                      {r.ends_on ?? "unspecified"}
                    </p>
                    <p>{r.coverage}</p>
                    {r.claim_instructions && <p>{r.claim_instructions}</p>}
                    <a
                      href={
                        base +
                        "/documents/" +
                        r.document_id +
                        "/" +
                        r.document_revision
                      }
                      target="_blank"
                      rel="noreferrer"
                    >
                      {r.document_name} · R{r.document_revision}
                    </a>
                    {r.latest_document_revision > r.document_revision && (
                      <p>
                        Latest issued document is R{r.latest_document_revision}.
                      </p>
                    )}
                  </section>
                ))}
            </details>
          </article>
        ))}
    </section>
  );
}
