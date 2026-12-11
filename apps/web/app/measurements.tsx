"use client";
import { useEffect, useRef, useState } from "react";
import type { MeasurementBook } from "../../../packages/contracts/views";
import type { ProjectOverview } from "./lib/workspace-routes";

export default function Measurements({
  project,
  overview,
  request,
}: {
  project: string;
  overview: ProjectOverview;
  request: <T>(url: string, body?: unknown) => Promise<T>;
}) {
  const url = "/v1/projects/" + project + "/measurements";
  const [book, setBook] = useState<MeasurementBook | null>(null);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const [source, setSource] = useState("");
  const pending = useRef<{ signature: string; operation: string } | null>(null);
  useEffect(() => {
    let active = true;
    request<MeasurementBook>(url)
      .then((data) => {
        if (active) setBook(data);
      })
      .catch((e) => {
        if (active) setError(e.message);
      });
    return () => {
      active = false;
    };
  }, [url, request]);
  const reports = overview.reports.filter((r) => r.status === "approved");
  const selected = reports.find((r) => r.id === source);
  const choices =
    book?.baseline?.items.filter((l) => l.unit === selected?.unit) ?? [];
  async function write(path: string, body: unknown, form: HTMLFormElement) {
    setBusy(true);
    setError("");
    try {
      await request(url + path, body);
      const updated = await request<MeasurementBook>(url);
      setBook(updated);
      pending.current = null;
      form.reset();
      setSource("");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="panel boq">
      <h2>Measurement book</h2>
      {error && <p role="alert">{error}</p>}
      {!book && !error && <p role="status">Loading measurements…</p>}
      {book && (
        <>
          {overview.role === "engineer" &&
            (book.baseline && reports.length ? (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const form = e.currentTarget;
                  const data = {
                    ...Object.fromEntries(new FormData(form)),
                    report: source,
                    revision: book.baseline!.revision,
                  };
                  const signature = JSON.stringify(data);
                  if (pending.current?.signature !== signature)
                    pending.current = {
                      signature,
                      operation: crypto.randomUUID(),
                    };
                  void write(
                    "",
                    { ...data, operation: pending.current.operation },
                    form,
                  );
                }}
              >
                <h3>Record measured work</h3>
                <label>
                  Approved site report
                  <select
                    aria-label="Approved site report"
                    value={source}
                    required
                    onChange={(e) => setSource(e.target.value)}
                  >
                    <option value="">Select report</option>
                    {reports.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.work_date} · {r.task} · {r.quantity} {r.unit} ·{" "}
                        {r.notes}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  BOQ item · revision {book.baseline.revision}
                  <select
                    aria-label="BOQ item"
                    required
                    name="code"
                    key={source}
                    defaultValue=""
                  >
                    <option value="">Select item</option>
                    {choices.map((l) => (
                      <option key={l.code} value={l.code}>
                        {l.code} · {l.description} ({l.unit})
                      </option>
                    ))}
                  </select>
                </label>
                {selected && !choices.length && (
                  <p>No approved BOQ item uses {selected.unit}.</p>
                )}
                <label>
                  Measured quantity
                  <input name="quantity" required inputMode="decimal" />
                </label>
                <label>
                  Measurement particulars
                  <textarea name="particulars" required maxLength={2000} />
                </label>
                <button disabled={busy || !choices.length}>
                  Submit measurement
                </button>
              </form>
            ) : (
              <p>
                Recording requires an approved site report and an approved BOQ.
              </p>
            ))}
          {!book.records.length && <p>No measurements recorded.</p>}
          {book.records.map((r) => (
            <article className="report" key={r.id}>
              <span className={"pill " + r.status}>{r.status}</span>
              <h3>
                {r.item_code} · {r.quantity} {r.unit}
              </h3>
              <p>
                {r.task} · {r.work_date} · BOQ revision {r.boq_revision}
              </p>
              <p>{r.particulars}</p>
              <p>Measured by {r.engineer}</p>
              <a
                target="_blank"
                rel="noreferrer"
                href={
                  "/v1/projects/" +
                  project +
                  "/reports/" +
                  r.report_id +
                  "/photo"
                }
              >
                View measurement evidence
              </a>
              {r.evidence_superseded && (
                <p>Site evidence superseded. Reconcile before billing.</p>
              )}
              {r.reviewer && (
                <p>
                  Reviewed by {r.reviewer}
                  {r.reason ? " · " + r.reason : ""}
                </p>
              )}
              {overview.role === "manager" && r.status === "submitted" && (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    const form = e.currentTarget;
                    void write(
                      "/" + r.id + "/review",
                      Object.fromEntries(new FormData(form)),
                      form,
                    );
                  }}
                >
                  <label>
                    Measurement decision
                    <select
                      aria-label="Measurement decision"
                      name="decision"
                      defaultValue={r.evidence_superseded ? "returned" : ""}
                      required
                    >
                      <option value="" disabled>
                        Select decision
                      </option>
                      <option disabled={r.evidence_superseded} value="approved">
                        Approve
                      </option>
                      <option value="returned">Return</option>
                    </select>
                  </label>
                  <label>
                    Measurement review note
                    <input name="reason" maxLength={1000} />
                  </label>
                  <button disabled={busy}>Record measurement decision</button>
                </form>
              )}
            </article>
          ))}
        </>
      )}
    </section>
  );
}
