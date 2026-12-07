"use client";
import { useEffect, useState, type FormEvent } from "react";
import { useDocumentSearch } from "../../../packages/sync/use-document-search";
import type {
  RevisionScope,
  DocumentAudience,
} from "../../../packages/contracts/document-search";
import PdfPages from "./pdf-pages";
import { readImage } from "./read-image";
import type { Drawing } from "../../../packages/contracts/views";
export default function Drawings({
  project,
  manager,
}: {
  project: string;
  manager: boolean;
}) {
  const base = "/v1/projects/" + project + "/documents";
  const search = useDocumentSearch(base);
  const [rows, setRows] = useState<Drawing[] | null>(null),
    [error, setError] = useState(""),
    [issued, setIssued] = useState(""),
    [busy, setBusy] = useState(false);
  async function reload() {
    const res = await fetch(base + "?includePdf=true", { cache: "no-store" });
    if (!res.ok) {
      setRows(null);
      throw Error("Cannot load drawing register.");
    }
    setRows(await res.json());
  }
  useEffect(() => {
    if (manager) void reload().catch((e) => setError(e.message));
  }, [base, manager]);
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
  return (
    <div className="columns">
      <section>
        <h2>Drawing register</h2>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            void search.search({
              text: String(f.get("query") ?? ""),
              status: f.get("status") as RevisionScope,
              audience: (f.get("audience") ?? "project") as DocumentAudience,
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
            </small>
            <h3>{r.name}</h3>
            <p>
              {r.issuer} · {new Date(r.issued_at).toLocaleDateString()} ·{" "}
              {r.audience === "procurement" ? "Procurement" : "Project"}
            </p>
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
      {error && <p role="alert">{error}</p>}
    </div>
  );
}
