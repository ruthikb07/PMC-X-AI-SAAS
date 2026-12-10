"use client";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from "react";
import { useDocumentSearch } from "../../../packages/sync/use-document-search";
import type {
  RevisionScope,
  DocumentAudience,
  DocumentClassification,
} from "../../../packages/contracts/document-search";
import PdfPages from "./pdf-pages";
import { ContractorDeliveries } from "./contractor-drawings";
import { readImage } from "./read-image";
import { verifiedCopyDigest } from "../../../packages/sync/controlled-copy";
import type { Drawing } from "../../../packages/contracts/views";
type RepoFolder = {
  id: string;
  code: string;
  name: string;
  classification: DocumentClassification;
  audience: "project" | "procurement";
  creator: string;
};
type RepoDoc = {
  id: string;
  name: string;
  audience: "project" | "procurement";
  current_revision: number;
  latest_digest: string;
  folder_id: string | null;
  folder_code: string | null;
  folder_name: string | null;
  classification: DocumentClassification;
  discipline: string | null;
  tags: string[] | null;
  managers_only: boolean;
};
type ControlledDist = {
  id: string;
  document_id: string;
  document_name: string;
  document_revision: number;
  current_revision: number;
  copy_series: string;
  purpose: string;
  instruction: string;
  acknowledge_by: string;
  recipient_count: number;
  acknowledged_count: number;
  superseded: boolean;
  withdrawn_at: string | null;
  withdrawal_reason: string | null;
  issuer_name: string;
  can_acknowledge: boolean;
  document_digest: string;
};
type ControlledRecipient = {
  distribution_id: string;
  member_id: string;
  copy_label: string;
  name: string;
  active: boolean;
  acknowledged_at: string | null;
  note: string | null;
};
type RepoMember = { id: string; name: string; role: string };
type RepositoryState = {
  viewer: string;
  manager: boolean;
  folders: RepoFolder[];
  documents: RepoDoc[];
  distributions: ControlledDist[];
  recipients: ControlledRecipient[];
  members: RepoMember[];
};
const classificationLabels: Record<DocumentClassification, string> = {
  general: "General document",
  drawing: "Drawing",
  work_instruction: "Work instruction",
  specification: "Specification",
  submittal: "Submittal pack",
  commercial: "Commercial record",
};
export default function Drawings({
  project,
  manager,
  request,
}: {
  project: string;
  manager: boolean;
  request: <T>(url: string, body?: unknown) => Promise<T>;
}) {
  const base = "/v1/projects/" + project + "/documents";
  const search = useDocumentSearch(base);
  const [rows, setRows] = useState<Drawing[] | null>(null),
    [repo, setRepo] = useState<RepositoryState | null>(null),
    [error, setError] = useState(""),
    [issued, setIssued] = useState(""),
    [repoStatus, setRepoStatus] = useState(""),
    [busy, setBusy] = useState(false);
  const requestNumber = useRef(0);
  const reload = useCallback(async () => {
    const version = ++requestNumber.current;
    const docsRes = await fetch(base + "?includePdf=true", {
      cache: "no-store",
      signal: AbortSignal.timeout(25000),
    }).catch((error) => {
      if (version === requestNumber.current) setRepo(null);
      throw error;
    });
    const docs = docsRes.ok ? await docsRes.json() : null;
    if (version !== requestNumber.current) return;
    if (!docsRes.ok && manager) {
      setRows(null);
      throw Error("Cannot load drawing register.");
    }
    if (docsRes.ok) setRows(docs);

    const repoRes = await fetch(base + "/repository", {
      cache: "no-store",
      signal: AbortSignal.timeout(25000),
    }).catch((error) => {
      if (version === requestNumber.current) setRepo(null);
      throw error;
    });
    const repository = repoRes.ok ? await repoRes.json() : null;
    if (version !== requestNumber.current) return;
    setRepo(repository);
    if (!repoRes.ok) {
      setRepo(null);
      throw Error("Document distribution status unavailable.");
    }
  }, [base, manager]);
  useEffect(() => {
    if (navigator.onLine) {
      void reload().catch((e) => setError((e as Error).message));
    } else {
      requestNumber.current++;
      setRepo(null);
    }
    const refresh = () => {
      if (document.visibilityState === "visible" && navigator.onLine)
        void reload().catch((e) => setError((e as Error).message));
      else if (!navigator.onLine) {
        requestNumber.current++;
        setRepo(null);
      }
    };
    const interval = setInterval(refresh, 15000);
    window.addEventListener("online", refresh);
    window.addEventListener("offline", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      requestNumber.current++;
      clearInterval(interval);
      window.removeEventListener("online", refresh);
      window.removeEventListener("offline", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [reload]);
  async function issue(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!rows || busy) return;
    setBusy(true);
    setIssued("");
    setError("");
    const form = e.currentTarget;
    try {
      const fields = new FormData(form),
        file = fields.get("file") as File,
        name = String(fields.get("name")).trim();
      const isPdf =
        file.type === "application/pdf" || /\.pdf$/i.test(file.name);
      const bytes = await readImage(
        file,
        isPdf ? "Choose a PDF up to 4.5 MB." : undefined,
      );
      const expectedRevision = rows.find((r) => r.name === name)?.revision ?? 0;
      const res = await fetch(base, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name,
          [isPdf ? "pdf" : "image"]: bytes,
          expectedRevision,
        }),
      });
      if (!res.ok) throw Error((await res.json()).message ?? "Issue failed.");
      const result = (await res.json()) as { revision: number };
      setIssued(name + " · Revision " + result.revision + " issued.");
      form.reset();
      await Promise.all([reload(), search.refresh()]);
    } catch (e) {
      setError((e as Error).message);
      await reload().catch(() => {});
    } finally {
      setBusy(false);
    }
  }
  async function postRepo(path: string, body: unknown, okText: string) {
    setBusy(true);
    setError("");
    setRepoStatus("");
    try {
      const res = await fetch(base + path, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!res.ok)
        throw Error((await res.json()).message ?? "Repository action failed.");
      setRepoStatus(okText);
      await Promise.all([reload(), search.refresh()]);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function confirmReceipt(dist: ControlledDist) {
    const path = "/controlled-distributions/" + dist.id;
    setBusy(true);
    setError("");
    try {
      const verifiedDigest = await verifiedCopyDigest(
        base + path + "/file",
        dist.document_digest,
        (bytes) => crypto.subtle.digest("SHA-256", bytes),
      );
      await postRepo(
        path + "/acknowledge",
        {
          operation: crypto.randomUUID(),
          note: "Confirmed controlled copy read and understood",
          verifiedDigest,
        },
        "Controlled copy read receipt recorded.",
      );
    } catch (e) {
      setError((e as Error).message);
      await reload().catch(() => setRepo(null));
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="columns">
      <section>
        <h2>Drawing &amp; document repository</h2>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            const folderId = String(f.get("folderId") ?? "").trim();
            const classification = String(f.get("classification") ?? "").trim();
            void search.search({
              text: String(f.get("query") ?? ""),
              status: f.get("status") as RevisionScope,
              audience: (f.get("audience") ?? "project") as DocumentAudience,
              ...(folderId ? { folderId } : {}),
              ...(classification ? { classification } : {}),
            });
          }}
        >
          <label>
            Document name, issuer or SHA-256 digest
            <input type="search" name="query" maxLength={140} />
          </label>
          <label>
            Revision status
            <select
              aria-label="Revision status"
              name="status"
              defaultValue="all"
            >
              <option value="all">All revisions</option>
              <option value="current">Current revisions</option>
              <option value="historical">Superseded revisions</option>
            </select>
          </label>
          {manager && (
            <label>
              Document access
              <select
                aria-label="Document access"
                name="audience"
                defaultValue="project"
              >
                <option value="project">Project documents</option>
                <option value="procurement">Procurement documents</option>
                <option value="all">All authorized documents</option>
              </select>
            </label>
          )}
          <label>
            Repository folder filter
            <select
              aria-label="Repository folder filter"
              name="folderId"
              defaultValue=""
            >
              <option value="">All folders</option>
              {(repo?.folders ?? []).map((fld) => (
                <option key={fld.id} value={fld.id}>
                  {fld.code} · {fld.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            Document classification filter
            <select
              aria-label="Document classification filter"
              name="classification"
              defaultValue=""
            >
              <option value="">All types</option>
              {Object.entries(classificationLabels).map(([val, label]) => (
                <option key={val} value={val}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <button disabled={search.loading}>Search documents</button>
        </form>
        {search.loading && <p role="status">Searching documents…</p>}
        {search.error && <p role="alert">{search.error}</p>}
        {search.page && !search.page.results.length && (
          <p>No matching documents.</p>
        )}
        {search.page?.results.map((r) => (
          <article
            className="task"
            aria-label={r.name + " R" + r.revision}
            key={r.id + "/" + r.revision}
          >
            <small>
              {r.revision === r.current_revision
                ? "Current issue"
                : "Superseded"}{" "}
              · Revision {r.revision}
              {r.folder_code ? ` · Folder ${r.folder_code}` : ""}
              {r.classification
                ? ` · ${classificationLabels[r.classification] ?? r.classification}`
                : ""}
              {(r.controlled_copy_count ?? 0) > 0
                ? ` · ${r.controlled_copy_count} controlled copy set(s)`
                : ""}
            </small>
            <h3>{r.name}</h3>
            <p>
              {r.issuer} · {new Date(r.issued_at).toLocaleDateString()} ·{" "}
              {r.audience === "procurement" ? "Procurement" : "Project"}
              {r.discipline ? ` · ${r.discipline}` : ""}
            </p>
            {r.revision < r.current_revision && (
              <p role="note">
                Superseded protection active: Revision {r.revision} cannot be
                issued for active site instructions (Current: R
                {r.current_revision}).
              </p>
            )}
            {r.media_type === "application/pdf" && r.page_count ? (
              <PdfPages
                path={base + "/" + r.id + "/" + r.revision}
                name={r.name}
                pages={r.page_count}
              />
            ) : (
              <a
                target="_blank"
                rel="noreferrer"
                href={base + "/" + r.id + "/" + r.revision}
              >
                Open drawing ↗
              </a>
            )}
          </article>
        ))}
        {search.page?.next && (
          <button disabled={search.loading} onClick={() => void search.more()}>
            Load more documents
          </button>
        )}
      </section>
      {manager && !!search.page && (
        <section>
          <form onSubmit={issue}>
            <h2>Issue drawing</h2>
            <label>
              Drawing name
              <input
                required
                name="name"
                maxLength={140}
                list="drawing-names"
              />
            </label>
            <datalist id="drawing-names">
              {Array.from(new Set(rows?.map((x) => x.name))).map((n) => (
                <option key={n}>{n}</option>
              ))}
            </datalist>
            <label>
              PDF, JPEG or PNG file
              <input
                required
                type="file"
                name="file"
                accept="application/pdf,image/jpeg,image/png"
              />
            </label>
            <p>Use an existing drawing name to issue its next revision.</p>
            <button disabled={busy || rows === null}>Issue revision</button>
            {rows === null && !error && (
              <p role="status">Loading issued revisions…</p>
            )}
            {rows === null && error && (
              <button
                type="button"
                onClick={() => {
                  setError("");
                  void reload().catch((e) => setError(e.message));
                }}
              >
                Reload issued revisions
              </button>
            )}
            {issued && <p role="status">{issued}</p>}
          </form>
        </section>
      )}
      {repo?.manager && (
        <ContractorDeliveries
          project={project}
          documents={repo.documents}
          request={request}
        />
      )}
      {repo && (
        <section aria-label="Document repository filing and controlled distribution">
          <h2>Repository folders &amp; controlled distribution</h2>
          {repoStatus && <p role="status">{repoStatus}</p>}
          {repo.manager && (
            <>
              <details className="safety-entry">
                <summary>Create repository folder</summary>
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    const f = new FormData(e.currentTarget);
                    void postRepo(
                      "/folders",
                      {
                        operation: crypto.randomUUID(),
                        code: String(f.get("code") ?? "").trim(),
                        name: String(f.get("folderName") ?? "").trim(),
                        classification: String(
                          f.get("folderClass") ?? "general",
                        ),
                        audience: String(f.get("folderAudience") ?? "project"),
                      },
                      "Repository folder created.",
                    );
                    e.currentTarget.reset();
                  }}
                >
                  <label>
                    Folder code
                    <input name="code" maxLength={32} required />
                  </label>
                  <label>
                    Folder name
                    <input name="folderName" maxLength={120} required />
                  </label>
                  <label>
                    Folder classification
                    <select
                      aria-label="Folder classification"
                      name="folderClass"
                      defaultValue="drawing"
                    >
                      {Object.entries(classificationLabels).map(
                        ([val, lbl]) => (
                          <option key={val} value={val}>
                            {lbl}
                          </option>
                        ),
                      )}
                    </select>
                  </label>
                  <label>
                    Folder audience
                    <select
                      aria-label="Folder audience"
                      name="folderAudience"
                      defaultValue="project"
                    >
                      <option value="project">Project team</option>
                      <option value="procurement">Procurement managers</option>
                    </select>
                  </label>
                  <button disabled={busy}>Save folder</button>
                </form>
              </details>
              {repo.folders.length > 0 && repo.documents.length > 0 && (
                <details className="safety-entry">
                  <summary>File document in repository</summary>
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      const f = new FormData(e.currentTarget);
                      void postRepo(
                        "/filing",
                        {
                          operation: crypto.randomUUID(),
                          documentId: String(f.get("documentId") ?? ""),
                          folderId: String(f.get("folderId") ?? ""),
                          classification: String(
                            f.get("filingClass") ?? "general",
                          ),
                          discipline: String(f.get("discipline") ?? "").trim(),
                          managersOnly: f.get("managersOnly") === "on",
                          note: String(f.get("filingNote") ?? "").trim(),
                        },
                        "Document repository filing saved.",
                      );
                      e.currentTarget.reset();
                    }}
                  >
                    <label>
                      Document to file
                      <select
                        aria-label="Document to file"
                        name="documentId"
                        required
                        defaultValue=""
                      >
                        <option value="" disabled>
                          Select document
                        </option>
                        {repo.documents.map((doc) => (
                          <option key={doc.id} value={doc.id}>
                            {doc.name} · R{doc.current_revision}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      Target folder
                      <select
                        aria-label="Target folder"
                        name="folderId"
                        required
                        defaultValue=""
                      >
                        <option value="" disabled>
                          Select folder
                        </option>
                        {repo.folders.map((fld) => (
                          <option key={fld.id} value={fld.id}>
                            {fld.code} · {fld.name} ({fld.audience})
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      Filing classification
                      <select
                        aria-label="Filing classification"
                        name="filingClass"
                        defaultValue="work_instruction"
                      >
                        {Object.entries(classificationLabels).map(
                          ([val, lbl]) => (
                            <option key={val} value={val}>
                              {lbl}
                            </option>
                          ),
                        )}
                      </select>
                    </label>
                    <label>
                      Discipline
                      <input
                        name="discipline"
                        defaultValue="Civil"
                        maxLength={64}
                        required
                      />
                    </label>
                    <label>
                      <input type="checkbox" name="managersOnly" />
                      Restrict filing to managers
                    </label>
                    <label>
                      Filing note
                      <input name="filingNote" maxLength={1000} required />
                    </label>
                    <button disabled={busy}>File document</button>
                  </form>
                </details>
              )}
              {repo.documents.length > 0 && repo.members.length > 0 && (
                <details className="safety-entry">
                  <summary>Issue controlled copy distribution</summary>
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      const f = new FormData(e.currentTarget);
                      const [documentId, revStr] = String(
                        f.get("distDoc") ?? "",
                      ).split("/");
                      const recipients = f.getAll("distMember").map(String);
                      if (!documentId || !recipients.length) {
                        setError(
                          "Select a current document and at least one recipient.",
                        );
                        return;
                      }
                      void postRepo(
                        "/controlled-distributions",
                        {
                          operation: crypto.randomUUID(),
                          documentId,
                          documentRevision: Number(revStr),
                          copySeries: String(f.get("copySeries") ?? "").trim(),
                          purpose: String(
                            f.get("distPurpose") ?? "work_instruction",
                          ),
                          instruction: String(
                            f.get("distInstruction") ?? "",
                          ).trim(),
                          acknowledgeBy: String(f.get("ackBy") ?? ""),
                          recipients,
                        },
                        "Controlled copy distribution issued.",
                      );
                      e.currentTarget.reset();
                    }}
                  >
                    <label>
                      Current document revision
                      <select
                        aria-label="Current document revision"
                        name="distDoc"
                        required
                        defaultValue=""
                      >
                        <option value="" disabled>
                          Select current document
                        </option>
                        {repo.documents.map((doc) => (
                          <option
                            key={doc.id}
                            value={doc.id + "/" + doc.current_revision}
                          >
                            {doc.name} · Current R{doc.current_revision}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      Copy series code
                      <input
                        name="copySeries"
                        maxLength={48}
                        placeholder="CC-WI-01"
                        required
                      />
                    </label>
                    <label>
                      Distribution purpose
                      <select
                        aria-label="Distribution purpose"
                        name="distPurpose"
                        defaultValue="work_instruction"
                      >
                        <option value="work_instruction">
                          Work instruction
                        </option>
                        <option value="construction">For construction</option>
                        <option value="inspection">Inspection reference</option>
                        <option value="record">Controlled record</option>
                      </select>
                    </label>
                    <label>
                      Acknowledge by date
                      <input name="ackBy" type="date" required />
                    </label>
                    <label>
                      Distribution instruction
                      <textarea
                        name="distInstruction"
                        maxLength={2000}
                        required
                      />
                    </label>
                    <fieldset className="submittal-files">
                      <legend>Controlled recipients</legend>
                      {repo.members.map((m) => (
                        <label key={m.id}>
                          <input
                            type="checkbox"
                            name="distMember"
                            value={m.id}
                          />
                          {m.name} ({m.role})
                        </label>
                      ))}
                    </fieldset>
                    <button disabled={busy}>Issue controlled copy</button>
                  </form>
                </details>
              )}
            </>
          )}
          <h3>Controlled distributions</h3>
          {!repo.distributions.length && (
            <p>No controlled copy distributions issued yet.</p>
          )}
          {repo.distributions.map((dist) => (
            <article
              key={dist.id}
              className="safety-entry"
              aria-label={"Controlled copy " + dist.copy_series}
            >
              <h4>
                {dist.copy_series} · {dist.document_name} R
                {dist.document_revision}
              </h4>
              <p>
                {dist.withdrawn_at
                  ? `Withdrawn (${dist.withdrawal_reason})`
                  : dist.superseded
                    ? `SUPERSEDED — R${dist.document_revision} replaced by R${dist.current_revision}. Do not use for active site work.`
                    : `Active controlled copy · ${dist.acknowledged_count} of ${dist.recipient_count} read receipts`}
              </p>
              {!dist.withdrawn_at && !dist.superseded && (
                <>
                  <p>{dist.instruction}</p>
                  <a
                    href={
                      base + "/controlled-distributions/" + dist.id + "/file"
                    }
                    download
                  >
                    Download active controlled copy
                  </a>
                </>
              )}
              <ul>
                {repo.recipients
                  .filter((rc) => rc.distribution_id === dist.id)
                  .map((rc) => (
                    <li key={rc.member_id}>
                      {rc.copy_label} · {rc.name} ·{" "}
                      {rc.acknowledged_at
                        ? `Read confirmed (${rc.note})`
                        : "Pending read receipt"}
                      {!rc.active && " · Revoked"}
                    </li>
                  ))}
              </ul>
              {dist.can_acknowledge && (
                <button
                  disabled={busy}
                  onClick={() => void confirmReceipt(dist)}
                >
                  Confirm controlled receipt
                </button>
              )}
              {repo.manager && !dist.withdrawn_at && (
                <button
                  disabled={busy}
                  onClick={() =>
                    void postRepo(
                      "/controlled-distributions/" + dist.id + "/withdraw",
                      {
                        operation: crypto.randomUUID(),
                        reason:
                          "Controlled distribution withdrawn by document control",
                      },
                      "Controlled copy withdrawn.",
                    )
                  }
                >
                  Withdraw controlled copy
                </button>
              )}
            </article>
          ))}
        </section>
      )}
      {error && <p role="alert">{error}</p>}
    </div>
  );
}
