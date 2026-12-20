"use client";
import { NextStep } from "./components/next-step";
import { useEffect, useRef, useState, type FormEvent } from "react";
import type { Request } from "./rfqs";
type Option = { id: string; name: string };
import type { Certificate } from "../../../packages/contracts/certificates";
type Editor =
  { kind: "record" } | { kind: "revise" | "withdraw"; row: Certificate };
export default function Certificates({
  project,
  manager,
  packages,
  request,
}: {
  project: string;
  manager: boolean;
  packages: Option[];
  request: Request;
}) {
  const base = "/v1/projects/" + project,
    url = base + "/certificates";
  const [rows, setRows] = useState<Certificate[] | null>(null),
    [sources, setSources] = useState<(Option & { revision: number })[]>([]);
  const [editor, edit] = useState<Editor | null>(null),
    [refresh, reload] = useState(0),
    [busy, setBusy] = useState(false);
  const [error, fail] = useState(""),
    [notice, say] = useState("");
  const retry = useRef<{ key: string; operation: string } | null>(null);
  useEffect(() => {
    let live = true;
    setRows(null);
    setSources([]);
    edit(null);
    fail("");
    Promise.all([
      request<Certificate[]>(url),
      manager
        ? request<(Option & { revision: number })[]>(
            base + "/documents?includePdf=true",
          )
        : Promise.resolve([]),
    ])
      .then(([records, files]) => {
        if (live) {
          setRows(records);
          setSources(files);
        }
      })
      .catch((e) => {
        if (live) fail(e.message);
      });
    return () => {
      live = false;
    };
  }, [base, url, request, manager, refresh]);
  const initial = editor && editor.kind !== "record" ? editor.row : null;
  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!editor || busy) return;
    const f = new FormData(e.currentTarget),
      value = (k: string) => String(f.get(k) ?? "").trim();
    const [document, rev] = value("source").split("/");
    const info = {
      document,
      documentRevision: Number(rev),
      reason: value("reason"),
    };
    const withdraw = editor.kind === "withdraw";
    const path = withdraw ? url + "/" + editor.row.id + "/withdraw" : url;
    const body = withdraw
      ? info
      : {
          ...info,
          code: initial?.code ?? value("code"),
          expectedRevision: initial?.revision ?? 0,
          title: value("title"),
          issuer: value("issuer"),
          number: value("number"),
          scope: value("scope"),
          package: value("package") || null,
          issuedOn: value("issued"),
          expiresOn: value("expires") || null,
        };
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
      say(withdraw ? "Withdrawal recorded." : "Certificate revision saved.");
      reload((n) => n + 1);
    } catch (e) {
      if ([401, 403, 404].includes((e as { status?: number }).status ?? 0)) {
        edit(null);
        setRows(null);
        setSources([]);
      }
      fail((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const file = (id: string, revision: number, name: string) => (
    <a
      href={base + "/documents/" + id + "/" + revision}
      target="_blank"
      rel="noreferrer"
    >
      {name + " · R" + revision}
    </a>
  );
  return (
    <section aria-label="Handover certificates">
      <h2>Handover certificates</h2>
      <button disabled={busy} onClick={() => reload((n) => n + 1)}>
        Refresh certificates
      </button>
      {error && <p role="alert">{error}</p>}
      {notice && <p role="status">{notice}</p>}
      {!rows && !error && <p role="status">Loading certificates…</p>}
      {rows &&
        manager &&
        !editor &&
        (sources.length ? (
          <button onClick={() => edit({ kind: "record" })}>
            Record certificate
          </button>
        ) : (
          <p>
            Issue the certificate document in Drawings to record it here.{" "}
            <NextStep to="Drawings" />
          </p>
        ))}
      {editor && (
        <form onSubmit={save}>
          <fieldset disabled={busy}>
            <legend>
              {editor.kind === "withdraw"
                ? "Record issuer withdrawal"
                : editor.kind === "revise"
                  ? "Revise certificate"
                  : "Record issued certificate"}
            </legend>
            {editor.kind !== "withdraw" && (
              <>
                <label>
                  Register code
                  <input
                    name="code"
                    required
                    maxLength={40}
                    defaultValue={initial?.code}
                    readOnly={!!initial}
                  />
                </label>
                <label>
                  Certificate title
                  <input
                    name="title"
                    required
                    maxLength={200}
                    defaultValue={initial?.title}
                  />
                </label>
                <label>
                  Issuing authority
                  <input
                    name="issuer"
                    required
                    maxLength={200}
                    defaultValue={initial?.issuer}
                  />
                </label>
                <label>
                  Issuer certificate number
                  <input
                    name="number"
                    required
                    maxLength={160}
                    defaultValue={initial?.certificate_number}
                  />
                </label>
                <label>
                  Certified scope
                  <textarea
                    name="scope"
                    required
                    maxLength={2000}
                    defaultValue={initial?.scope}
                  />
                </label>
                <label>
                  Work package
                  <select
                    aria-label="Work package"
                    name="package"
                    defaultValue={initial?.package_id ?? ""}
                  >
                    <option value="">Project-wide</option>
                    {packages.map((k) => (
                      <option key={k.id} value={k.id}>
                        {k.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Issue date
                  <input
                    name="issued"
                    required
                    type="date"
                    defaultValue={initial?.issued_on}
                  />
                </label>
                <label>
                  Expiry date (if stated)
                  <input
                    name="expires"
                    type="date"
                    defaultValue={initial?.expires_on ?? ""}
                  />
                </label>
              </>
            )}
            <label>
              {editor.kind === "withdraw"
                ? "Issuer withdrawal notice"
                : "Issued certificate document"}
              <select
                aria-label={
                  editor.kind === "withdraw"
                    ? "Issuer withdrawal notice"
                    : "Issued certificate document"
                }
                name="source"
                required
                defaultValue={
                  editor.kind === "revise"
                    ? editor.row.document_id +
                      "/" +
                      editor.row.document_revision
                    : ""
                }
              >
                <option value="">Select an issued revision</option>
                {sources.map((s) => (
                  <option
                    key={s.id + "/" + s.revision}
                    value={s.id + "/" + s.revision}
                  >
                    {s.name + " · R" + s.revision}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Record reason
              <textarea name="reason" required maxLength={1000} />
            </label>
            <button>
              {editor.kind === "withdraw"
                ? "Save withdrawal"
                : "Save certificate revision"}
            </button>
            <button type="button" onClick={() => edit(null)}>
              Cancel
            </button>
          </fieldset>
        </form>
      )}
      {rows?.length === 0 && <p>No handover certificates recorded.</p>}
      {rows
        ?.filter((r) => r.current)
        .map((c) => (
          <article key={c.id} aria-label={c.code}>
            <h3>{c.code + " · " + c.title}</h3>
            <p>
              {c.issuer + " · " + c.certificate_number + " · R" + c.revision}
            </p>
            <p>
              {c.work_package ?? "Project-wide"} · {c.scope}
            </p>
            <p>
              Issued {c.issued_on} ·{" "}
              {c.expires_on ? "Expires " + c.expires_on : "Expiry unspecified"}
            </p>
            {file(c.document_id, c.document_revision, c.document_name)}
            {c.withdrawn_at && (
              <section aria-label="Withdrawal">
                <h4>Withdrawn</h4>
                <p>{c.withdrawal_reason}</p>
                <p>
                  {c.withdrawn_by} · {new Date(c.withdrawn_at).toLocaleString()}
                </p>
                {file(
                  c.withdrawal_document!,
                  c.withdrawal_revision!,
                  c.withdrawal_document_name!,
                )}
              </section>
            )}
            {manager && !editor && !c.withdrawn_at && (
              <>
                <button onClick={() => edit({ kind: "revise", row: c })}>
                  Revise {c.code}
                </button>
                <button onClick={() => edit({ kind: "withdraw", row: c })}>
                  Record withdrawal for {c.code}
                </button>
              </>
            )}
            <details>
              <summary>Certificate history ({c.revision})</summary>
              {rows
                .filter((r) => r.code === c.code)
                .map((r) => (
                  <section
                    key={r.id}
                    aria-label={"Certificate revision " + r.revision}
                  >
                    <h4>
                      Revision {r.revision} · {r.title}
                    </h4>
                    <p>
                      {r.issuer} · {r.certificate_number}
                    </p>
                    <p>
                      {r.scope} · {r.work_package ?? "Project-wide"}
                    </p>
                    <p>
                      Issued {r.issued_on} ·{" "}
                      {r.expires_on
                        ? "Expires " + r.expires_on
                        : "Expiry unspecified"}
                    </p>
                    <p>
                      {r.recorder} · {new Date(r.recorded_at).toLocaleString()}{" "}
                      · {r.reason}
                    </p>
                    {file(r.document_id, r.document_revision, r.document_name)}
                  </section>
                ))}
            </details>
          </article>
        ))}
    </section>
  );
}
