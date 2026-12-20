"use client";
import { useEffect, useRef, useState, type FormEvent } from "react";
import type { Request } from "./rfqs";
type Code = {
  code: string;
  revision: number;
  name: string;
  description: string;
  active: boolean;
  author: string;
};
type Register = {
  codes: Code[];
  baselines: { revision: number; currency: string; total: string }[];
};
type Ledger = {
  boq: number;
  revision: number;
  latest: number;
  currency: string;
  total: string;
  lines: {
    line_code: string;
    description: string;
    amount: string;
    cost_code: string | null;
    cost_name: string | null;
    cost_code_revision: number | null;
  }[];
  classified: string;
  unclassified: string;
  totals: { cost_code: string | null; amount: string }[];
  history: { revision: number; reason: string; author: string }[];
};
export default function CostCodes({
  project,
  request,
}: {
  project: string;
  request: Request;
}) {
  const url = "/v1/projects/" + project + "/cost-codes";
  const [data, setData] = useState<Register | null>(null),
    [ledger, setLedger] = useState<Ledger | null>(null);
  const [baseline, choose] = useState(0),
    [revision, version] = useState(""),
    [generation, reload] = useState(0);
  const [editor, edit] = useState<Code | "new" | null>(null),
    [line, pick] = useState(""),
    [filter, search] = useState("");
  const [error, fail] = useState(""),
    [notice, say] = useState(""),
    [busy, working] = useState(false);
  const retry = useRef<{ key: string; id: string } | null>(null);
  useEffect(() => {
    let live = true;
    setData(null);
    setLedger(null);
    edit(null);
    pick("");
    fail("");
    async function load() {
      const register = await request<Register>(url);
      const selected = baseline || register.baselines[0]?.revision;
      const book = selected
        ? await request<Ledger>(
            url +
              "/baselines/" +
              selected +
              (revision !== "" ? "?classification=" + revision : ""),
          )
        : null;
      if (live) {
        setData(register);
        setLedger(book);
      }
    }
    load().catch((e) => {
      if (live) fail(e.message);
    });
    return () => {
      live = false;
    };
  }, [request, url, baseline, revision, generation]);
  const current = (data?.codes ?? []).filter(
    (c, i, rows) => !i || rows[i - 1].code !== c.code,
  );
  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy || (!editor && (!ledger || !line))) return;
    const form = new FormData(e.currentTarget),
      v = (key: string) => String(form.get(key) ?? "").trim();
    let path = url,
      body: Record<string, unknown>;
    if (editor)
      body = {
        code: editor === "new" ? v("code") : editor.code,
        expectedRevision: editor === "new" ? 0 : editor.revision,
        name: v("name"),
        active: editor === "new" || v("status") === "active",
        description: v("description"),
      };
    else {
      path += "/classifications";
      const cost = current.find((c) => c.code === v("cost"));
      body = {
        boqRevision: ledger!.boq,
        expectedRevision: ledger!.revision,
        lineCode: line,
        costCode: cost?.code ?? null,
        costCodeRevision: cost?.revision ?? null,
        reason: v("reason"),
      };
    }
    const key = JSON.stringify([path, body]);
    if (retry.current?.key !== key)
      retry.current = { key, id: crypto.randomUUID() };
    working(true);
    fail("");
    say("");
    try {
      await request(path, { ...body, operation: retry.current.id });
      retry.current = null;
      say(editor ? "Cost code saved." : "Classification saved.");
      edit(null);
      pick("");
      version("");
      reload((n) => n + 1);
    } catch (e) {
      if ([401, 403, 404].includes((e as { status?: number }).status ?? 0)) {
        setData(null);
        setLedger(null);
        edit(null);
        pick("");
      }
      fail((e as Error).message);
    } finally {
      working(false);
    }
  }
  const initial = editor && editor !== "new" ? editor : null;
  return (
    <section className="panel">
      <h2>Project cost codes</h2>
      <button
        className="quiet"
        disabled={busy}
        onClick={() => reload((n) => n + 1)}
      >
        Refresh cost codes
      </button>
      {error && <p role="alert">{error}</p>}
      {notice && <p role="status">{notice}</p>}
      {!data && !error && <p role="status">Loading cost codes…</p>}
      {data && (
        <>
          {!editor && !line && (
            <button onClick={() => edit("new")}>Create cost code</button>
          )}
          {editor && (
            <form onSubmit={save}>
              <fieldset disabled={busy}>
                <legend>
                  {initial ? "Revise cost code" : "Create cost code"}
                </legend>
                <label>
                  Cost code
                  <input
                    name="code"
                    required
                    maxLength={40}
                    defaultValue={initial?.code}
                    readOnly={!!initial}
                  />
                </label>
                <label>
                  Cost code name
                  <input
                    name="name"
                    required
                    maxLength={160}
                    defaultValue={initial?.name}
                  />
                </label>
                <label>
                  Description
                  <textarea
                    name="description"
                    maxLength={1000}
                    defaultValue={initial?.description}
                  />
                </label>
                {initial && (
                  <label>
                    Status
                    <select
                      aria-label="Cost code status"
                      name="status"
                      defaultValue={initial.active ? "active" : "retired"}
                    >
                      <option value="active">Active</option>
                      <option value="retired">Retired</option>
                    </select>
                  </label>
                )}
                <button>Save cost code</button>
                <button type="button" onClick={() => edit(null)}>
                  Cancel
                </button>
              </fieldset>
            </form>
          )}
          {current.length === 0 && <p>No project cost codes recorded.</p>}
          {current.map((c) => (
            <article key={c.code} aria-label={"Cost code " + c.code}>
              <h3>
                {c.code} · {c.name}
              </h3>
              <p>
                {c.active ? "Active" : "Retired"} · R{c.revision}
              </p>
              {!editor && !line && (
                <button onClick={() => edit(c)}>Revise {c.code}</button>
              )}
              <details>
                <summary>Code revisions</summary>
                {data.codes
                  .filter((r) => r.code === c.code)
                  .map((r) => (
                    <p key={r.revision}>
                      R{r.revision} · {r.name} ·{" "}
                      {r.active ? "Active" : "Retired"} · {r.author}{" "}
                      {r.description}
                    </p>
                  ))}
              </details>
            </article>
          ))}
          {ledger ? (
            <>
              <h3>Approved BOQ classification</h3>
              <label>
                Approved BOQ
                <select
                  aria-label="Approved BOQ"
                  value={ledger.boq}
                  disabled={busy}
                  onChange={(e) => {
                    choose(Number(e.target.value));
                    version("");
                  }}
                >
                  {data.baselines.map((b) => (
                    <option key={b.revision} value={b.revision}>
                      Baseline {b.revision} · {b.currency} {b.total}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Classification history
                <select
                  aria-label="Classification history"
                  value={revision}
                  disabled={busy}
                  onChange={(e) => version(e.target.value)}
                >
                  <option value="">Current classification</option>
                  {ledger.history.map((h) => (
                    <option key={h.revision} value={h.revision}>
                      R{h.revision} · {h.author} · {h.reason}
                    </option>
                  ))}
                  <option value="0">Original unclassified baseline</option>
                </select>
              </label>
              <p>
                Approved total · {ledger.currency} {ledger.total}
              </p>
              <p>
                Classified · {ledger.currency} {ledger.classified}
              </p>
              <p>
                Unclassified · {ledger.currency} {ledger.unclassified}
              </p>
              {ledger.totals
                .filter((t) => t.cost_code !== null)
                .map((t) => (
                  <p key={t.cost_code ?? ""}>
                    {t.cost_code ?? "Unclassified"} · {ledger.currency}{" "}
                    {t.amount}
                  </p>
                ))}
              <label>
                Find BOQ line
                <input
                  value={filter}
                  onChange={(e) => search(e.target.value)}
                />
              </label>
              {ledger.lines
                .filter((l) =>
                  (l.line_code + " " + l.description)
                    .toLowerCase()
                    .includes(filter.trim().toLowerCase()),
                )
                .map((l) => (
                  <article
                    key={l.line_code}
                    aria-label={"BOQ line " + l.line_code}
                  >
                    <h4>
                      {l.line_code} · {l.description}
                    </h4>
                    <p>
                      {ledger.currency} {l.amount} ·{" "}
                      {l.cost_code
                        ? l.cost_code +
                          " · " +
                          l.cost_name +
                          " R" +
                          l.cost_code_revision
                        : "Unclassified"}
                    </p>
                    {!editor && !line && revision === "" && (
                      <button onClick={() => pick(l.line_code)}>
                        Classify {l.line_code}
                      </button>
                    )}
                    {line === l.line_code && (
                      <form onSubmit={save}>
                        <fieldset disabled={busy}>
                          <label>
                            Assign cost code
                            <select
                              aria-label="Assign cost code"
                              required
                              name="cost"
                              defaultValue=""
                            >
                              <option disabled value="">
                                Select classification
                              </option>
                              <option value=":none">Unclassified</option>
                              {current
                                .filter((c) => c.active)
                                .map((c) => (
                                  <option key={c.code} value={c.code}>
                                    {c.code} · {c.name}
                                  </option>
                                ))}
                            </select>
                          </label>
                          <label>
                            Classification reason
                            <textarea name="reason" required maxLength={800} />
                          </label>
                          <button>Save classification</button>
                          <button type="button" onClick={() => pick("")}>
                            Cancel
                          </button>
                        </fieldset>
                      </form>
                    )}
                  </article>
                ))}
            </>
          ) : (
            <p>Approve a BOQ baseline to classify its lines.</p>
          )}
        </>
      )}
    </section>
  );
}
