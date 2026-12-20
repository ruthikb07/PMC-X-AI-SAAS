"use client";
import { NextStep } from "./components/next-step";
import { useEffect, useRef, useState, type FormEvent } from "react";
import type { MaterialTestRegister } from "../../../packages/contracts/material-tests";
import type { Request } from "./rfqs";

export default function MaterialTests({
  project,
  request,
}: {
  project: string;
  request: Request;
}) {
  const url = "/v1/projects/" + project + "/material-tests";
  const [data, setData] = useState<MaterialTestRegister | null>(null),
    [error, setError] = useState(""),
    [notice, setNotice] = useState(""),
    [busy, setBusy] = useState(false),
    [editor, setEditor] = useState<string | null>(null);
  const pending = useRef<{ key: string; operation: string } | null>(null);
  useEffect(() => {
    let live = true;
    request<MaterialTestRegister>(url)
      .then((v) => {
        if (live) setData(v);
      })
      .catch((e) => {
        if (live) setError(e.message);
      });
    return () => {
      live = false;
    };
  }, [url, request]);
  async function refresh(
    save?: () => Promise<unknown>,
    message = "Register refreshed.",
  ) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      if (save) await save();
      setData(await request<MaterialTestRegister>(url));
      setNotice(message);
      if (save) {
        setEditor(null);
        pending.current = null;
      }
    } catch (e) {
      if ([401, 403, 404].includes((e as { status?: number }).status ?? 0)) {
        setData(null);
        setEditor(null);
      }
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  function write(
    path: string,
    body: Record<string, unknown>,
    message: string,
    withOperation = true,
  ) {
    const key = JSON.stringify([path, body]);
    if (pending.current?.key !== key)
      pending.current = { key, operation: crypto.randomUUID() };
    const payload = withOperation
      ? { ...body, operation: pending.current.operation }
      : body;
    void refresh(() => request(url + path, payload), message);
  }
  function fields(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    return (key: string) => String(form.get(key) ?? "").trim();
  }
  const today = new Date().toISOString().slice(0, 10);
  return (
    <section className="panel boq" aria-label="Material testing">
      <h2>Material testing</h2>
      <button disabled={busy} onClick={() => void refresh()}>
        Refresh material tests
      </button>
      {error && <p role="alert">{error}</p>}
      {notice && <p role="status">{notice}</p>}
      {!data && !error && <p role="status">Loading laboratory register…</p>}
      {data && (
        <>
          {!data.lots.length ? (
            <p>Post a delivery with a material batch to register a sample.</p>
          ) : (
            <button disabled={busy} onClick={() => setEditor("sample")}>
              Register sample
            </button>
          )}
          {editor === "sample" && (
            <form
              onSubmit={(e) => {
                const f = fields(e),
                  lot = data.lots[Number(f("lot"))];
                write(
                  "/samples",
                  {
                    receipt: lot.receipt_id,
                    material: lot.material_id,
                    batch: lot.batch,
                    reference: f("reference"),
                    sampledOn: f("sampled"),
                    method: f("method"),
                    unit: f("unit"),
                    criteriaSource: f("criteria"),
                    lower: f("lower") || null,
                    upper: f("upper") || null,
                  },
                  "Sample registered.",
                );
              }}
            >
              <h3>Delivery sample</h3>
              <label>
                Delivered batch
                <select name="lot">
                  {data.lots.map((l, i) => (
                    <option
                      value={i}
                      key={[l.receipt_id, l.material_id, l.batch].join("/")}
                    >
                      {l.delivery_reference} · {l.code} · {l.batch} · R
                      {l.revision}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Sample reference
                <input name="reference" required maxLength={100} />
              </label>
              <label>
                Date sampled
                <input
                  type="date"
                  name="sampled"
                  defaultValue={today}
                  max={today}
                  required
                />
              </label>
              <label>
                Property and test method
                <input name="method" required maxLength={240} />
              </label>
              <label>
                Measurement unit
                <input name="unit" required maxLength={40} />
              </label>
              <label>
                Specification clause or criteria source
                <input name="criteria" required maxLength={500} />
              </label>
              <p>Enter at least one inclusive limit in the measurement unit.</p>
              <label>
                Lower limit
                <input name="lower" inputMode="decimal" />
              </label>
              <label>
                Upper limit
                <input name="upper" inputMode="decimal" />
              </label>
              <button disabled={busy}>Save sample</button>
              <button
                type="button"
                disabled={busy}
                onClick={() => setEditor(null)}
              >
                Cancel
              </button>
            </form>
          )}
          {!data.samples.length && <p>No material samples recorded.</p>}
          {data.samples.map((s) => {
            const lot = data.lots.find(
              (l) =>
                l.receipt_id === s.receipt_id &&
                l.material_id === s.material_id &&
                l.batch === s.batch,
            );
            const records = data.results.filter((r) => r.sample_id === s.id),
              latest = records[0];
            return (
              <article key={s.id} aria-label={s.reference}>
                <h3>{s.reference}</h3>
                <p>
                  {lot?.code} · {lot?.name} · R{s.material_revision} ·{" "}
                  {lot?.specification}
                </p>
                <p>
                  Delivery {lot?.delivery_reference} · Batch {s.batch} · PO{" "}
                  {lot?.order_number} · {lot?.supplier}
                </p>
                <p>
                  Sampled {s.sampled_on} by {s.author} · {s.method}
                </p>
                <p>
                  {s.criteria_source} ·{" "}
                  {s.lower_bound && "Minimum " + s.lower_bound + " " + s.unit}{" "}
                  {s.upper_bound && "Maximum " + s.upper_bound + " " + s.unit}
                </p>
                {records.map((r) => (
                  <div key={r.id}>
                    <h4>
                      Result R{r.revision} ·{" "}
                      {r.finding === "outside"
                        ? "Outside limits"
                        : "Within limits"}
                    </h4>
                    <p>
                      {r.measured} {s.unit} · {r.laboratory} · Tested{" "}
                      {r.tested_on} · Entered by {r.author}
                    </p>
                    <a
                      href={
                        "/v1/projects/" +
                        project +
                        "/documents/" +
                        r.document_id +
                        "/" +
                        r.document_revision
                      }
                      target="_blank"
                      rel="noreferrer"
                    >
                      Original report · {r.document_name} R{r.document_revision}
                    </a>
                    {r.decision ? (
                      <p>
                        {r.decision === "returned" ? "Returned" : "Recorded"} by{" "}
                        {r.reviewer} · {r.reason}
                      </p>
                    ) : (
                      <p>Awaiting independent review</p>
                    )}
                    {data.manager && !r.own && !r.decision && (
                      <form
                        onSubmit={(e) => {
                          const f = fields(e);
                          write(
                            "/results/" + r.id + "/review",
                            { decision: f("decision"), reason: f("reason") },
                            "Laboratory review saved.",
                            false,
                          );
                        }}
                      >
                        <label>
                          Lab review decision
                          <select name="decision">
                            <option value="recorded">
                              Record laboratory evidence
                            </option>
                            <option value="returned">
                              Return for correction
                            </option>
                          </select>
                        </label>
                        <label>
                          Review reason
                          <input name="reason" required maxLength={1000} />
                        </label>
                        <button disabled={busy}>Save lab review</button>
                      </form>
                    )}
                  </div>
                ))}
                {(!latest || latest.decision === "returned") &&
                  (data.documents.length ? (
                    <button disabled={busy} onClick={() => setEditor(s.id)}>
                      Enter laboratory result
                    </button>
                  ) : (
                    <p>
                      Issue the original report in Drawings before entering the
                      result.
                      <NextStep to="Drawings" />
                    </p>
                  ))}
                {editor === s.id && (
                  <form
                    onSubmit={(e) => {
                      const f = fields(e),
                        doc = data.documents[Number(f("document"))];
                      write(
                        "/samples/" + s.id + "/results",
                        {
                          expectedRevision: latest?.revision ?? 0,
                          measured: f("measured"),
                          testedOn: f("tested"),
                          laboratory: f("laboratory"),
                          document: doc.id,
                          documentRevision: doc.revision,
                        },
                        "Laboratory result submitted.",
                      );
                    }}
                  >
                    <label>
                      Measured value ({s.unit})
                      <input inputMode="decimal" name="measured" required />
                    </label>
                    <label>
                      Testing laboratory
                      <input name="laboratory" required maxLength={160} />
                    </label>
                    <label>
                      Test date
                      <input
                        type="date"
                        name="tested"
                        min={s.sampled_on}
                        max={today}
                        defaultValue={today}
                        required
                      />
                    </label>
                    <label>
                      Issued report revision
                      <select name="document">
                        {data.documents.map((d, i) => (
                          <option key={d.id + d.revision} value={i}>
                            {d.name} · R{d.revision}
                          </option>
                        ))}
                      </select>
                    </label>
                    <button disabled={busy}>Submit laboratory result</button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => setEditor(null)}
                    >
                      Cancel
                    </button>
                  </form>
                )}
              </article>
            );
          })}
        </>
      )}
    </section>
  );
}
