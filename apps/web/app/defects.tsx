"use client";
import { NextStep } from "./components/next-step";
import { useState, useEffect, useRef, type FormEvent } from "react";
import type { DefectRegister } from "../../../packages/contracts/defects";
import type { Request } from "./rfqs";
import { readImage } from "./read-image";
import { fieldDay } from "../../../packages/contracts/field-day";

const caseLabels = {
  opened: "Open",
  assigned: "Assigned",
  submitted: "Awaiting review",
  returned: "Returned",
  closed: "Closed",
};
export default function Defects({
  project,
  request,
  onOpenCase,
}: {
  project: string;
  request: Request;
  onOpenCase: (id: string) => void;
}) {
  const url = "/v1/projects/" + project + "/defects";
  const [data, setData] = useState<DefectRegister | null>(null),
    [editing, setEditing] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [notice, setNotice] = useState("");
  const pending = useRef<{ payload: string; operation: string } | null>(null);
  const captureDay = useRef(fieldDay());
  useEffect(() => {
    let live = true;
    request<DefectRegister>(url)
      .then((d) => {
        if (live) setData(d);
      })
      .catch((e) => {
        if (live) setError(e.message);
      });
    return () => {
      live = false;
    };
  }, [url, request]);
  async function run(form?: FormData) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      if (form) {
        const text = (k: string) => String(form.get(k) ?? "").trim();
        const body = {
          title: text("title"),
          description: text("description"),
          severity: text("severity"),
          location: text("location"),
          package: text("package"),
          day: text("day"),
          offsetMinutes: captureDay.current.offsetMinutes,
          photo: await readImage(form.get("photo") as File),
        };
        const payload = JSON.stringify(body);
        if (pending.current?.payload !== payload)
          pending.current = { payload, operation: crypto.randomUUID() };
        await request(url, { ...body, operation: pending.current.operation });
      }
      setData(await request<DefectRegister>(url));
      setNotice(form ? "Defect reported." : "Defects refreshed.");
      if (form) {
        setEditing(false);
        pending.current = null;
      }
    } catch (e) {
      if ([401, 403, 404].includes((e as { status?: number }).status ?? 0)) {
        setData(null);
        setEditing(false);
      }
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    void run(new FormData(e.currentTarget));
  }
  return (
    <section className="panel boq" aria-label="Field defect register">
      <h2>Field defects</h2>
      <button disabled={busy} onClick={() => void run()}>
        Refresh defects
      </button>
      {error && <p role="alert">{error}</p>}
      {notice && <p role="status">{notice}</p>}
      {!data && !error && <p role="status">Loading field defects…</p>}
      {data && (
        <>
          {data.locations.length && data.packages.length ? (
            <button
              disabled={busy || editing}
              onClick={() => {
                captureDay.current = fieldDay();
                setEditing(true);
              }}
            >
              Report a defect
            </button>
          ) : (
            <p>
              Add a project location and work package in Project setup to report
              a defect.
              <NextStep to="Project setup" />
            </p>
          )}
          {editing && (
            <form onSubmit={submit}>
              <h3>Original observation</h3>
              <label>
                Defect title
                <input name="title" required maxLength={160} />
              </label>
              <label>
                Observed condition
                <textarea name="description" maxLength={2000} required />
              </label>
              <label>
                <span id="defect-severity-label">Severity</span>
                <select
                  aria-labelledby="defect-severity-label"
                  name="severity"
                  defaultValue=""
                  required
                >
                  <option disabled value="">
                    Select severity
                  </option>
                  <option value="minor">Minor</option>
                  <option value="major">Major</option>
                  <option value="critical">Critical</option>
                </select>
              </label>
              <label>
                Observation date
                <input
                  name="day"
                  type="date"
                  required
                  max={
                    fieldDay(new Date(), captureDay.current.offsetMinutes).day
                  }
                  defaultValue={captureDay.current.day}
                />
              </label>
              <label>
                <span id="defect-location-label">Observed location</span>
                <select
                  aria-labelledby="defect-location-label"
                  name="location"
                  required
                  defaultValue=""
                >
                  <option disabled value="">
                    Select location
                  </option>
                  {data.locations.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                <span id="defect-package-label">Affected work package</span>
                <select
                  aria-labelledby="defect-package-label"
                  name="package"
                  required
                  defaultValue=""
                >
                  <option disabled value="">
                    Select work package
                  </option>
                  {data.packages.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Original defect photograph
                <input
                  type="file"
                  name="photo"
                  accept="image/png,image/jpeg"
                  required
                />
              </label>
              <button disabled={busy}>Submit defect</button>
              <button
                type="button"
                disabled={busy}
                onClick={() => setEditing(false)}
              >
                Cancel
              </button>
            </form>
          )}
          {!data.records.length && <p>No field defects in your register.</p>}
          {data.records.map((d) => (
            <article key={d.id} aria-label={d.title}>
              <h3>{d.title}</h3>
              <p>
                <strong>{d.severity.toUpperCase()}</strong> · {d.location} ·{" "}
                {d.work_package}
              </p>
              <p>{d.description}</p>
              <p>
                Observed {d.observed_on} · {d.observer}
              </p>
              <a
                href={url + "/" + d.id + "/photo"}
                target="_blank"
                rel="noreferrer"
              >
                Original defect photograph
              </a>
              {d.case_status ? (
                <p>
                  {d.case_reference} · {caseLabels[d.case_status]} ·{" "}
                  {d.responsible_name} · Target {d.current_due}
                </p>
              ) : (
                <>
                  <p>Awaiting assignment</p>
                  {data.manager && (
                    <button disabled={busy} onClick={() => onOpenCase(d.id)}>
                      Assign for disposition
                    </button>
                  )}
                </>
              )}
            </article>
          ))}
        </>
      )}
    </section>
  );
}
