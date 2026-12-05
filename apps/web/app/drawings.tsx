"use client";
import { useEffect, useState, type FormEvent } from "react";
import type { Drawing } from "../../../packages/contracts/views";
export default function Drawings({
  project,
  manager,
}: {
  project: string;
  manager: boolean;
}) {
  const base = "/v1/projects/" + project + "/documents";
  const [rows, setRows] = useState<Drawing[]>([]),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  async function reload() {
    const res = await fetch(base, { cache: "no-store" });
    if (!res.ok) throw Error("Cannot load drawing register.");
    setRows(await res.json());
  }
  useEffect(() => {
    void reload().catch((e) => setError(e.message));
  }, [base]);
  async function issue(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setError("");
    const form = e.currentTarget;
    try {
      const fields = new FormData(form),
        file = fields.get("file") as File,
        name = String(fields.get("name")).trim();
      if (!file.size || file.size > 4500000)
        throw Error("Choose a JPEG or PNG up to 4.5 MB.");
      const image = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result).split(",")[1]);
        reader.onerror = () => reject(Error("Cannot read file."));
        reader.readAsDataURL(file);
      });
      const expectedRevision = rows.find((r) => r.name === name)?.revision ?? 0;
      const res = await fetch(base, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, image, expectedRevision }),
      });
      if (!res.ok) throw Error((await res.json()).message ?? "Issue failed.");
      form.reset();
      await reload();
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
        {!rows.length && <p>No drawings issued.</p>}
        {rows.map((r, i) => (
          <div className="task" key={r.id + r.revision}>
            <small>
              {rows[i - 1]?.id === r.id ? "Superseded" : "Current issue"} ·
              Revision {r.revision}
            </small>
            <h3>{r.name}</h3>
            <a
              target="_blank"
              rel="noreferrer"
              href={base + "/" + r.id + "/" + r.revision}
            >
              Open drawing ↗
            </a>
          </div>
        ))}
      </section>
      {manager && (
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
              {Array.from(new Set(rows.map((x) => x.name))).map((n) => (
                <option key={n}>{n}</option>
              ))}
            </datalist>
            <label>
              JPEG or PNG file
              <input
                required
                type="file"
                name="file"
                accept="image/jpeg,image/png"
              />
            </label>
            <p>Use an existing drawing name to issue its next revision.</p>
            <button disabled={busy}>Issue revision</button>
          </form>
        </section>
      )}
      {error && <p role="alert">{error}</p>}
    </div>
  );
}
