"use client";
import { useRef, useState, type FormEvent } from "react";
import type { Report } from "../../../../packages/contracts/views";
import type { ScreenProps } from "../lib/workspace-routes";
import { Entry } from "./forms";

function quantity(value: string) {
  return value.includes(".")
    ? value.replace(/0+$/, "").replace(/\.$/, "")
    : value;
}
export function ReportCard({
  report: r,
  project,
  post,
  review,
  correct,
}: {
  report: Report;
  project: string;
  post: ScreenProps["post"];
  review: boolean;
  correct?: () => void;
}) {
  const [returning, setReturning] = useState(false);
  return (
    <article className="report">
      <div>
        <span className={"pill " + r.status}>{r.status}</span>{" "}
        <span className="date">{r.work_date}</span>
      </div>
      <h3>{r.task}</h3>
      <p>
        <strong>
          {quantity(r.quantity)} {r.unit}
        </strong>{" "}
        · {r.notes}
      </p>
      <a
        href={"/v1/projects/" + project + "/reports/" + r.id + "/photo"}
        target="_blank"
        rel="noreferrer"
      >
        View photograph ↗
      </a>
      {r.reason && <p>Review note · {r.reason}</p>}
      {correct && <button onClick={correct}>Correct report</button>}
      {review && r.status === "submitted" && r.own && (
        <p>Another manager must review your report.</p>
      )}
      {review && !r.own && r.status === "submitted" && (
        <Entry
          label="Record decision"
          submit={(v) =>
            post("/reports/" + r.id + "/review", { ...v, version: 1 })
          }
        >
          <label>
            Decision
            <select
              aria-label="Decision"
              required
              name="decision"
              defaultValue=""
              onChange={(e) => setReturning(e.target.value === "returned")}
            >
              <option value="" disabled>
                Choose a decision
              </option>
              <option value="approved">Approve</option>
              <option value="returned">Return for correction</option>
            </select>
          </label>
          <label>
            Review note
            <input
              name="reason"
              required={returning}
              maxLength={1000}
              placeholder={
                returning ? "What needs to change?" : "Optional when approving"
              }
            />
          </label>
        </Entry>
      )}
    </article>
  );
}

function readPhoto(file: File) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1]);
    reader.onerror = () =>
      reject(new Error("Unable to read this photo. Choose another image."));
    reader.readAsDataURL(file);
  });
}

export default function Reports({
  project,
  manager,
  post,
  overview: data,
  navigate,
}: ScreenProps) {
  const [correction, setCorrection] = useState<Report | null>(null),
    [taskId, setTask] = useState(""),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [notice, setNotice] = useState("");
  const attempt = useRef<{ key: string; operation: string } | null>(null);
  const photoForm = useRef<HTMLFormElement>(null);
  const selected = data.tasks.find((t) => t.id === taskId);
  const capture = data.role === "engineer" && !data.archived;
  async function send(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy || !selected) return;
    const form = e.currentTarget,
      f = new FormData(form);
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const file = f.get("photo") as File;
      if (
        !file?.size ||
        !["image/jpeg", "image/png"].includes(file.type) ||
        file.size > 4500000
      )
        throw new Error("Select a JPEG or PNG photo up to 4.5 MB.");
      const payload = {
        task_id: selected.id,
        corrects: correction?.id,
        work_date: f.get("date"),
        quantity: String(f.get("quantity")).trim(),
        notes: String(f.get("notes")).trim(),
        photo: await readPhoto(file),
      };
      if (!/[1-9]/.test(payload.quantity) || !payload.notes)
        throw new Error("Enter a positive quantity and describe the work.");
      const key = JSON.stringify(payload);
      if (attempt.current?.key !== key)
        attempt.current = { key, operation: crypto.randomUUID() };
      await post("/reports", {
        ...payload,
        operation: attempt.current.operation,
      });
      attempt.current = null;
      setCorrection(null);
      setTask("");
      form.reset();
      setNotice("Report sent for review.");
    } catch (e) {
      setError(
        (e as { status?: number }).status === 0
          ? "Connection lost. Keep this page open and submit again when connected."
          : (e as Error).message,
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      {capture && (
        <section className="guide field-entry">
          <p className="kicker">Site entry</p>
          <h2>{correction ? "Correct your report" : "Report progress"}</h2>
          <p>
            Use a photo and quantity for completed work. For weather, labour or
            delays, use the site diary.
          </p>
          <button
            className="quiet"
            onClick={() => navigate("Issues & site log")}
          >
            Record site conditions
          </button>
          {notice && <p role="status">{notice}</p>}
          {!data.tasks.length ? (
            <p>Ask your manager to assign a task before reporting progress.</p>
          ) : (
            <form ref={photoForm} key={correction?.id ?? "new"} onSubmit={send}>
              <fieldset disabled={busy}>
                {correction && (
                  <p>
                    Enter the full corrected quantity and attach a photo. The
                    previous entry stays in history. {correction.reason}
                  </p>
                )}
                <label>
                  Assigned task
                  <select
                    aria-label="Assigned task"
                    disabled={!!correction}
                    required
                    value={taskId}
                    onChange={(e) => setTask(e.target.value)}
                  >
                    <option value="" disabled>
                      Choose your work
                    </option>
                    {data.tasks.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name} · {t.location} · {t.package}
                      </option>
                    ))}
                  </select>
                </label>
                {selected && (
                  <p>
                    {quantity(selected.approved)} of{" "}
                    {quantity(selected.planned)} {selected.unit} approved
                  </p>
                )}
                <div className="field-pair">
                  <label>
                    Work date
                    <input
                      required
                      name="date"
                      type="date"
                      defaultValue={correction?.work_date ?? data.projectDate}
                    />
                  </label>
                  <label>
                    Completed quantity{" "}
                    {selected?.unit && "(" + selected.unit + ")"}
                    <input
                      aria-label="Completed quantity"
                      required
                      name="quantity"
                      inputMode="decimal"
                      pattern="(?:0|[1-9][0-9]{0,11})(?:[.][0-9]{1,3})?"
                      title="Use a positive number with up to three decimal places"
                      defaultValue={
                        correction ? quantity(correction.quantity) : ""
                      }
                    />
                  </label>
                </div>
                <label>
                  Work notes
                  <textarea
                    aria-label="Work notes"
                    name="notes"
                    required
                    maxLength={2000}
                    rows={2}
                    defaultValue={correction?.notes}
                    placeholder="What did you finish today?"
                  />
                </label>
                <label>
                  Site photograph
                  <input
                    type="file"
                    name="photo"
                    required
                    accept="image/jpeg,image/png"
                  />
                </label>
                <small>
                  JPEG or PNG up to 4.5 MB. Stay connected until the save is
                  confirmed.
                </small>
                {error && <p role="alert">{error}</p>}
                <button disabled={!selected || busy}>
                  {busy ? "Sending…" : "Submit progress report"}
                </button>
                {correction && (
                  <button
                    type="button"
                    className="quiet"
                    onClick={() => {
                      setCorrection(null);
                      setTask("");
                      setError("");
                    }}
                  >
                    Cancel correction
                  </button>
                )}
              </fieldset>
            </form>
          )}
        </section>
      )}
      <section>
        <h2>Field reports</h2>
        {data.reports.length ? (
          data.reports.map((r) => (
            <ReportCard
              key={r.id}
              project={project}
              post={post}
              report={r}
              review={manager && !data.archived}
              correct={
                capture && r.status === "returned"
                  ? () => {
                      setNotice("");
                      setError("");
                      setTask(r.task_id);
                      setCorrection(r);
                      requestAnimationFrame(() =>
                        photoForm.current?.scrollIntoView({ block: "start" }),
                      );
                    }
                  : undefined
              }
            />
          ))
        ) : (
          <p>No daily reports yet.</p>
        )}
      </section>
    </>
  );
}
