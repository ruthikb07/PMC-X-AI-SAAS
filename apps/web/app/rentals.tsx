"use client";
import { NextStep } from "./components/next-step";
import { useEffect, useRef, useState, type FormEvent } from "react";
import type { Request } from "./rfqs";
type Asset = {
  asset: string;
  name: string;
  revision: number;
  effective_on: string;
  active: boolean;
};
type Supplier = { id: string; code: string; name: string; revision: number };
type Hire = {
  reference: string;
  revision: number;
  asset: string;
  asset_revision: number;
  machine_name: string;
  supplier_id: string;
  supplier_code: string;
  supplier_revision: number;
  supplier_name: string;
  planned_from: string;
  planned_through: string;
  planned_days: number;
  planned_estimate: string;
  currency: string;
  basis: "day" | "week_prorated";
  rate: string;
  terms: string;
  status: "booked" | "on_hire" | "returned" | "cancelled";
  on_hire: string | null;
  off_hire: string | null;
  returned_days: number | null;
  returned_estimate: string | null;
  accrued_estimate: string | null;
  as_of: string;
  outstanding_agreement: string | null;
  reason: string;
  author: string;
};
type Data = { assets: Asset[]; suppliers: Supplier[]; records: Hire[] };
type Save = (body: Record<string, unknown>) => void;
function fields(e: FormEvent<HTMLFormElement>) {
  e.preventDefault();
  return new FormData(e.currentTarget);
}
const statusText = {
  booked: "Booked",
  on_hire: "On hire",
  returned: "Returned",
  cancelled: "Cancelled",
};
function quote(from: string, through: string, rate: string, basis: string) {
  const days = (Date.parse(through) - Date.parse(from)) / 86400000 + 1;
  if (
    !Number.isInteger(days) ||
    days < 1 ||
    !/^(?:0|[1-9]\d{0,11})(?:\.\d{1,4})?$/.test(rate)
  )
    return null;
  const [whole, fraction = ""] = rate.split(".");
  const amount = BigInt(whole + fraction.padEnd(4, "0"));
  if (amount === BigInt(0)) return null;
  const divisor = BigInt(basis === "day" ? 100 : 700);
  const cents = (amount * BigInt(days) + divisor / BigInt(2)) / divisor;
  return {
    days,
    total:
      String(cents / BigInt(100)) +
      "." +
      String(cents % BigInt(100)).padStart(2, "0"),
  };
}
function Booking({
  data,
  prior,
  save,
}: {
  data: Data;
  prior?: Hire;
  save: Save;
}) {
  const [from, setFrom] = useState(prior?.planned_from ?? ""),
    [through, setThrough] = useState(prior?.planned_through ?? ""),
    [rate, setRate] = useState(prior?.rate ?? ""),
    [currency, setCurrency] = useState(prior?.currency ?? "INR"),
    [basis, setBasis] = useState(prior?.basis ?? "day");
  const seen = new Set<string>();
  const machines = data.assets.filter((a) => {
    if (a.effective_on > from || seen.has(a.asset)) return false;
    seen.add(a.asset);
    return a.active && (!prior || a.asset === prior.asset);
  });
  const vendors = data.suppliers.filter(
    (v) => !prior || v.id === prior.supplier_id,
  );
  const estimate = quote(from, through, rate, basis);
  return (
    <form
      onSubmit={(e) => {
        const f = fields(e),
          a = machines.find((a) => a.asset === f.get("asset")),
          v = vendors.find((v) => v.id === f.get("supplier"));
        if (a && v && estimate)
          save({
            action: "book",
            reference: prior?.reference ?? f.get("ref"),
            expectedRevision: prior?.revision ?? 0,
            asset: a.asset,
            assetRevision: a.revision,
            supplier: v.id,
            supplierRevision: v.revision,
            from,
            through,
            rate,
            basis,
            currency,
            terms: f.get("terms"),
            reason: f.get("reason"),
          });
      }}
    >
      <fieldset>
        <legend>{prior ? "Revise booking terms" : "Book equipment"}</legend>
        {!prior && (
          <label>
            Hire agreement reference
            <input required name="ref" maxLength={40} />
          </label>
        )}
        <label>
          Planned hire date
          <input
            required
            type="date"
            value={from}
            onChange={(e) => setFrom(e.target.value)}
          />
        </label>
        <label>
          Planned off-hire date
          <input
            required
            min={from}
            type="date"
            value={through}
            onChange={(e) => setThrough(e.target.value)}
          />
        </label>
        <label>
          Hire machine
          <select name="asset" aria-label="Hire machine" required>
            {machines.map((a) => (
              <option key={a.asset} value={a.asset}>
                {a.asset} · {a.name} R{a.revision}
              </option>
            ))}
          </select>
        </label>
        {from && !machines.length && (
          <p>No active machine for the planned start date.</p>
        )}
        <label>
          Hire supplier
          <select required name="supplier" aria-label="Hire supplier">
            {vendors.map((v) => (
              <option key={v.id} value={v.id}>
                {v.code} · {v.name} R{v.revision}
              </option>
            ))}
          </select>
        </label>
        {!vendors.length && (
          <p>
            Register or reactivate the supplier before booking.{" "}
            <NextStep to="Suppliers" />
          </p>
        )}
        <label>
          Hire currency
          <select
            aria-label="Hire currency"
            value={currency}
            onChange={(e) => setCurrency(e.target.value)}
          >
            {["AED", "EUR", "GBP", "INR", "USD"].map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
        </label>
        <label>
          Rate basis
          <select
            aria-label="Rate basis"
            value={basis}
            onChange={(e) => setBasis(e.target.value as Hire["basis"])}
          >
            <option value="day">Calendar day</option>
            <option value="week_prorated">Week prorated by calendar day</option>
          </select>
        </label>
        <label>
          Hire rate
          <input
            required
            inputMode="decimal"
            value={rate}
            onChange={(e) => setRate(e.target.value)}
          />
        </label>
        <label>
          Agreement terms
          <textarea
            name="terms"
            required
            maxLength={600}
            defaultValue={prior?.terms}
          />
        </label>
        <label>
          Booking reason
          <input required name="reason" maxLength={600} />
        </label>
        {estimate && (
          <p role="status">
            Planned estimate · {estimate.days} days · {currency}{" "}
            {estimate.total}
          </p>
        )}
        <button disabled={!estimate || !vendors.length || !machines.length}>
          Save hire booking
        </button>
      </fieldset>
    </form>
  );
}
function Movement({
  row,
  action,
  save,
}: {
  row: Hire;
  action: "receive" | "return" | "correct_dates" | "record_period" | "cancel";
  save: Save;
}) {
  const labels = {
    receive: "Receive machine",
    return: "Return machine",
    correct_dates: "Correct movement dates",
    record_period: "Record completed hire",
    cancel: "Cancel booking",
  };
  return (
    <details>
      <summary>{labels[action]}</summary>
      <form
        onSubmit={(e) => {
          const f = fields(e);
          const body: Record<string, unknown> = {
            action,
            reference: row.reference,
            expectedRevision: row.revision,
            reason: f.get("reason"),
          };
          if (
            action === "receive" ||
            action === "record_period" ||
            action === "correct_dates"
          )
            body.onHire = f.get("on");
          if (
            action === "return" ||
            action === "record_period" ||
            action === "correct_dates"
          )
            body.offHire = f.get("off") ?? null;
          save(body);
        }}
      >
        {(action === "receive" ||
          action === "record_period" ||
          action === "correct_dates") && (
          <label>
            Actual on-hire date
            <input
              name="on"
              type="date"
              required
              defaultValue={row.on_hire ?? undefined}
            />
          </label>
        )}
        {(action === "return" ||
          action === "record_period" ||
          (action === "correct_dates" && row.status === "returned")) && (
          <label>
            Actual off-hire date
            <input
              name="off"
              type="date"
              required
              defaultValue={row.off_hire ?? undefined}
            />
          </label>
        )}
        <label>
          Movement or cancellation reason
          <input name="reason" required maxLength={600} />
        </label>
        <button>Confirm {labels[action].toLowerCase()}</button>
      </form>
    </details>
  );
}
export default function Rentals({
  project,
  request,
}: {
  project: string;
  request: Request;
}) {
  const url = "/v1/projects/" + project + "/equipment/rentals";
  const [data, setData] = useState<Data | null>(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [message, setMessage] = useState(""),
    [seq, refresh] = useState(0);
  const live = useRef(true),
    retry = useRef<{ key: string; operation: string } | null>(null);
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);
  useEffect(() => {
    let active = true;
    setBusy(true);
    setData(null);
    setError("");
    request<Data>(url)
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
  }, [url, request, seq]);
  async function save(body: Record<string, unknown>) {
    const key = JSON.stringify(body);
    if (retry.current?.key !== key)
      retry.current = { key, operation: crypto.randomUUID() };
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const r = await request<{ reference: string; revision: number }>(url, {
        ...body,
        operation: retry.current.operation,
      });
      if (live.current) {
        retry.current = null;
        setMessage("Saved " + r.reference + " R" + r.revision + ".");
        refresh((n) => n + 1);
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
  const latest =
    data?.records.filter(
      (r, i, all) => r.reference !== all[i - 1]?.reference,
    ) ?? [];
  return (
    <section className="panel boq" aria-label="Equipment rental agreements">
      <h2>Equipment rental agreements</h2>
      <button disabled={busy} onClick={() => refresh((n) => n + 1)}>
        Refresh rentals
      </button>
      {busy && <p role="status">Loading rental agreements…</p>}
      {error && <p role="alert">{error}</p>}
      {message && <p role="status">{message}</p>}
      {data && (
        <fieldset disabled={busy}>
          <details>
            <summary>Book equipment</summary>
            <Booking data={data} save={save} />
          </details>
          {!latest.length && <p>No rental agreements recorded.</p>}
          {latest.map((r) => (
            <article
              className="field-quantity"
              key={r.reference + "/" + r.revision}
              aria-label={r.reference + " hire agreement"}
            >
              <h3>
                {r.reference} · {statusText[r.status]}
              </h3>
              <p>
                {r.asset} · {r.machine_name} R{r.asset_revision} ·{" "}
                {r.supplier_code} · {r.supplier_name} R{r.supplier_revision}
              </p>
              <p>
                {r.currency} {r.rate} per{" "}
                {r.basis === "day" ? "calendar day" : "week, prorated"} ·{" "}
                {r.terms}
              </p>
              <p>
                Planned {r.planned_from} through {r.planned_through} ·{" "}
                {r.planned_days} days · {r.currency} {r.planned_estimate}
              </p>
              {r.on_hire && (
                <p>
                  Received {r.on_hire}
                  {r.off_hire ? " · Returned " + r.off_hire : ""}
                </p>
              )}
              {r.accrued_estimate !== null && (
                <p>
                  Estimated through {r.as_of} · {r.currency}{" "}
                  {r.accrued_estimate}
                </p>
              )}
              {r.returned_estimate !== null && (
                <p>
                  Returned hire estimate · {r.returned_days} days · {r.currency}{" "}
                  {r.returned_estimate}
                </p>
              )}
              {r.outstanding_agreement && (
                <p>Machine is still on hire under {r.outstanding_agreement}.</p>
              )}
              {r.status === "booked" && (
                <>
                  <details>
                    <summary>Revise booking</summary>
                    <Booking data={data} prior={r} save={save} />
                  </details>
                  <Movement row={r} action="receive" save={save} />
                  <Movement row={r} action="record_period" save={save} />
                  <Movement row={r} action="cancel" save={save} />
                </>
              )}
              {r.status === "on_hire" && (
                <Movement row={r} action="return" save={save} />
              )}
              {["on_hire", "returned"].includes(r.status) && (
                <Movement row={r} action="correct_dates" save={save} />
              )}
              <details>
                <summary>Agreement history</summary>
                {data.records
                  .filter((h) => h.reference === r.reference)
                  .map((h) => (
                    <p key={h.revision}>
                      R{h.revision} · {statusText[h.status]} · {h.machine_name}{" "}
                      R{h.asset_revision} · {h.supplier_name} R
                      {h.supplier_revision} · {h.currency} {h.rate} per{" "}
                      {h.basis === "day" ? "day" : "prorated week"} ·{" "}
                      {h.planned_from} through {h.planned_through} · Planned{" "}
                      {h.currency} {h.planned_estimate} · {h.terms}
                      {h.on_hire ? " · Received " + h.on_hire : ""}
                      {h.off_hire
                        ? " · Returned " +
                          h.off_hire +
                          " · " +
                          h.currency +
                          " " +
                          h.returned_estimate
                        : ""}{" "}
                      · {h.reason} · {h.author}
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
