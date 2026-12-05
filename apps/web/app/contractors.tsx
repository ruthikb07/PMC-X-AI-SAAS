"use client";
import { useEffect, useRef, useState, type FormEvent } from "react";

type Profile = {
  id: string;
  code: string;
  name: string;
  trade: string;
  contact_email: string;
  active: boolean;
  revision: number;
  recorded_at: string;
};
type Request = <T>(url: string, body?: unknown) => Promise<T>;

export default function ProjectDirectory({
  kind = "contractor",
  project,
  request,
}: {
  kind?: "supplier" | "contractor";
  project: string;
  request: Request;
}) {
  const url = "/v1/projects/" + project + "/" + kind + "s";
  const title = kind === "supplier" ? "Supplier" : "Contractor";
  const [directory, setDirectory] = useState<Profile[] | null>(null);
  const [history, setHistory] = useState<Profile[]>([]);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [notice, setNotice] = useState("");
  const [formKey, setFormKey] = useState(0);
  const prior = history[0];
  const pending = useRef<{ signature: string; operation: string } | null>(null);
  useEffect(() => {
    let current = true;
    request<Profile[]>(url)
      .then((rows) => {
        if (current) setDirectory(rows);
      })
      .catch((e) => {
        if (current) setError(e.message);
      });
    return () => {
      current = false;
    };
  }, [url, request]);
  async function load(id?: string) {
    const rows = await request<Profile[]>(url);
    const revisions = id
      ? await request<Profile[]>(url + "/" + id + "/history")
      : [];
    setDirectory(rows);
    setHistory(revisions);
    setFormKey((k) => k + 1);
  }
  async function act(fn: () => Promise<void>) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await fn();
    } catch (e) {
      if ([401, 403, 404].includes((e as { status?: number }).status ?? 0)) {
        setDirectory(null);
        setHistory([]);
      }
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fields = new FormData(e.currentTarget);
    const data = {
      code: fields.get("code"),
      name: fields.get("name"),
      trade: fields.get("trade"),
      contact_email: fields.get("email"),
      active: fields.get("status") === "active",
      expectedRevision: prior?.revision ?? 0,
    };
    const signature = JSON.stringify(data);
    if (pending.current?.signature !== signature)
      pending.current = { signature, operation: crypto.randomUUID() };
    const operation = pending.current.operation;
    void act(async () => {
      const saved = await request<{ id: string; revision: number }>(url, {
        operation,
        ...data,
      });
      await load(saved.id);
      pending.current = null;
      setNotice("Recorded revision " + saved.revision + ".");
    });
  }
  return (
    <section className="panel boq">
      <h2>{title} directory</h2>
      {error && <p role="alert">{error}</p>}
      {notice && <p role="status">{notice}</p>}
      <button disabled={busy} onClick={() => void act(() => load(prior?.id))}>
        Reload directory
      </button>
      {directory === null && !error && <p role="status">Loading {kind}s…</p>}
      {directory && (
        <>
          {directory.length === 0 ? (
            <p>No {kind}s recorded for this project.</p>
          ) : (
            <ul>
              {directory.map((row) => (
                <li key={row.id}>
                  <button
                    disabled={busy}
                    onClick={() => void act(() => load(row.id))}
                  >
                    {row.code} · {row.name}
                  </button>{" "}
                  {row.trade} · {row.active ? "Active" : "Inactive"}
                </li>
              ))}
            </ul>
          )}
          {prior && (
            <button
              disabled={busy}
              onClick={() => {
                setHistory([]);
                setError("");
                setNotice("");
                setFormKey((k) => k + 1);
              }}
            >
              New {kind}
            </button>
          )}
          <form key={formKey} onSubmit={submit}>
            <h3>
              {prior ? "Edit" : "Register"} {kind}
            </h3>
            <label>
              {title} code
              <input
                name="code"
                defaultValue={prior?.code}
                readOnly={!!prior}
                required
                maxLength={40}
                pattern="[A-Za-z0-9][A-Za-z0-9._\-]{0,39}"
              />
            </label>
            <label>
              {title} name
              <input
                name="name"
                defaultValue={prior?.name}
                required
                maxLength={160}
              />
            </label>
            <label>
              {kind === "supplier" ? "Supply category" : "Trade"}
              <input
                name="trade"
                defaultValue={prior?.trade}
                required
                maxLength={120}
              />
            </label>
            <label>
              Contact email (optional)
              <input
                name="email"
                defaultValue={prior?.contact_email}
                type="email"
                maxLength={254}
              />
            </label>
            <label>
              {title} status
              <select
                name="status"
                defaultValue={prior?.active === false ? "inactive" : "active"}
              >
                <option value="active">Active</option>
                <option value="inactive">Inactive</option>
              </select>
            </label>
            <button disabled={busy}>Save {kind} profile</button>
          </form>
          {prior && (
            <>
              <h3>Profile history</h3>
              <ol>
                {history.map((r) => (
                  <li key={r.revision}>
                    Revision {r.revision} · {r.name} · {r.trade} ·{" "}
                    {r.active ? "Active" : "Inactive"}
                    {r.contact_email && " · " + r.contact_email} ·{" "}
                    {new Date(r.recorded_at).toLocaleString()}
                  </li>
                ))}
              </ol>
            </>
          )}
        </>
      )}
    </section>
  );
}
