"use client";
import { useEffect, useRef, useState } from "react";
import type { Request } from "./rfqs";
import type { ActivityNetworkData } from "./activity-network";
type Resource = {
  code: string;
  revision: number;
  kind: "crew" | "equipment";
  name: string;
  capacity: number;
  effective_from: string;
  time_zone: string;
  reason: string;
  author: string;
};
type Allocation = {
  reference: string;
  revision: number;
  resource: string;
  resource_revision: number;
  activity: string;
  activity_revision: number;
  starts: string;
  ends: string;
  scheduled_start: string;
  scheduled_finish: string;
  quantity: number;
  working_days: number;
  status: "reserved" | "released";
  reason: string;
  author: string;
};
type Register = { resources: Resource[]; allocations: Allocation[] };
type Preview = {
  preview: string;
  workingDays: number;
  minimumAvailable: number;
  conflictCount: number;
  conflicts: {
    day: string;
    capacity: number;
    reserved: number;
    available: number;
  }[];
};
type Daily = {
  day: string;
  resources: (Resource & {
    reserved: number;
    available: number;
    bookings: { reference: string; activity: string; quantity: number }[];
  })[];
};
const unit = (kind: string, quantity?: number) =>
  (kind === "crew" ? "worker" : "machine") + (quantity === 1 ? "" : "s");
export default function PlanningResources({
  project,
  data,
  request,
  denied,
}: {
  project: string;
  data: ActivityNetworkData;
  request: Request;
  denied: () => void;
}) {
  const url = "/v1/projects/" + project + "/activity-network/resources";
  const [open, setOpen] = useState(false),
    [reg, setReg] = useState<Register | null>(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [message, setMessage] = useState(""),
    [editPool, setPool] = useState(""),
    [editBooking, setBooking] = useState(""),
    [chosenActivity, setActivity] = useState(""),
    [generation, reset] = useState(0),
    [daily, setDaily] = useState<Daily | null>(null),
    [preview, setPreview] = useState<{
      result: Preview;
      body: Record<string, unknown>;
    } | null>(null);
  const live = useRef(true),
    onDenied = useRef(denied),
    retry = useRef<{ key: string; operation: string } | null>(null);
  useEffect(() => {
    onDenied.current = denied;
  }, [denied]);
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);
  function failed(e: unknown) {
    if (!live.current) return;
    const x = e as Error & { status?: number };
    if ([401, 403, 404].includes(x.status ?? 0)) {
      onDenied.current();
      return;
    }
    if (x.status === 409) setPreview(null);
    setError(x.message);
  }
  useEffect(() => {
    if (!open) return;
    let current = true;
    setReg(null);
    setBusy(true);
    setError("");
    setPreview(null);
    setDaily(null);
    request<Register>(url)
      .then((r) => {
        if (current) setReg(r);
      })
      .catch((e) => {
        if (current) failed(e);
      })
      .finally(() => {
        if (current) setBusy(false);
      });
    return () => {
      current = false;
    };
  }, [open, url, request, data]);
  async function run(work: () => Promise<void>) {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      await work();
    } catch (e) {
      failed(e);
    } finally {
      if (live.current) setBusy(false);
    }
  }
  async function write(path: string, body: Record<string, unknown>) {
    const key = JSON.stringify([path, body]);
    if (retry.current?.key !== key)
      retry.current = { key, operation: crypto.randomUUID() };
    const result = await request<{ code: string; revision: number }>(
      url + path,
      { ...body, operation: retry.current.operation },
    );
    const r = await request<Register>(url);
    if (!live.current) return;
    setReg(r);
    setPreview(null);
    setDaily(null);
    setActivity("");
    setBooking("");
    setPool("");
    reset((k) => k + 1);
    retry.current = null;
    setMessage("Saved " + result.code + " revision " + result.revision + ".");
  }
  const resources =
      reg?.resources.filter((r, i, a) => !i || a[i - 1].code !== r.code) ?? [],
    allocations =
      reg?.allocations.filter(
        (r, i, a) => !i || a[i - 1].reference !== r.reference,
      ) ?? [];
  const pool = resources.find((r) => r.code === editPool),
    booking = allocations.find((a) => a.reference === editBooking);
  const jobs = data.activities.filter((a) => a.duration > 0),
    selected = chosenActivity || booking?.activity || jobs[0]?.code,
    dates = data.dates.find((d) => d.code === selected);
  return (
    <details onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>Crew and equipment allocation</summary>
      <section aria-label="Crew and equipment allocation">
        <h3>Crew and equipment allocation</h3>
        {busy && <p role="status">Loading resource data…</p>}
        {error && <p role="alert">{error}</p>}
        {message && <p role="status">{message}</p>}
        {reg && (
          <fieldset disabled={busy}>
            <legend>Capacity and reservations</legend>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const day = new FormData(e.currentTarget).get("day");
                void run(async () => {
                  setDaily(null);
                  const result = await request<Daily>(
                    url + "/availability?day=" + day,
                  );
                  if (live.current) setDaily(result);
                });
              }}
            >
              <label>
                Availability date
                <input
                  name="day"
                  type="date"
                  required
                  onChange={() => setDaily(null)}
                />
              </label>
              <button>Check daily availability</button>
            </form>
            {daily && (
              <section aria-label="Daily availability">
                <h4>Availability · {daily.day}</h4>
                {!daily.resources.length && (
                  <p>No capacity took effect by this date.</p>
                )}
                {daily.resources.map((r) => (
                  <article key={r.code} className="field-quantity">
                    <h4>
                      {r.code} · {r.name}
                    </h4>
                    <p>
                      {r.available} of {r.capacity} {unit(r.kind, r.capacity)}{" "}
                      available · {r.reserved} reserved
                    </p>
                    {r.bookings.map((b) => (
                      <p key={b.reference}>
                        {b.reference} · {b.activity} · {b.quantity}{" "}
                        {unit(r.kind, b.quantity)}
                      </p>
                    ))}
                  </article>
                ))}
              </section>
            )}
            <h4>Resource register</h4>
            {!resources.length && <p>No crews or equipment registered.</p>}
            {resources.map((r) => (
              <details key={r.code}>
                <summary>
                  {r.code} · {r.name}
                </summary>
                {reg.resources
                  .filter((x) => x.code === r.code)
                  .map((x) => (
                    <p key={x.revision}>
                      R{x.revision} · {x.capacity} {unit(x.kind, x.capacity)}{" "}
                      from {x.effective_from} · {x.time_zone} · {x.reason} ·{" "}
                      {x.author}
                    </p>
                  ))}
              </details>
            ))}
            {data.manager && (
              <details>
                <summary>Manage resource capacity</summary>
                <label>
                  Resource to edit
                  <select
                    aria-label="Resource to edit"
                    value={editPool}
                    onChange={(e) => setPool(e.target.value)}
                  >
                    <option value="">New resource</option>
                    {resources.map((r) => (
                      <option key={r.code}>{r.code}</option>
                    ))}
                  </select>
                </label>
                <form
                  key={editPool + generation}
                  onSubmit={(e) => {
                    e.preventDefault();
                    const f = new FormData(e.currentTarget);
                    void run(() =>
                      write("", {
                        expectedRevision: pool?.revision ?? 0,
                        code: pool?.code ?? f.get("code"),
                        name: f.get("name"),
                        kind: pool?.kind ?? f.get("kind"),
                        timeZone: pool?.time_zone ?? f.get("zone"),
                        capacity: Number(f.get("capacity")),
                        effectiveFrom: f.get("effective"),
                        reason: f.get("reason"),
                      }),
                    );
                  }}
                >
                  {!pool && (
                    <>
                      <label>
                        Resource code
                        <input name="code" required maxLength={40} />
                      </label>
                      <label>
                        Resource type
                        <select aria-label="Resource type" name="kind">
                          <option value="crew">Crew · workers</option>
                          <option value="equipment">
                            Equipment · machines
                          </option>
                        </select>
                      </label>
                    </>
                  )}
                  <label>
                    Resource name
                    <input
                      required
                      name="name"
                      defaultValue={pool?.name}
                      maxLength={140}
                    />
                  </label>
                  {pool ? (
                    <p>
                      {unit(pool.kind)} · {pool.time_zone}
                    </p>
                  ) : (
                    <label>
                      Resource time zone
                      <input
                        required
                        name="zone"
                        aria-label="Resource time zone"
                        defaultValue={data.calendars[0]?.time_zone ?? "UTC"}
                        list="resource-zones"
                      />
                      <datalist id="resource-zones">
                        {Array.from(
                          new Set(data.calendars.map((c) => c.time_zone)),
                        ).map((z) => (
                          <option key={z}>{z}</option>
                        ))}
                      </datalist>
                    </label>
                  )}
                  <label>
                    Daily capacity
                    <input
                      name="capacity"
                      required
                      type="number"
                      min={0}
                      max={100000}
                      defaultValue={pool?.capacity}
                    />
                  </label>
                  <label>
                    Capacity effective from
                    <input
                      name="effective"
                      required
                      type="date"
                      min={pool?.effective_from}
                      defaultValue={pool?.effective_from}
                    />
                  </label>
                  <label>
                    Capacity change reason
                    <input required name="reason" maxLength={600} />
                  </label>
                  <button>Save resource capacity</button>
                </form>
              </details>
            )}
            {data.manager && resources.length > 0 && jobs.length > 0 && (
              <details>
                <summary>Reserve crew or equipment</summary>
                <label>
                  Allocation to edit
                  <select
                    aria-label="Allocation to edit"
                    value={editBooking}
                    onChange={(e) => {
                      setBooking(e.target.value);
                      setActivity("");
                      setPreview(null);
                    }}
                  >
                    <option value="">New reservation</option>
                    {allocations
                      .filter((a) => a.status === "reserved")
                      .map((a) => (
                        <option key={a.reference}>{a.reference}</option>
                      ))}
                  </select>
                </label>
                <form
                  key={editBooking + generation}
                  onChange={() => setPreview(null)}
                  onSubmit={(e) => {
                    e.preventDefault();
                    const f = new FormData(e.currentTarget),
                      body = {
                        reference: booking?.reference ?? f.get("ref"),
                        expectedRevision: booking?.revision ?? 0,
                        resource: booking?.resource ?? f.get("resource"),
                        activity: selected,
                        starts: f.get("starts"),
                        ends: f.get("ends"),
                        quantity: Number(f.get("quantity")),
                      };
                    void run(async () => {
                      setPreview(null);
                      const result = await request<Preview>(
                        url + "/preview",
                        body,
                      );
                      if (live.current) setPreview({ result, body });
                    });
                  }}
                >
                  {!booking ? (
                    <>
                      <label>
                        Reservation reference
                        <input name="ref" required maxLength={40} />
                      </label>
                      <label>
                        Allocation resource
                        <select
                          name="resource"
                          aria-label="Allocation resource"
                        >
                          {resources.map((r) => (
                            <option key={r.code} value={r.code}>
                              {r.code} · {r.name} ({unit(r.kind)})
                            </option>
                          ))}
                        </select>
                      </label>
                    </>
                  ) : (
                    <p>
                      {booking.reference} · {booking.resource}
                    </p>
                  )}
                  <label>
                    Scheduled activity
                    <select
                      aria-label="Scheduled activity"
                      value={selected}
                      onChange={(e) => setActivity(e.target.value)}
                    >
                      {jobs.map((a) => (
                        <option key={a.code} value={a.code}>
                          {a.code} · {a.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <div key={selected}>
                    <label>
                      Reservation starts
                      <input
                        required
                        name="starts"
                        type="date"
                        min={dates?.earlyStart}
                        max={dates?.earlyFinish}
                        defaultValue={
                          selected === booking?.activity
                            ? booking.starts
                            : dates?.earlyStart
                        }
                      />
                    </label>
                    <label>
                      Reservation ends
                      <input
                        required
                        name="ends"
                        type="date"
                        min={dates?.earlyStart}
                        max={dates?.earlyFinish}
                        defaultValue={
                          selected === booking?.activity
                            ? booking.ends
                            : dates?.earlyFinish
                        }
                      />
                    </label>
                  </div>
                  <label>
                    Units per working day
                    <input
                      name="quantity"
                      type="number"
                      required
                      min={1}
                      max={100000}
                      defaultValue={booking?.quantity ?? 1}
                    />
                  </label>
                  <button>Preview reservation</button>
                </form>
                {preview && (
                  <div>
                    <p>
                      {preview.result.workingDays} working{" "}
                      {preview.result.workingDays === 1 ? "day" : "days"} ·
                      Minimum available {preview.result.minimumAvailable} ·
                      Requested {String(preview.body.quantity)}
                    </p>
                    {preview.result.conflictCount > 0 ? (
                      <>
                        <p role="alert">
                          Insufficient capacity on{" "}
                          {preview.result.conflictCount} working{" "}
                          {preview.result.conflictCount === 1 ? "day" : "days"}.
                        </p>
                        {preview.result.conflictCount >
                          preview.result.conflicts.length && (
                          <p>
                            Showing the first {preview.result.conflicts.length}{" "}
                            conflicting dates.
                          </p>
                        )}
                        {preview.result.conflicts.map((c) => (
                          <p key={c.day}>
                            {c.day} · Capacity {c.capacity} · Already reserved{" "}
                            {c.reserved} · Available {c.available}
                          </p>
                        ))}
                      </>
                    ) : (
                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          const reason = new FormData(e.currentTarget).get(
                            "reason",
                          );
                          void run(() =>
                            write("/reserve", {
                              ...preview.body,
                              preview: preview.result.preview,
                              reason,
                            }),
                          );
                        }}
                      >
                        <label>
                          Reservation reason
                          <input name="reason" required maxLength={600} />
                        </label>
                        <button>Confirm reservation</button>
                      </form>
                    )}
                  </div>
                )}
              </details>
            )}
            <h4>Allocation history</h4>
            {!allocations.length && <p>No reservations recorded.</p>}
            {allocations.map((a) => {
              const d = data.dates.find((x) => x.code === a.activity);
              return (
                <article
                  key={a.reference}
                  aria-label={a.reference}
                  className="field-quantity"
                >
                  <h4>
                    {a.reference} · {a.status}
                  </h4>
                  <p>
                    {a.resource} · {a.quantity}{" "}
                    {unit(
                      resources.find((r) => r.code === a.resource)!.kind,
                      a.quantity,
                    )}{" "}
                    · {a.activity} R{a.activity_revision}
                  </p>
                  <p>
                    {a.starts} – {a.ends} · {a.working_days} working{" "}
                    {a.working_days === 1 ? "day" : "days"}
                  </p>
                  {a.status === "reserved" &&
                    (d?.earlyStart !== a.scheduled_start ||
                      d?.earlyFinish !== a.scheduled_finish ||
                      data.activities.find((x) => x.code === a.activity)
                        ?.revision !== a.activity_revision) && (
                      <p>
                        Activity changed since booking. Review the reserved
                        dates.
                      </p>
                    )}
                  <details>
                    <summary>Reservation revisions</summary>
                    {reg.allocations
                      .filter((x) => x.reference === a.reference)
                      .map((x) => (
                        <p key={x.revision}>
                          R{x.revision} · {x.status} · {x.resource} R
                          {x.resource_revision} · {x.quantity} · {x.activity} R
                          {x.activity_revision} · {x.starts} – {x.ends} ·{" "}
                          {x.reason} · {x.author}
                        </p>
                      ))}
                  </details>
                  {data.manager && a.status === "reserved" && (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        const reason = new FormData(e.currentTarget).get(
                          "reason",
                        );
                        void run(() =>
                          write("/release", {
                            reference: a.reference,
                            expectedRevision: a.revision,
                            reason,
                          }),
                        );
                      }}
                    >
                      <label>
                        Release reason
                        <input required name="reason" maxLength={600} />
                      </label>
                      <p>
                        Releasing returns all dates on this reservation to the
                        current plan’s available capacity.
                      </p>
                      <button>Release reservation</button>
                    </form>
                  )}
                </article>
              );
            })}
          </fieldset>
        )}
      </section>
    </details>
  );
}
