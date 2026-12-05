"use client";
import { useEffect, useRef, useState, type FormEvent } from "react";
import type { Material } from "../../../packages/contracts/views";
type Request = <T>(path: string, body?: unknown) => Promise<T>;
export default function Materials({
  project,
  manager,
  request,
}: {
  project: string;
  manager: boolean;
  request: Request;
}) {
  const url = "/v1/projects/" + project + "/materials";
  const [rows, setRows] = useState<Material[] | null>(null),
    [history, setHistory] = useState<Material[]>([]),
    [filter, setFilter] = useState(""),
    [editor, setEditor] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [notice, setNotice] = useState("");
  const key = useRef<{ signature: string; operation: string } | null>(null),
    current = history[0];
  useEffect(() => {
    let live = true;
    request<Material[]>(url)
      .then((r) => {
        if (live) setRows(r);
      })
      .catch((e) => {
        if (live) setError(e.message);
      });
    return () => {
      live = false;
    };
  }, [url, request]);
  async function refresh(id?: string) {
    const [list, revisions] = await Promise.all([
      request<Material[]>(url),
      id
        ? request<Material[]>(url + "/" + id + "/history")
        : Promise.resolve([]),
    ]);
    setRows(list);
    setHistory(revisions);
    setEditor(false);
  }
  async function act(fn: () => Promise<void>) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await fn();
    } catch (e) {
      if ([401, 403, 404].includes((e as { status?: number }).status ?? 0)) {
        setRows(null);
        setHistory([]);
        setEditor(false);
      }
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fields = Object.fromEntries(new FormData(e.currentTarget));
    const body = {
        ...fields,
        active: fields.active === "true",
        material: current?.id,
        expectedRevision: current?.revision ?? 0,
      },
      signature = JSON.stringify(body);
    if (key.current?.signature !== signature)
      key.current = { signature, operation: crypto.randomUUID() };
    const operation = key.current.operation;
    void act(async () => {
      const saved = await request<{ id: string; revision: number }>(url, {
        ...body,
        operation,
      });
      await refresh(saved.id);
      key.current = null;
      setNotice("Material revision " + saved.revision + " saved.");
    });
  }
  const search = filter.trim().toLocaleLowerCase(),
    visible =
      rows?.filter((m) =>
        [m.code, m.name, m.category, m.specification].some((s) =>
          s.toLocaleLowerCase().includes(search),
        ),
      ) ?? [];
  return (
    <section className="panel boq">
      <h2>Project material register</h2>
      {error && <p role="alert">{error}</p>}
      {notice && <p role="status">{notice}</p>}
      <button
        disabled={busy}
        onClick={() => void act(() => refresh(current?.id))}
      >
        Refresh materials
      </button>
      {!rows && !error && <p role="status">Loading materials…</p>}
      {rows && (
        <>
          <label>
            Find material
            <input
              type="search"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
            />
          </label>
          {!visible.length && (
            <p>
              {rows.length
                ? "No matching materials."
                : "No materials registered for this project."}
            </p>
          )}
          {visible.length > 0 && (
            <div className="boq-ledger">
              <table aria-label="Project materials">
                <thead>
                  <tr>
                    {["Material", "Category", "Stock unit", "Status"].map(
                      (h) => (
                        <th key={h}>{h}</th>
                      ),
                    )}
                  </tr>
                </thead>
                <tbody>
                  {visible.map((m) => (
                    <tr key={m.id}>
                      <td>
                        <button
                          disabled={busy}
                          onClick={() => void act(() => refresh(m.id))}
                        >
                          {m.code} · {m.name}
                        </button>
                      </td>
                      <td>{m.category}</td>
                      <td>{m.unit}</td>
                      <td>{m.active ? "Active" : "Inactive"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {manager && (
            <button
              disabled={busy}
              onClick={() => {
                setHistory([]);
                setEditor(true);
                setError("");
                setNotice("");
              }}
            >
              Register material
            </button>
          )}
          {current && manager && !editor && (
            <button disabled={busy} onClick={() => setEditor(true)}>
              Revise material
            </button>
          )}
          {manager && editor && (
            <form key={current?.id ?? "new"} onSubmit={save}>
              <fieldset disabled={busy}>
                <legend>
                  {current ? "Revise " + current.code : "New material"}
                </legend>
                <label>
                  Material code
                  <input
                    name="code"
                    required
                    maxLength={40}
                    defaultValue={current?.code}
                    readOnly={!!current}
                  />
                </label>
                <label>
                  Stock unit
                  <input
                    name="unit"
                    required
                    maxLength={20}
                    defaultValue={current?.unit}
                    readOnly={!!current}
                  />
                </label>
                <label>
                  Material name
                  <input
                    name="name"
                    required
                    maxLength={160}
                    defaultValue={current?.name}
                  />
                </label>
                <label>
                  Material category
                  <input
                    name="category"
                    required
                    maxLength={100}
                    defaultValue={current?.category}
                  />
                </label>
                <label>
                  Specification
                  <textarea
                    name="specification"
                    maxLength={2000}
                    defaultValue={current?.specification}
                  />
                </label>
                <label>
                  Material status
                  <select
                    name="active"
                    defaultValue={current?.active === false ? "false" : "true"}
                  >
                    <option value="true">Active</option>
                    <option value="false">Inactive</option>
                  </select>
                </label>
                <button>Save material</button>
                <button type="button" onClick={() => setEditor(false)}>
                  Cancel editing
                </button>
              </fieldset>
            </form>
          )}
          {current && (
            <>
              <h3>{current.code} · Revision history</h3>
              {history.map((v) => (
                <article key={v.revision}>
                  <h4>
                    Revision {v.revision} · {v.name} ·{" "}
                    {v.active ? "Active" : "Inactive"}
                  </h4>
                  <p>
                    {v.category} · {v.unit}
                  </p>
                  {v.specification && <p>{v.specification}</p>}
                  <p>
                    {v.author} · {new Date(v.recorded_at).toLocaleString()}
                  </p>
                </article>
              ))}
            </>
          )}
        </>
      )}
    </section>
  );
}
