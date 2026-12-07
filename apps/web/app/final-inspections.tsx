"use client";
import { useState, type FormEvent } from "react";
import type {
  FinalInspection,
  InspectionRegister,
} from "../../../packages/contracts/inspections";
import { select } from "./site-form";
export function FinalInspections({
  register,
  members,
  busy,
  save,
  start,
}: {
  register: InspectionRegister;
  members: { id: string; name: string }[];
  busy: boolean;
  save: (path: string, body: Record<string, unknown>) => Promise<boolean>;
  start: (appointment: FinalInspection) => void;
}) {
  const [editor, edit] = useState<string | null>(null);
  const appointments = register.appointments ?? [];
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy || !editor) return;
    const f = new FormData(e.currentTarget),
      v = (key: string) => String(f.get(key) ?? "").trim();
    let ok;
    if (editor === "new") {
      const [code, rev] = v("template").split("/");
      ok = await save("", {
        reference: v("reference"),
        code,
        revision: Number(rev),
        package: v("package"),
        area: v("area"),
        inspector: v("inspector"),
        due: v("due"),
        instruction: v("instruction"),
      });
    } else ok = await save("/" + editor + "/cancel", { reason: v("reason") });
    if (ok) edit(null);
  }
  return (
    <section aria-label="Final inspection appointments">
      <h3>Final inspections</h3>
      {register.manager &&
        !editor &&
        register.templates.length > 0 &&
        register.packages.length > 0 && (
          <button disabled={busy} onClick={() => edit("new")}>
            Schedule final inspection
          </button>
        )}
      {editor && (
        <form onSubmit={submit}>
          <fieldset disabled={busy}>
            <legend>
              {editor === "new"
                ? "Schedule final inspection"
                : "Cancel appointment"}
            </legend>
            {editor === "new" ? (
              <>
                <label>
                  Appointment reference
                  <input name="reference" required maxLength={80} />
                </label>
                {select(
                  "Final inspection checklist",
                  "template",
                  register.templates.map((t) => ({
                    id: t.code + "/" + t.revision,
                    name: t.name + " · R" + t.revision,
                  })),
                )}
                {select(
                  "Final inspection package",
                  "package",
                  register.packages,
                )}
                <label>
                  Final inspection area
                  <input required name="area" maxLength={240} />
                </label>
                {select("Appointed inspector", "inspector", members)}
                <label>
                  Inspection due date
                  <input type="date" required name="due" />
                </label>
                <label>
                  Appointment instructions
                  <textarea name="instruction" required maxLength={2000} />
                </label>
              </>
            ) : (
              <label>
                Cancellation reason
                <textarea name="reason" required maxLength={2000} />
              </label>
            )}
            <button>
              {editor === "new"
                ? "Issue appointment"
                : "Confirm appointment cancellation"}
            </button>
            <button type="button" onClick={() => edit(null)}>
              Dismiss
            </button>
          </fieldset>
        </form>
      )}
      {appointments.length === 0 && (
        <p>No final inspection appointments in this view.</p>
      )}
      {appointments.map((a) => (
        <article key={a.id} aria-label={"Final inspection " + a.reference}>
          <h4>
            {a.reference} · {a.area}
          </h4>
          <p>
            {a.inspector_name} · {a.work_package} · Due {a.due_on}
          </p>
          <p>
            {a.template_name} · R{a.template_revision} · {a.instruction}
          </p>
          <p>
            {
              {
                scheduled: "Scheduled",
                cancelled: "Cancelled",
                recorded: "Independently reviewed",
                returned: "Returned for reinspection",
                awaiting_review: "Awaiting independent review",
              }[a.status]
            }
          </p>
          {a.cancellation && <p>{a.cancellation}</p>}
          {a.review_reason && <p>{a.review_reason}</p>}
          {a.inspection_id && (
            <a href={"#inspection-" + a.inspection_id}>
              Open field observation
            </a>
          )}
          {a.assigned_to_me && a.status === "scheduled" && (
            <button disabled={busy} onClick={() => start(a)}>
              Start appointed inspection
            </button>
          )}
          {register.manager && !editor && a.status === "scheduled" && (
            <button disabled={busy} onClick={() => edit(a.id)}>
              Cancel appointment
            </button>
          )}
        </article>
      ))}
    </section>
  );
}
