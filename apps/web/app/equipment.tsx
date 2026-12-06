"use client";
import { useEffect, useRef, useState, type FormEvent } from "react";
import type { Request } from "./rfqs";
type Asset = {
  asset: string;
  name: string;
  pool: string;
  revision: number;
  active: boolean;
  effective_on: string;
  reason?: string;
  author?: string;
};
type Shift = {
  reference: string;
  revision: number;
  asset: string;
  name: string;
  asset_revision: number;
  pool: string;
  start_minute: number;
  end_minute: number;
  start_offset: number;
  end_offset: number;
  running: number;
  idle: number;
  down: number;
  downtime_reason: string;
  booking: string | null;
  booking_revision: number | null;
  voided: boolean;
  reason: string;
  author: string;
  can_edit: boolean;
};
type Day = {
  manager: boolean;
  day: string;
  assets: Asset[];
  roster: Asset[];
  shifts: Shift[];
  pools: { code: string; name: string }[];
  bookings: {
    reference: string;
    revision: number;
    pool: string;
    activity: string;
  }[];
  summary: {
    pool: string;
    machines: number;
    reserved: number;
    running: number;
    idle: number;
    down: number;
    utilization: string | null;
  }[];
};
type Save = (path: string, body: Record<string, unknown>) => void;
const clock = (minute: number) =>
  String(Math.floor(minute / 60)).padStart(2, "0") +
  ":" +
  String(minute % 60).padStart(2, "0");
function minutes(value: FormDataEntryValue | null) {
  const [h, m] = String(value).split(":").map(Number);
  return h * 60 + m;
}
function form(e: FormEvent<HTMLFormElement>) {
  e.preventDefault();
  return new FormData(e.currentTarget);
}
function Assets({ data, save }: { data: Day; save: Save }) {
  const [asset, setAsset] = useState("");
  const roster = data.roster.filter(
      (a, i, all) => a.asset !== all[i - 1]?.asset,
    ),
    prior = roster.find((a) => a.asset === asset);
  return (
    <details>
      <summary>Manage equipment assets</summary>
      {!data.pools.length ? (
        <p>Create an equipment pool in Schedule to register an asset.</p>
      ) : (
        <>
          <label>
            Asset record
            <select
              aria-label="Asset record"
              value={asset}
              onChange={(e) => setAsset(e.target.value)}
            >
              <option value="">New asset</option>
              {roster.map((a) => (
                <option key={a.asset} value={a.asset}>
                  {a.asset} · {a.name}
                </option>
              ))}
            </select>
          </label>
          <form
            key={asset}
            onSubmit={(e) => {
              const f = form(e);
              save("/assets", {
                asset: prior?.asset ?? f.get("code"),
                name: f.get("name"),
                pool: f.get("pool"),
                effectiveOn: f.get("effective"),
                active: f.get("status") === "active",
                expectedRevision: prior?.revision ?? 0,
                reason: f.get("reason"),
              });
            }}
          >
            {!prior && (
              <label>
                Asset code
                <input required name="code" maxLength={40} />
              </label>
            )}
            <label>
              Machine name
              <input required name="name" defaultValue={prior?.name} />
            </label>
            <label>
              Equipment pool
              <select
                aria-label="Equipment pool"
                name="pool"
                defaultValue={prior?.pool}
              >
                {data.pools.map((p) => (
                  <option key={p.code} value={p.code}>
                    {p.code} · {p.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Asset status
              <select
                aria-label="Asset status"
                name="status"
                defaultValue={prior && !prior.active ? "inactive" : "active"}
              >
                <option value="active">Active</option>
                <option value="inactive">Inactive</option>
              </select>
            </label>
            <label>
              Asset effective date
              <input
                type="date"
                name="effective"
                required
                min={prior?.effective_on}
                defaultValue={prior?.effective_on ?? data.day}
              />
            </label>
            <label>
              Asset change reason
              <input name="reason" required maxLength={600} />
            </label>
            <button>Save equipment asset</button>
          </form>
        </>
      )}
      {data.roster.length > 0 && (
        <details>
          <summary>Asset revisions</summary>
          {data.roster.map((a) => (
            <p key={a.asset + "/" + a.revision}>
              {a.asset} R{a.revision} · {a.name} · {a.pool} ·{" "}
              {a.active ? "Active" : "Inactive"} from {a.effective_on} ·{" "}
              {a.reason} · {a.author}
            </p>
          ))}
        </details>
      )}
    </details>
  );
}
function ShiftForm({
  data,
  prior,
  save,
}: {
  data: Day;
  prior?: Shift;
  save: Save;
}) {
  const assets = data.assets.filter(
    (a) => a.active && (!prior || a.asset === prior.asset),
  );
  const [code, select] = useState(prior?.asset ?? assets[0]?.asset);
  const asset = assets.find((a) => a.asset === code),
    bookings = data.bookings.filter((b) => b.pool === asset?.pool);
  const original =
    prior?.booking && !prior.voided
      ? prior.booking + "/" + prior.booking_revision
      : "";
  const [midnight, endAtMidnight] = useState(prior?.end_minute === 1440);
  if (!asset) return <p>No active machine is available for this shift date.</p>;
  return (
    <form
      onSubmit={(e) => {
        const f = form(e),
          [reference, revision] = String(f.get("booking") ?? "").split("/");
        save("/shifts", {
          asset: asset.asset,
          assetRevision: asset.revision,
          day: data.day,
          reference: prior?.reference ?? f.get("ref"),
          expectedRevision: prior?.revision ?? 0,
          start: minutes(f.get("start")),
          startOffset: f.get("startOffset")
            ? Number(f.get("startOffset"))
            : undefined,
          endOffset: f.get("endOffset")
            ? Number(f.get("endOffset"))
            : undefined,
          end: midnight ? 1440 : minutes(f.get("end")),
          running: Number(f.get("run")),
          idle: Number(f.get("idle")),
          down: Number(f.get("down")),
          downtimeReason: f.get("cause"),
          booking: reference ? { reference, revision: Number(revision) } : null,
          reason: f.get("notes"),
        });
      }}
    >
      <fieldset>
        <legend>
          {prior ? "Correct " + prior.reference : "Record machine shift"}
        </legend>
        {!prior && (
          <label>
            Shift reference
            <input name="ref" required maxLength={40} />
          </label>
        )}
        <label>
          Machine
          <select
            aria-label="Machine"
            value={asset.asset}
            disabled={!!prior}
            onChange={(e) => select(e.target.value)}
          >
            {assets.map((a) => (
              <option key={a.asset} value={a.asset}>
                {a.asset} · {a.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          Shift start
          <input
            type="time"
            required
            name="start"
            defaultValue={prior ? clock(prior.start_minute) : undefined}
          />
        </label>
        <label>
          <input
            type="checkbox"
            checked={midnight}
            onChange={(e) => endAtMidnight(e.target.checked)}
          />
          Ends at midnight
        </label>
        {!midnight && (
          <label>
            Shift end
            <input
              type="time"
              required
              name="end"
              defaultValue={
                prior && prior.end_minute < 1440
                  ? clock(prior.end_minute)
                  : undefined
              }
            />
          </label>
        )}
        <details>
          <summary>Clock change adjustments</summary>
          <p>
            During a repeated hour, specify the signed UTC offset in minutes for
            each affected time.
          </p>
          <label>
            Start UTC offset (minutes)
            <input
              name="startOffset"
              type="number"
              min="-840"
              max="840"
              defaultValue={prior?.start_offset}
            />
          </label>
          <label>
            End UTC offset (minutes)
            <input
              name="endOffset"
              type="number"
              min="-840"
              max="840"
              defaultValue={prior?.end_offset}
            />
          </label>
        </details>
        <label>
          Operating minutes
          <input
            type="number"
            name="run"
            required
            min={0}
            max={2880}
            defaultValue={prior?.running}
          />
        </label>
        <label>
          Idle minutes
          <input
            type="number"
            name="idle"
            required
            min={0}
            max={2880}
            defaultValue={prior?.idle ?? 0}
          />
        </label>
        <label>
          Downtime minutes
          <input
            type="number"
            name="down"
            required
            min={0}
            max={2880}
            defaultValue={prior?.down ?? 0}
          />
        </label>
        <label>
          Downtime reason
          <input
            name="cause"
            maxLength={600}
            defaultValue={prior?.downtime_reason}
          />
        </label>
        <label>
          Equipment reservation
          <select
            key={asset.asset}
            aria-label="Equipment reservation"
            name="booking"
            defaultValue={original}
          >
            <option value="">No linked reservation</option>
            {bookings.map((b) => (
              <option key={b.reference} value={b.reference + "/" + b.revision}>
                {b.reference} R{b.revision} · {b.activity}
              </option>
            ))}
            {original &&
              !bookings.some(
                (b) => b.reference + "/" + b.revision === original,
              ) && (
                <option value={original}>
                  {original} · Original reservation
                </option>
              )}
          </select>
        </label>
        <label>
          Operator log note
          <input name="notes" required maxLength={600} />
        </label>
        <button>Save machine shift</button>
      </fieldset>
    </form>
  );
}
export default function Equipment({
  project,
  request,
}: {
  project: string;
  request: Request;
}) {
  const [date, setDate] = useState(() => {
    const t = new Date();
    return [
      t.getFullYear(),
      String(t.getMonth() + 1).padStart(2, "0"),
      String(t.getDate()).padStart(2, "0"),
    ].join("-");
  });
  const [data, setData] = useState<Day | null>(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [msg, status] = useState(""),
    [version, refresh] = useState(0),
    [editing, setEditing] = useState("");
  const retry = useRef<{ key: string; operation: string } | null>(null),
    live = useRef(true);
  const url = "/v1/projects/" + project + "/equipment";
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
    setBusy(!!date);
    if (date)
      request<Day>(url + "?day=" + date)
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
  }, [date, version, url, request]);
  async function save(path: string, body: Record<string, unknown>) {
    const key = JSON.stringify([path, body]);
    if (key !== retry.current?.key)
      retry.current = { key, operation: crypto.randomUUID() };
    setBusy(true);
    setError("");
    status("");
    try {
      const v = await request<{ reference: string; revision: number }>(
        url + path,
        { ...body, operation: retry.current.operation },
      );
      if (live.current) {
        retry.current = null;
        status("Saved " + v.reference + " R" + v.revision + ".");
        setEditing("");
        refresh((i) => i + 1);
      }
    } catch (e) {
      if (live.current) {
        const exp = e as Error & { status?: number };
        if ([401, 403, 404].includes(exp.status ?? 0)) setData(null);
        setError(exp.message);
      }
    } finally {
      if (live.current) setBusy(false);
    }
  }
  const current =
    data?.shifts.filter((r, i, all) => r.reference !== all[i - 1]?.reference) ??
    [];
  const prior = current.find((r) => r.reference === editing);
  return (
    <section className="panel boq" aria-label="Equipment utilization">
      <h2>Equipment utilization</h2>
      <label>
        Equipment work date
        <input
          type="date"
          value={date}
          disabled={busy}
          onChange={(e) => {
            setDate(e.target.value);
            setEditing("");
            status("");
          }}
        />
      </label>
      <button disabled={busy || !date} onClick={() => refresh((i) => i + 1)}>
        Refresh equipment
      </button>
      {busy && <p role="status">Loading equipment…</p>}
      {msg && <p role="status">{msg}</p>}
      {error && <p role="alert">{error}</p>}
      {data && (
        <>
          <h3>Daily machine utilization</h3>
          {data.summary.length ? (
            <div className="boq-ledger">
              <table aria-label="Equipment utilization totals">
                <caption>Operating share of logged time</caption>
                <thead>
                  <tr>
                    {[
                      "Pool",
                      "Reserved machines",
                      "Logged machines",
                      "Operating min",
                      "Idle min",
                      "Downtime min",
                      "Operating share",
                    ].map((v) => (
                      <th key={v}>{v}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {data.summary.map((v) => (
                    <tr key={v.pool}>
                      <th scope="row">{v.pool}</th>
                      {[
                        v.reserved,
                        v.machines,
                        v.running,
                        v.idle,
                        v.down,
                        v.utilization === null
                          ? "No logged time"
                          : v.utilization + "%",
                      ].map((s, i) => (
                        <td key={i}>{s}</td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p>No machine reservations or shifts for this day.</p>
          )}
          <fieldset disabled={busy}>
            {data.manager && <Assets data={data} save={save} />}
            <ShiftForm
              key={editing + version}
              data={data}
              prior={prior}
              save={save}
            />
            {prior && (
              <button onClick={() => setEditing("")}>
                Cancel shift correction
              </button>
            )}
            <h3>Machine shift register</h3>
            {!current.length && <p>No machine shifts recorded.</p>}
            {current.map((r) => (
              <article
                className="field-quantity"
                key={r.reference}
                aria-label={r.reference + " shift"}
              >
                <h4>
                  {r.reference} · {r.asset} · {r.name}
                </h4>
                <p>
                  {clock(r.start_minute)}–{clock(r.end_minute)} ·{" "}
                  {r.voided
                    ? "Voided"
                    : r.running + " min operating · " + r.down + " min down"}
                </p>
                {r.can_edit && !r.voided && (
                  <>
                    <button onClick={() => setEditing(r.reference)}>
                      Correct shift
                    </button>
                    <details>
                      <summary>Void shift</summary>
                      <form
                        onSubmit={(e) => {
                          const f = form(e);
                          save("/void", {
                            reference: r.reference,
                            expectedRevision: r.revision,
                            reason: f.get("reason"),
                          });
                        }}
                      >
                        <label>
                          Void reason
                          <input name="reason" required maxLength={600} />
                        </label>
                        <button>Confirm void</button>
                      </form>
                    </details>
                  </>
                )}
                <details>
                  <summary>Shift revisions</summary>
                  {data.shifts
                    .filter((v) => v.reference === r.reference)
                    .map((v) => (
                      <p key={v.revision}>
                        R{v.revision} · {v.voided ? "Void" : "Recorded"} ·{" "}
                        {clock(v.start_minute)}–{clock(v.end_minute)} ·{" "}
                        {v.running} min operating · {v.idle} min idle · {v.down}{" "}
                        min down {v.downtime_reason} ·{" "}
                        {v.booking
                          ? v.booking + " R" + v.booking_revision
                          : "Unreserved"}{" "}
                        · {v.reason} · {v.author}
                      </p>
                    ))}
                </details>
              </article>
            ))}
          </fieldset>
        </>
      )}
    </section>
  );
}
