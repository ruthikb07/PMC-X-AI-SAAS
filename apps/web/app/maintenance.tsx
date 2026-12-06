"use client";
import { useEffect, useRef, useState, type FormEvent } from "react";
import type { Request } from "./rfqs";
type RecordRow = {
  reference: string;
  revision: number;
  asset: string;
  asset_revision: number;
  machine_name: string;
  kind: "preventive" | "corrective";
  due_on: string;
  scope: string;
  status: "scheduled" | "completed" | "cancelled";
  performed_on: string | null;
  work_done: string | null;
  technician: string | null;
  reason: string;
  shift_ref: string | null;
  shift_revision: number | null;
  down: number | null;
  downtime_reason: string | null;
  downtime_on: string | null;
  author: string;
  superseded: boolean;
  overdue: boolean;
  can_complete: boolean;
};
type Data = {
  asset: string | null;
  manager: boolean;
  assets: { asset: string; name: string }[];
  records: RecordRow[];
  shifts: {
    reference: string;
    revision: number;
    work_date: string;
    down: number;
    downtime_reason: string;
  }[];
};
type Save = (body: Record<string, unknown>) => void;
function fields(e: FormEvent<HTMLFormElement>) {
  e.preventDefault();
  return new FormData(e.currentTarget);
}
function Schedule({
  asset,
  row,
  save,
}: {
  asset: string;
  row?: RecordRow;
  save: Save;
}) {
  return (
    <form
      onSubmit={(e) => {
        const f = fields(e);
        save({
          action: "schedule",
          reference: row?.reference ?? f.get("reference"),
          asset,
          expectedRevision: row?.revision ?? 0,
          kind: f.get("kind"),
          dueOn: f.get("due"),
          scope: f.get("scope"),
          reason: f.get("reason"),
        });
      }}
    >
      <fieldset>
        <legend>{row ? "Revise service plan" : "Schedule service"}</legend>
        {!row && (
          <label>
            Service reference
            <input required name="reference" maxLength={40} />
          </label>
        )}
        <label>
          Maintenance type
          <select
            aria-label="Maintenance type"
            name="kind"
            defaultValue={row?.kind}
          >
            <option value="preventive">Preventive</option>
            <option value="corrective">Corrective</option>
          </select>
        </label>
        <label>
          Planned service date
          <input name="due" type="date" defaultValue={row?.due_on} required />
        </label>
        <label>
          Planned service work
          <input
            name="scope"
            maxLength={600}
            defaultValue={row?.scope}
            required
          />
        </label>
        <label>
          Scheduling reason
          <input name="reason" maxLength={600} required />
        </label>
        <button>Save service plan</button>
      </fieldset>
    </form>
  );
}
function Completion({
  row,
  shifts,
  save,
}: {
  row: RecordRow;
  shifts: Data["shifts"];
  save: Save;
}) {
  const original = row.shift_ref
    ? row.shift_ref + "/" + row.shift_revision
    : "";
  return (
    <form
      onSubmit={(e) => {
        const f = fields(e),
          [reference, rev] = String(f.get("shift") ?? "").split("/");
        save({
          action: "complete",
          reference: row.reference,
          expectedRevision: row.revision,
          performedOn: f.get("performed"),
          workDone: f.get("work"),
          technician: f.get("technician"),
          shift: reference ? { reference, revision: Number(rev) } : null,
          reason: f.get("reason"),
        });
      }}
    >
      <fieldset>
        <legend>
          {row.status === "completed"
            ? "Correct completion"
            : "Record work performed"}
        </legend>
        <label>
          Date performed
          <input
            name="performed"
            type="date"
            required
            defaultValue={row.performed_on ?? undefined}
          />
        </label>
        <label>
          Technician or service provider
          <input
            name="technician"
            required
            maxLength={140}
            defaultValue={row.technician ?? undefined}
          />
        </label>
        <label>
          Work performed
          <textarea
            name="work"
            required
            maxLength={1200}
            defaultValue={row.work_done ?? undefined}
          />
        </label>
        <label>
          Downtime evidence
          <select
            aria-label="Downtime evidence"
            name="shift"
            defaultValue={original}
          >
            <option value="">No linked shift</option>
            {shifts.map((s) => (
              <option key={s.reference} value={s.reference + "/" + s.revision}>
                {s.reference} R{s.revision} · {s.work_date} · {s.down} min ·{" "}
                {s.downtime_reason}
              </option>
            ))}
            {original &&
              !shifts.some(
                (s) => s.reference + "/" + s.revision === original,
              ) && (
                <option value={original}>
                  {original} · Original downtime record
                </option>
              )}
          </select>
        </label>
        <label>
          Service entry reason
          <input name="reason" maxLength={600} required />
        </label>
        <button>Save service completion</button>
      </fieldset>
    </form>
  );
}
export default function Maintenance({
  project,
  request,
}: {
  project: string;
  request: Request;
}) {
  const url = "/v1/projects/" + project + "/equipment/maintenance";
  const [asset, select] = useState(""),
    [seq, refresh] = useState(0),
    [data, setData] = useState<Data | null>(null),
    [busy, setBusy] = useState(false),
    [message, setMessage] = useState(""),
    [error, setError] = useState("");
  const retry = useRef<{ key: string; operation: string } | null>(null),
    live = useRef(true);
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);
  useEffect(() => {
    let active = true;
    setData(null);
    setError("");
    setBusy(true);
    request<Data>(url + (asset ? "?asset=" + encodeURIComponent(asset) : ""))
      .then((v) => {
        if (active) setData(v);
      })
      .catch((e) => {
        if (active) setError(e.message);
      })
      .finally(() => {
        if (active) setBusy(false);
      });
    return () => {
      active = false;
    };
  }, [url, request, asset, seq]);
  async function save(body: Record<string, unknown>) {
    const key = JSON.stringify(body);
    if (retry.current?.key !== key)
      retry.current = { key, operation: crypto.randomUUID() };
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const v = await request<{ reference: string; revision: number }>(url, {
        ...body,
        operation: retry.current.operation,
      });
      if (live.current) {
        retry.current = null;
        setMessage("Saved " + v.reference + " R" + v.revision + ".");
        refresh((i) => i + 1);
      }
    } catch (e) {
      if (live.current) {
        const x = e as Error & { status?: number };
        if ([401, 403, 404].includes(x.status ?? 0)) setData(null);
        setError(x.message);
      }
    } finally {
      if (live.current) setBusy(false);
    }
  }
  const current =
    data?.records.filter(
      (r, i, rows) => r.reference !== rows[i - 1]?.reference,
    ) ?? [];
  return (
    <section className="panel boq" aria-label="Equipment maintenance">
      <h2>Equipment maintenance</h2>
      <button disabled={busy} onClick={() => refresh((n) => n + 1)}>
        Refresh maintenance
      </button>
      {busy && <p role="status">Loading maintenance…</p>}
      {error && <p role="alert">{error}</p>}
      {message && <p role="status">{message}</p>}
      {data && !data.asset && (
        <p>Register a machine in Equipment to schedule service.</p>
      )}
      {data && data.asset && (
        <fieldset disabled={busy}>
          <label>
            Service machine
            <select
              aria-label="Service machine"
              value={data.asset}
              onChange={(e) => {
                select(e.target.value);
                setMessage("");
              }}
            >
              {data.assets.map((a) => (
                <option key={a.asset} value={a.asset}>
                  {a.asset} · {a.name}
                </option>
              ))}
            </select>
          </label>
          {data.manager && (
            <details>
              <summary>Schedule a service</summary>
              <Schedule asset={data.asset} save={save} />
            </details>
          )}
          {!current.length && <p>No service records for this machine.</p>}
          {current.map((row) => (
            <article
              className="field-quantity"
              key={row.reference + "/" + row.revision}
              aria-label={row.reference + " service"}
            >
              <h3>
                {row.reference} · {row.status}
              </h3>
              <p>
                {row.scope} · {row.kind} · Due {row.due_on}
                {row.overdue ? " · Overdue" : ""}
              </p>
              {row.status === "completed" && (
                <p>
                  Performed {row.performed_on} by {row.technician} ·{" "}
                  {row.work_done}
                </p>
              )}
              {row.shift_ref && (
                <p>
                  {row.shift_ref} R{row.shift_revision} · {row.down} min down on{" "}
                  {row.downtime_on} · {row.downtime_reason}
                  {row.superseded ? " · Shift has a newer revision" : ""}
                </p>
              )}
              {row.can_complete && (
                <details>
                  <summary>
                    {row.status === "completed"
                      ? "Correct completed service"
                      : "Complete service"}
                  </summary>
                  <Completion row={row} shifts={data.shifts} save={save} />
                </details>
              )}
              {row.status === "scheduled" && data.manager && (
                <>
                  <details>
                    <summary>Reschedule service</summary>
                    <Schedule row={row} asset={row.asset} save={save} />
                  </details>
                  <details>
                    <summary>Cancel service</summary>
                    <form
                      onSubmit={(e) => {
                        const f = fields(e);
                        save({
                          reference: row.reference,
                          expectedRevision: row.revision,
                          action: "cancel",
                          reason: f.get("reason"),
                        });
                      }}
                    >
                      <label>
                        Cancellation reason
                        <input name="reason" required maxLength={600} />
                      </label>
                      <button>Confirm cancellation</button>
                    </form>
                  </details>
                </>
              )}
              <details>
                <summary>Service history</summary>
                {data.records
                  .filter((r) => r.reference === row.reference)
                  .map((r) => (
                    <p key={r.revision}>
                      R{r.revision} · {r.status} · {r.machine_name} R
                      {r.asset_revision} · {r.scope} · Due {r.due_on}
                      {r.performed_on
                        ? " · " +
                          r.performed_on +
                          " · " +
                          r.technician +
                          " · " +
                          r.work_done
                        : ""}
                      {r.shift_ref
                        ? " · " +
                          r.shift_ref +
                          " R" +
                          r.shift_revision +
                          " · " +
                          r.down +
                          " min down"
                        : ""}{" "}
                      · {r.reason} · {r.author}
                    </p>
                  ))}
              </details>
            </article>
          ))}
        </fieldset>
      )}
    </section>
  );
}
