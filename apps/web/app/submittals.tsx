"use client";
import { useEffect, useRef, useState, type FormEvent } from "react";
import type {
  SubmittalRegister,
  SubmittalDecision,
  SubmittalCategory,
} from "../../../packages/contracts/submittals";
import type { Request } from "./rfqs";
import { select } from "./site-form";

const categories: Record<SubmittalCategory, string> = {
  shop_drawing: "Shop drawing",
  as_built: "As-built handover documentation",
  product_data: "Product data",
  material_sample: "Material sample",
  method_statement: "Method statement",
  other: "Other",
};
const status = {
  accepted: "Accepted",
  revise: "Revise and resubmit",
  rejected: "Rejected",
  awaiting_review: "Awaiting review",
};
const reviews: Record<SubmittalDecision, string> = {
  accepted: "Accept package",
  revise: "Request revision",
  rejected: "Reject package",
};
type Editor =
  | { kind: "create" }
  | { kind: "revision"; record: SubmittalRegister["records"][number] }
  | {
      kind: "review";
      record: SubmittalRegister["records"][number];
      decision: SubmittalDecision;
    };

export default function Submittals({
  project,
  request,
}: {
  project: string;
  request: Request;
}) {
  const base = "/v1/projects/" + project,
    url = base + "/submittals";
  const [data, setData] = useState<SubmittalRegister | null>(null),
    [editor, edit] = useState<Editor | null>(null),
    [error, fail] = useState(""),
    [message, say] = useState(""),
    [busy, setBusy] = useState(false);
  const saving = useRef(false),
    retry = useRef<{ key: string; operation: string } | null>(null);
  useEffect(() => {
    let live = true;
    request<SubmittalRegister>(url)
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
      setData(await request<SubmittalRegister>(url));
      fail("");
    } catch (e) {
      setData(null);
      fail((e as Error).message);
    }
  }
  function open(next: Editor | null) {
    retry.current = null;
    edit(next);
    say("");
    fail("");
  }
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!editor || saving.current) return;
    const form = new FormData(e.currentTarget),
      val = (k: string) => String(form.get(k) ?? "").trim();
    let endpoint = url,
      body: Record<string, unknown>;
    if (editor.kind === "review") {
      endpoint += "/" + editor.record.id + "/reviews";
      body = {
        expectedRevision: editor.record.revision,
        decision: editor.decision,
        finding: val("finding"),
      };
    } else {
      const files = form.getAll("file").map((item) => {
        const [document, revision] = String(item).split("/");
        return { document, revision: Number(revision) };
      });
      if (!files.length || files.length > 50) {
        fail("Select between one and fifty issued documents.");
        return;
      }
      body = {
        files,
        due: val("due"),
        reviewer: val("reviewer"),
        particulars: val("particulars"),
      };
      if (editor.kind === "create")
        Object.assign(body, {
          category: val("category"),
          package: val("package"),
          reference: val("reference"),
          title: val("title"),
        });
      else {
        endpoint += "/" + editor.record.id + "/revisions";
        body.expectedRevision = editor.record.revision;
      }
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
      say("Submittal recorded.");
      await refresh();
    } catch (e) {
      fail((e as Error).message);
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }
  const reviewers =
    data?.reviewers.filter(
      (u) =>
        u.id !== data.viewer &&
        (editor?.kind !== "revision" || u.id !== editor.record.author_id),
    ) ?? [];
  return (
    <section
      className="panel boq safety-register"
      aria-label="Submittal register"
    >
      <h2>Document submittals</h2>
      <button disabled={busy || !!editor} onClick={() => void refresh()}>
        Refresh submittals
      </button>
      {error && <p role="alert">{error}</p>}
      {message && <p role="status">{message}</p>}
      {!data && !error && <p role="status">Loading submittals…</p>}
      {data && (
        <>
          {!editor &&
            (data.documents.length &&
            reviewers.length &&
            data.packages.length ? (
              <button onClick={() => open({ kind: "create" })}>
                Submit a package
              </button>
            ) : (
              <p>
                To submit a package, add a work package, an issued project
                document and an independent project manager.
              </p>
            ))}
          {editor && (
            <form onSubmit={submit}>
              <h3>
                {editor.kind === "create"
                  ? "New submittal"
                  : (editor.kind === "review"
                      ? reviews[editor.decision]
                      : "Resubmit package") +
                    " · " +
                    editor.record.reference}
              </h3>
              {editor.kind === "create" && (
                <>
                  <label>
                    Submittal reference
                    <input name="reference" required maxLength={80} />
                  </label>
                  <label>
                    Package title
                    <input name="title" required maxLength={160} />
                  </label>
                  {select(
                    "Submittal category",
                    "category",
                    Object.entries(categories).map(([id, name]) => ({
                      id,
                      name,
                    })),
                  )}
                  {select("Submittal work package", "package", data.packages)}
                </>
              )}
              {editor.kind === "review" ? (
                <label>
                  Review finding
                  <textarea name="finding" required maxLength={4000} />
                </label>
              ) : (
                <>
                  {select("Reviewing manager", "reviewer", reviewers)}
                  <label>
                    Review due
                    <input type="date" name="due" required />
                  </label>
                  <label>
                    Submission particulars
                    <textarea required name="particulars" maxLength={4000} />
                  </label>
                  <fieldset className="submittal-files">
                    <legend>Issued documents</legend>
                    {data.documents.map((d) => (
                      <label key={d.id}>
                        <input
                          type="checkbox"
                          name="file"
                          value={d.id + "/" + d.revision}
                        />
                        {d.name} · R{d.revision}
                      </label>
                    ))}
                  </fieldset>
                </>
              )}
              <button disabled={busy}>
                {editor.kind === "review"
                  ? "Save review decision"
                  : "Submit document package"}
              </button>
              <button type="button" disabled={busy} onClick={() => open(null)}>
                Cancel
              </button>
            </form>
          )}
          {!data.records.length && (
            <p>No submittals are visible in this project.</p>
          )}
          {data.records.map((r) => (
            <article
              className="safety-entry"
              aria-label={"Submittal " + r.reference}
              key={r.id}
            >
              <h3>
                {r.reference} · {r.title}
              </h3>
              <strong>
                {status[r.status]} · Package R{r.revision}
              </strong>
              <p>
                {categories[r.category]} · {r.work_package} · Opened by{" "}
                {r.originator}
              </p>
              {r.superseded_files && (
                <p>A submitted document has a newer issued revision.</p>
              )}
              {!r.reviewer_active && r.status === "awaiting_review" && (
                <p>
                  The appointed reviewer is unavailable. Submit a new package
                  revision for a current reviewer.
                </p>
              )}
              <div className="record-actions">
                {r.can_resubmit && (
                  <button
                    disabled={busy || !!editor}
                    onClick={() => open({ kind: "revision", record: r })}
                  >
                    Resubmit package
                  </button>
                )}
                {r.can_review &&
                  (Object.keys(reviews) as SubmittalDecision[]).map((d) => (
                    <button
                      key={d}
                      disabled={
                        busy ||
                        !!editor ||
                        (d === "accepted" && r.superseded_files)
                      }
                      onClick={() =>
                        open({ kind: "review", record: r, decision: d })
                      }
                    >
                      {reviews[d]}
                    </button>
                  ))}
              </div>
              {data.revisions
                .filter((v) => v.submittal_id === r.id)
                .map((v) => (
                  <details open={v.revision === r.revision} key={v.id}>
                    <summary>
                      Package R{v.revision} ·{" "}
                      {v.decision
                        ? status[v.decision]
                        : v.revision === r.revision
                          ? "Awaiting review"
                          : "Replaced before review"}
                    </summary>
                    <p>{v.particulars}</p>
                    <p>
                      Submitted by {v.submitter} ·{" "}
                      {new Date(v.submitted_at).toLocaleString()}
                    </p>
                    <p>
                      Reviewer · {v.reviewer} · Due {v.due}
                    </p>
                    <ul>
                      {data.files
                        .filter((f) => f.revision_id === v.id)
                        .map((f) => (
                          <li key={f.document_id}>
                            <a
                              href={
                                base +
                                "/documents/" +
                                f.document_id +
                                "/" +
                                f.document_revision
                              }
                              target="_blank"
                              rel="noreferrer"
                            >
                              {f.name} · R{f.document_revision}
                            </a>
                            {f.superseded && " · Superseded"}
                          </li>
                        ))}
                    </ul>
                    {v.finding && (
                      <p>
                        {v.finding} · {v.reviewer} ·{" "}
                        {new Date(v.reviewed_at!).toLocaleString()}
                      </p>
                    )}
                  </details>
                ))}
            </article>
          ))}
        </>
      )}
    </section>
  );
}
