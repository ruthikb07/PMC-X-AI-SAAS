"use client";
import { useEffect, useRef, useState, type FormEvent } from "react";
import type { TransmittalRegister } from "../../../packages/contracts/transmittals";
import type { Request } from "./rfqs";
import { select } from "./site-form";

type Editor =
  { kind: "issue" } | { kind: "ack" | "recall"; id: string; reference: string };
export default function Transmittals({
  project,
  request,
}: {
  project: string;
  request: Request;
}) {
  const url = "/v1/projects/" + project + "/transmittals";
  const [data, setData] = useState<TransmittalRegister | null>(null),
    [editor, edit] = useState<Editor | null>(null),
    [source, setSource] = useState("documents"),
    [purpose, setPurpose] = useState(""),
    [error, fail] = useState(""),
    [message, say] = useState(""),
    [busy, setBusy] = useState(false);
  const saving = useRef(false),
    retry = useRef<{ key: string; operation: string } | null>(null);
  useEffect(() => {
    let live = true;
    request<TransmittalRegister>(url)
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
      setData(await request<TransmittalRegister>(url));
      fail("");
    } catch (e) {
      setData(null);
      fail((e as Error).message);
    }
  }
  function open(action: Editor | null) {
    retry.current = null;
    edit(action);
    setSource("documents");
    setPurpose("");
    fail("");
    say("");
  }
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!editor || saving.current) return;
    const form = new FormData(e.currentTarget),
      val = (name: string) => String(form.get(name) ?? "").trim();
    let endpoint = url,
      body: Record<string, unknown>;
    if (editor.kind === "issue") {
      const recipients = form.getAll("member").map(String);
      if (!recipients.length || recipients.length > 100) {
        fail("Choose between one and 100 recipients.");
        return;
      }
      const files = form.getAll("file").map((f) => {
        const [document, revision] = String(f).split("/");
        return { document, revision: Number(revision) };
      });
      if (source === "documents" && (!files.length || files.length > 50)) {
        fail("Choose between one and 50 issued documents.");
        return;
      }
      const [submittal, revision] = val("package").split("/");
      body = {
        reference: val("reference"),
        subject: val("subject"),
        instruction: val("instruction"),
        purpose: val("purpose"),
        acknowledgeBy: val("due"),
        recipients,
        source:
          source === "documents"
            ? { kind: "documents", files }
            : {
                kind: "submittal",
                submittal,
                packageRevision: Number(revision),
              },
      };
    } else if (editor.kind === "ack") {
      endpoint += "/" + editor.id + "/acknowledgments";
      body = { note: val("note") };
    } else {
      endpoint += "/" + editor.id + "/recall";
      body = { reason: val("reason") };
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
      say(
        editor.kind === "issue"
          ? "Transmittal issued."
          : editor.kind === "ack"
            ? "Receipt acknowledged."
            : "Transmittal recalled.",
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
      aria-label="Document transmittals"
    >
      <h2>Document transmittals</h2>
      <button disabled={busy || !!editor} onClick={() => void refresh()}>
        Refresh transmittals
      </button>
      {error && <p role="alert">{error}</p>}
      {message && <p role="status">{message}</p>}
      {!data && !error && <p role="status">Loading transmittals…</p>}
      {data && (
        <>
          {data.manager &&
            !editor &&
            (data.documents.length &&
            data.members.some((m) => m.id !== data.viewer) ? (
              <button onClick={() => open({ kind: "issue" })}>
                New transmittal
              </button>
            ) : (
              <p>
                Issue a project document and add a recipient to create a
                transmittal.
              </p>
            ))}
          {editor && (
            <form onSubmit={submit}>
              <h3>
                {editor.kind === "issue"
                  ? "Issue a transmittal"
                  : (editor.kind === "ack" ? "Acknowledge " : "Recall ") +
                    editor.reference}
              </h3>
              {editor.kind === "issue" ? (
                <>
                  <label>
                    Transmittal reference
                    <input name="reference" maxLength={80} required />
                  </label>
                  <label>
                    Subject
                    <input name="subject" maxLength={160} required />
                  </label>
                  <label>
                    Purpose
                    <select
                      name="purpose"
                      aria-label="Purpose"
                      required
                      value={purpose}
                      onChange={(e) => {
                        setPurpose(e.target.value);
                        if (e.target.value === "as_built")
                          setSource("submittal");
                      }}
                    >
                      <option value="" disabled>
                        Choose an option
                      </option>
                      <option value="information">For information</option>
                      <option value="coordination">For coordination</option>
                      <option value="record">For the record</option>
                      <option value="as_built">As-built handover</option>
                    </select>
                  </label>
                  {purpose === "as_built" &&
                    !data.packages.some((p) => p.category === "as_built") && (
                      <p>
                        Submit an as-built package in Submittals and have a
                        separate manager accept its current revisions before
                        issuing it here.
                      </p>
                    )}
                  <label>
                    Instructions
                    <textarea name="instruction" required maxLength={2000} />
                  </label>
                  <label>
                    Acknowledge by
                    <input name="due" type="date" required />
                  </label>
                  <label>
                    Document source
                    <select
                      aria-label="Document source"
                      disabled={purpose === "as_built"}
                      value={source}
                      onChange={(e) => setSource(e.target.value)}
                    >
                      <option value="documents">
                        Issued project documents
                      </option>
                      <option
                        value="submittal"
                        disabled={!data.packages.length}
                      >
                        Accepted submittal package
                      </option>
                    </select>
                  </label>
                  {source === "documents" ? (
                    <fieldset className="submittal-files">
                      <legend>Issued documents</legend>
                      {data.documents.map((d) => (
                        <label key={d.id}>
                          <input
                            name="file"
                            type="checkbox"
                            value={d.id + "/" + d.revision}
                          />
                          {d.name} · R{d.revision}
                        </label>
                      ))}
                    </fieldset>
                  ) : (
                    select(
                      "Accepted package",
                      "package",
                      data.packages
                        .filter(
                          (p) =>
                            purpose !== "as_built" || p.category === "as_built",
                        )
                        .map((p) => ({
                          id: p.id + "/" + p.revision,
                          name:
                            p.reference + " · " + p.title + " · R" + p.revision,
                        })),
                    )
                  )}
                  <fieldset className="submittal-files">
                    <legend>Recipients</legend>
                    {data.members
                      .filter((m) => m.id !== data.viewer)
                      .map((m) => (
                        <label key={m.id}>
                          <input type="checkbox" name="member" value={m.id} />
                          {m.name}
                        </label>
                      ))}
                  </fieldset>
                </>
              ) : editor.kind === "ack" ? (
                <label>
                  Receipt note
                  <textarea name="note" maxLength={2000} required />
                </label>
              ) : (
                <label>
                  Reason for recall
                  <textarea name="reason" maxLength={2000} required />
                </label>
              )}
              <button disabled={busy}>
                {editor.kind === "issue"
                  ? "Issue transmittal"
                  : editor.kind === "ack"
                    ? "Confirm receipt"
                    : "Confirm recall"}
              </button>
              <button type="button" disabled={busy} onClick={() => open(null)}>
                Cancel
              </button>
            </form>
          )}
          {!data.records.length && (
            <p>No transmittals are visible in this project.</p>
          )}
          {data.records.map((t) => (
            <article
              key={t.id}
              className="safety-entry"
              aria-label={"Transmittal " + t.reference}
            >
              <h3>
                {t.reference} · {t.subject}
              </h3>
              <p>
                {t.recalled_at ? "Recalled" : "Issued"} · For{" "}
                {t.purpose === "as_built" ? "as-built handover" : t.purpose} ·{" "}
                {t.acknowledged_count} of {t.recipient_count} acknowledged
              </p>
              <p>
                Issued by {t.issuer} on {new Date(t.issued_at).toLocaleString()}{" "}
                · Acknowledge by {t.acknowledge_by}
              </p>
              <p>{t.instruction}</p>
              {t.package_reference && (
                <p>
                  Source package {t.package_reference} · R{t.package_revision}
                </p>
              )}
              {t.recalled_at && (
                <p>
                  Recalled by {t.recalled_by} on{" "}
                  {new Date(t.recalled_at).toLocaleString()} · {t.recall_reason}
                </p>
              )}
              <h4>Issued files</h4>
              {t.purpose === "as_built" && (!t.recalled_at || data.manager) && (
                <a href={url + "/" + t.id + "/as-built-manifest"} download>
                  Download as-built manifest
                </a>
              )}
              <ul>
                {data.files
                  .filter((f) => f.transmittal_id === t.id)
                  .map((f) => (
                    <li key={f.document_id}>
                      {!t.recalled_at || data.manager ? (
                        <a
                          href={url + "/" + t.id + "/files/" + f.document_id}
                          target="_blank"
                          rel="noreferrer"
                        >
                          {f.name} · R{f.document_revision}
                        </a>
                      ) : (
                        <span>
                          {f.name} · R{f.document_revision}
                        </span>
                      )}
                      {f.superseded && " · Superseded"}
                    </li>
                  ))}
              </ul>
              <h4>Receipts</h4>
              <ul>
                {data.recipients
                  .filter((r) => r.transmittal_id === t.id)
                  .map((r) => (
                    <li key={r.member_id}>
                      {r.name} ·{" "}
                      {r.acknowledged_at
                        ? "Acknowledged " +
                          new Date(r.acknowledged_at).toLocaleString() +
                          " · " +
                          r.note
                        : "Awaiting acknowledgment"}
                      {!r.active && " · Access revoked"}
                    </li>
                  ))}
              </ul>
              {!editor && (
                <div className="record-actions">
                  {t.can_acknowledge && (
                    <button
                      onClick={() =>
                        open({ kind: "ack", id: t.id, reference: t.reference })
                      }
                    >
                      Acknowledge receipt
                    </button>
                  )}
                  {data.manager && !t.recalled_at && (
                    <button
                      onClick={() =>
                        open({
                          kind: "recall",
                          id: t.id,
                          reference: t.reference,
                        })
                      }
                    >
                      Recall transmittal
                    </button>
                  )}
                </div>
              )}
            </article>
          ))}
        </>
      )}
    </section>
  );
}
