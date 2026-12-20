"use client";
import { useRef, useState } from "react";

type Preview = {
  count: number;
  total: string;
  sample: {
    code: string;
    description: string;
    unit: string;
    quantity: string;
    rate: string;
  }[];
};
export default function BoqImport({
  expanded,
  url,
  revision,
  currency,
  request,
  onImported,
}: {
  expanded?: boolean;
  url: string;
  revision: number;
  currency: string;
  request: <T>(path: string, body: unknown) => Promise<T>;
  onImported: () => Promise<void>;
}) {
  const [preview, setPreview] = useState<Preview | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const source = useRef<{
    filename: string;
    csv: string;
    operation: string;
  } | null>(null);
  async function inspect(file?: File) {
    setPreview(null);
    source.current = null;
    setError("");
    if (!file) return;
    setBusy(true);
    try {
      if (file.size > 2 * 1024 * 1024) throw Error("Choose a CSV up to 2 MiB.");
      const bytes = await file.arrayBuffer();
      let csv: string;
      try {
        csv = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(
          bytes,
        );
      } catch {
        throw Error("Save the file as UTF-8 CSV and try again.");
      }
      const data = { filename: file.name, csv };
      const validated = await request<Preview>(url + "/import-preview", data);
      source.current = { ...data, operation: crypto.randomUUID() };
      setPreview(validated);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function commit() {
    if (!source.current || !preview) return;
    setError("");
    setBusy(true);
    try {
      await request(url + "/imports", {
        ...source.current,
        expectedRevision: revision,
        currency,
      });
      await onImported();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <details className="boq-import" open={expanded || undefined}>
      <summary>Import BOQ from CSV</summary>
      <p>
        Each file supplies all items for a new draft revision. Use UTF-8 with
        the columns code, description, unit, quantity and rate.
      </p>
      <label>
        BOQ CSV file
        <input
          type="file"
          accept=".csv,text/csv"
          disabled={busy}
          onChange={(e) => void inspect(e.target.files?.[0])}
        />
      </label>
      {busy && <p role="status">Processing file…</p>}
      {error && <p role="alert">{error}</p>}
      {preview && (
        <>
          <p role="status">
            {preview.count} items · {currency} {preview.total}
          </p>
          <div className="boq-ledger">
            <table aria-label="CSV preview">
              <caption>First {preview.sample.length} items</caption>
              <thead>
                <tr>
                  {["Code", "Description", "Unit", "Quantity", "Rate"].map(
                    (h) => (
                      <th key={h} scope="col">
                        {h}
                      </th>
                    ),
                  )}
                </tr>
              </thead>
              <tbody>
                {preview.sample.map((l) => (
                  <tr key={l.code}>
                    <td>{l.code}</td>
                    <td>{l.description}</td>
                    <td>{l.unit}</td>
                    <td>{l.quantity}</td>
                    <td>{l.rate}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <button type="button" disabled={busy} onClick={() => void commit()}>
            Import as revision {revision + 1}
          </button>
        </>
      )}
    </details>
  );
}
