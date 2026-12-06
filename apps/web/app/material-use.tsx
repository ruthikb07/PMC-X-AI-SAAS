"use client";
import { useEffect, useRef, useState, type FormEvent } from "react";
import type { Request } from "./rfqs";
type Issue = {
  issue_id: string;
  number: number;
  reference: string;
  source_code: string;
  batch: string;
  issued_on: string;
  package_name: string;
  code: string;
  unit: string;
  issued: string;
  installed: string;
  wasted: string;
  returned: string;
  remaining: string;
};
type Entry = {
  id: string;
  issue_id: string;
  reference: string;
  work_date: string;
  installed: string;
  wasted: string;
  particulars: string;
  waste_reason: string;
  recorder: string;
  reversal_reason: string | null;
  reversed_by: string | null;
  reversed_at: string | null;
};
type ReturnSlip = {
  id: string;
  number: number;
  issue_id: string;
  quantity: string;
  reference: string;
  reason: string;
  warehouse_code: string;
  warehouse_name: string;
  warehouse_revision: number;
  posted_at: string;
  receiver: string;
};
type Register = {
  manager: boolean;
  issues: Issue[];
  entries: Entry[];
  returns: ReturnSlip[];
};
const today = () => new Date().toISOString().slice(0, 10);
export default function MaterialUse({
  project,
  request,
  stores,
  onStockChange,
}: {
  project: string;
  request: Request;
  stores: { code: string; name: string; revision: number }[];
  onStockChange: () => Promise<void>;
}) {
  const url = "/v1/projects/" + project + "/material-use";
  const [data, setData] = useState<Register | null>(null),
    [busy, setBusy] = useState(true),
    [error, setError] = useState(""),
    [notice, setNotice] = useState(""),
    [issueId, setIssueId] = useState("");
  const [returning, setReturning] = useState(false);
  const alive = useRef(false),
    last = useRef<{ key: string; operation: string } | null>(null);
  async function run(write?: () => Promise<string>) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const message = await write?.();
      const next = await request<Register>(url);
      if (alive.current) {
        setData(next);
        setIssueId("");
        last.current = null;
        setNotice(message ?? "");
      }
    } catch (e) {
      if (alive.current) {
        if ([401, 403, 404].includes((e as { status: number }).status))
          setData(null);
        setError((e as Error).message);
      }
    } finally {
      if (alive.current) setBusy(false);
    }
  }
  useEffect(() => {
    alive.current = true;
    void run();
    return () => {
      alive.current = false;
    };
  }, [url, request]);
  const issue = data?.issues.find((i) => i.issue_id === issueId);
  function record(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !issue) return;
    const form = event.currentTarget,
      f = new FormData(form);
    const destination = stores.find((s) => s.code === f.get("warehouse"));
    const body = returning
      ? {
          issue: issueId,
          reference: f.get("reference"),
          reason: f.get("reason"),
          quantity: f.get("quantity"),
          warehouse: destination?.code,
          warehouseRevision: destination?.revision,
        }
      : {
          issue: issueId,
          reference: f.get("reference"),
          workDate: f.get("workDate"),
          installed: f.get("installed") || "0",
          wasted: f.get("wasted") || "0",
          particulars: f.get("particulars"),
          wasteReason: f.get("reason") || "",
        };
    const key = JSON.stringify(body);
    if (last.current?.key !== key)
      last.current = { key, operation: crypto.randomUUID() };
    const operation = last.current.operation;
    void run(async () => {
      await request(returning ? url + "/returns" : url, { operation, ...body });
      if (returning) await onStockChange();
      form.reset();
      return returning
        ? "Unused material returned to warehouse."
        : "Material use recorded.";
    });
  }
  function reverse(event: FormEvent<HTMLFormElement>, id: string) {
    event.preventDefault();
    const reason = new FormData(event.currentTarget).get("reason");
    void run(async () => {
      await request(url + "/" + id + "/reverse", { reason });
      return "Reversal recorded and issue balance restored.";
    });
  }
  return (
    <section className="panel boq">
      <h2>Work-package material use</h2>
      <button disabled={busy} onClick={() => void run()}>
        Refresh material use
      </button>
      {busy && !data && <p>Loading issued quantities…</p>}
      {error && <p role="alert">{error}</p>}
      {notice && <p role="status">{notice}</p>}
      {data && (
        <>
          {data.issues.length ? (
            <table aria-label="Work-package quantities">
              <thead>
                <tr>
                  {[
                    "Issue and package",
                    "Material and batch",
                    "Issued",
                    "Installed",
                    "Wasted",
                    "Returned",
                    "Still with package",
                  ].map((h) => (
                    <th key={h}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {data.issues.map((i) => (
                  <tr key={i.issue_id}>
                    <td>
                      #{i.number} · {i.package_name}
                      <br />
                      {i.reference}
                    </td>
                    <td>
                      {i.code} · {i.batch || "Unspecified"}
                      <br />
                      {i.source_code}
                    </td>
                    <td>
                      {i.issued} {i.unit}
                    </td>
                    <td>
                      {i.installed} {i.unit}
                    </td>
                    <td>
                      {i.wasted} {i.unit}
                    </td>
                    <td>
                      {i.returned} {i.unit}
                    </td>
                    <td>
                      {i.remaining} {i.unit}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <p>Issue a warehouse lot to a work package to record its use.</p>
          )}
          {data.issues.some((i) => /[1-9]/.test(i.remaining)) && (
            <form onSubmit={record}>
              <label>
                Package activity
                <select
                  aria-label="Package activity"
                  value={returning ? "return" : "use"}
                  onChange={(e) => setReturning(e.target.value === "return")}
                >
                  <option value="use">Record installation and wastage</option>
                  <option value="return">Return unused material</option>
                </select>
              </label>
              <label>
                Package issue
                <select
                  aria-label="Package issue"
                  required
                  value={issueId}
                  onChange={(e) => setIssueId(e.target.value)}
                >
                  <option value="">Select issue</option>
                  {data.issues
                    .filter((i) => /[1-9]/.test(i.remaining))
                    .map((i) => (
                      <option key={i.issue_id} value={i.issue_id}>
                        #{i.number} · {i.reference} · {i.package_name} ·{" "}
                        {i.code} · {i.batch || "Unspecified"}
                      </option>
                    ))}
                </select>
              </label>
              {returning ? (
                <>
                  <label>
                    Return warehouse
                    <select
                      name="warehouse"
                      aria-label="Return warehouse"
                      defaultValue=""
                      required
                    >
                      <option value="">Select receiving warehouse</option>
                      {stores.map((s) => (
                        <option key={s.code} value={s.code}>
                          {s.code} · {s.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Unused quantity
                    <input
                      type="number"
                      name="quantity"
                      min="0.001"
                      step="0.001"
                      required
                      max={issue?.remaining}
                    />
                  </label>
                  <label>
                    Return slip reference
                    <input name="reference" required maxLength={140} />
                  </label>
                  <label>
                    Reason for return
                    <input name="reason" required maxLength={600} />
                  </label>
                  <button disabled={busy || !issue}>
                    Post material return
                  </button>
                </>
              ) : (
                <>
                  <label>
                    Work date (UTC)
                    <input
                      type="date"
                      name="workDate"
                      min={issue?.issued_on}
                      max={today()}
                      defaultValue={today()}
                      required
                    />
                  </label>
                  <label>
                    Site record reference
                    <input name="reference" required maxLength={140} />
                  </label>
                  <label>
                    Installed quantity
                    <input
                      type="number"
                      name="installed"
                      min="0"
                      step="0.001"
                      max={issue?.remaining}
                    />
                  </label>
                  <label>
                    Wasted quantity
                    <input
                      type="number"
                      name="wasted"
                      min="0"
                      step="0.001"
                      max={issue?.remaining}
                    />
                  </label>
                  <label>
                    Work performed
                    <input name="particulars" required maxLength={600} />
                  </label>
                  <label>
                    Reason for wastage
                    <input name="reason" maxLength={600} />
                  </label>
                  <button disabled={busy || !issue}>Record material use</button>
                </>
              )}
            </form>
          )}
          {data.returns.map((r) => {
            const origin = data.issues.find((i) => i.issue_id === r.issue_id)!;
            return (
              <article key={r.id}>
                <h3>
                  Return {r.number} · {r.reference}
                </h3>
                <p>
                  {origin.package_name} · Issue {origin.number} →{" "}
                  {r.warehouse_code} · {r.warehouse_name}
                </p>
                <p>
                  {origin.code} · {origin.batch || "Unspecified batch"} ·{" "}
                  {r.quantity} {origin.unit} returned
                </p>
                <p>{r.reason}</p>
                <small>
                  {r.receiver} · {new Date(r.posted_at).toLocaleString()}
                </small>
              </article>
            );
          })}
          {data.entries.map((e) => {
            const origin = data.issues.find((i) => i.issue_id === e.issue_id)!;
            return (
              <article key={e.id}>
                <h3>{e.reference}</h3>
                <p>
                  {origin.package_name} · Issue {origin.number} ·{" "}
                  {origin.source_code} · {origin.code} ·{" "}
                  {origin.batch || "Unspecified batch"}
                </p>
                <p>
                  {e.installed} {origin.unit} installed · {e.wasted}{" "}
                  {origin.unit} wasted
                </p>
                <p>{e.particulars}</p>
                {e.waste_reason && <p>Waste reason · {e.waste_reason}</p>}
                <small>
                  {e.work_date} · {e.recorder}
                </small>
                {e.reversal_reason ? (
                  <p>
                    Reversed · {e.reversal_reason} · {e.reversed_by} ·{" "}
                    {new Date(e.reversed_at!).toLocaleString()}
                  </p>
                ) : (
                  data.manager && (
                    <details>
                      <summary>Reverse entry {e.reference}</summary>
                      <form onSubmit={(event) => reverse(event, e.id)}>
                        <label>
                          Reason for reversal
                          <input name="reason" required maxLength={600} />
                        </label>
                        <button disabled={busy}>Post reversal</button>
                      </form>
                    </details>
                  )
                )}
              </article>
            );
          })}
        </>
      )}
    </section>
  );
}
