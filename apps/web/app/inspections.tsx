"use client";
import { NextStep } from "./components/next-step";
import { useEffect, useRef, useState, type FormEvent } from "react";
import type {
  Checklist,
  FinalInspection,
  InspectionRecord,
  InspectionRegister,
} from "../../../packages/contracts/inspections";
import type { Request } from "./rfqs";
import { readImage } from "./read-image";
import { FinalInspections } from "./final-inspections";

type Draft = {
  checklist: Checklist;
  previous?: InspectionRecord;
  appointment?: FinalInspection;
};
const labels = {
  pass: "Passed",
  fail: "Failed",
  na: "Not applicable",
} as const;
const text = (f: FormData, k: string) => String(f.get(k) ?? "");
export default function Inspections({
  project,
  request,
  members,
}: {
  project: string;
  request: Request;
  members: { id: string; name: string }[];
}) {
  const url = "/v1/projects/" + project + "/inspections";
  const [data, setData] = useState<InspectionRegister | null>(null),
    [error, setError] = useState(""),
    [notice, setNotice] = useState(""),
    [busy, setBusy] = useState(false);
  const [editor, setEditor] = useState<Checklist | "new" | null>(null),
    [draft, setDraft] = useState<Draft | null>(null);
  const pending = useRef<{ content: string; id: string } | null>(null);
  useEffect(() => {
    let live = true;
    request<InspectionRegister>(url)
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
  async function run(action?: () => Promise<string>) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const message = await action?.();
      const next = await request<InspectionRegister>(url);
      setData(next);
      if (action) {
        setEditor(null);
        setDraft(null);
        pending.current = null;
      }
      setNotice(message ?? "Inspection register refreshed.");
      return true;
    } catch (e) {
      if ([401, 403, 404].includes((e as { status?: number }).status ?? 0)) {
        setData(null);
        setEditor(null);
        setDraft(null);
      }
      setError((e as Error).message);
      return false;
    } finally {
      setBusy(false);
    }
  }
  async function save(path: string, body: Record<string, unknown>) {
    const content = JSON.stringify([path, body]);
    if (pending.current?.content !== content)
      pending.current = { content, id: crypto.randomUUID() };
    await request(path, { ...body, operation: pending.current.id });
  }
  function publish(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    void run(async () => {
      await save(url + "/templates", {
        code: text(f, "code"),
        expectedRevision: editor && editor !== "new" ? editor.revision : 0,
        name: text(f, "name"),
        items: text(f, "items")
          .split(/\r?\n/)
          .map((s) => s.trim())
          .filter(Boolean),
      });
      return "Checklist issued.";
    });
  }
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!draft) return;
    const f = new FormData(e.currentTarget),
      { checklist, previous } = draft;
    void run(async () => {
      await save(url, {
        code: checklist.code,
        templateRevision: checklist.revision,
        package:
          previous?.package_id ??
          draft.appointment?.package_id ??
          text(f, "package"),
        ...(draft.appointment
          ? { finalAppointment: draft.appointment.id }
          : {}),
        day: text(f, "day"),
        area: text(f, "area"),
        previous: previous?.id ?? null,
        answers: checklist.items.map((_, i) => ({
          outcome: text(f, "result" + i),
          note: text(f, "note" + i),
        })),
        photo: await readImage(f.get("photo") as File),
      });
      return "Inspection submitted for independent review.";
    });
  }
  function review(e: FormEvent<HTMLFormElement>, id: string) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    void run(async () => {
      await request(url + "/" + id + "/review", {
        decision: text(f, "decision"),
        reason: text(f, "reason"),
      });
      return "Inspection review saved.";
    });
  }
  return (
    <section className="panel boq" aria-label="Quality inspections">
      <h2>Quality inspections</h2>
      <button disabled={busy} onClick={() => void run()}>
        Refresh inspections
      </button>
      {error && <p role="alert">{error}</p>}
      {notice && <p role="status">{notice}</p>}
      {!data && !error && <p role="status">Loading inspections…</p>}
      {data && (
        <>
          {!editor && !draft && (
            <FinalInspections
              register={data}
              members={members}
              busy={busy}
              save={(path, body) =>
                run(async () => {
                  await save(
                    "/v1/projects/" + project + "/final-inspections" + path,
                    body,
                  );
                  return "Final inspection appointment saved.";
                })
              }
              start={(a) =>
                setDraft({
                  checklist: {
                    code: a.code,
                    revision: a.template_revision,
                    name: a.template_name,
                    items: a.items,
                  },
                  appointment: a,
                })
              }
            />
          )}
          <h3>Issued checklists</h3>
          {data.manager && !editor && !draft && (
            <button disabled={busy} onClick={() => setEditor("new")}>
              Create checklist
            </button>
          )}
          {!data.templates.length && (
            <p>No checklist has been issued for this project.</p>
          )}
          {data.templates.map((t) => (
            <article key={t.code} aria-label={t.code + " checklist"}>
              <h4>
                {t.name} · {t.code} R{t.revision}
              </h4>
              <details>
                <summary>{t.items.length} inspection checks</summary>
                <ol>
                  {t.items.map((i) => (
                    <li key={i}>{i}</li>
                  ))}
                </ol>
              </details>
              {!editor && !draft && (
                <>
                  <button
                    disabled={busy || !data.packages.length}
                    onClick={() => setDraft({ checklist: t })}
                  >
                    Start inspection
                  </button>
                  {data.manager && (
                    <button disabled={busy} onClick={() => setEditor(t)}>
                      Revise checklist
                    </button>
                  )}
                </>
              )}
            </article>
          ))}
          {!data.packages.length && (
            <p>
              Create a work package in Project setup to record inspections.{" "}
              <NextStep to="Project setup" />
            </p>
          )}
          {editor && (
            <form onSubmit={publish}>
              <fieldset disabled={busy}>
                <legend>
                  {editor === "new"
                    ? "Issue checklist"
                    : "Issue revised checklist"}
                </legend>
                <label>
                  Checklist code
                  <input
                    name="code"
                    required
                    maxLength={40}
                    readOnly={editor !== "new"}
                    defaultValue={editor === "new" ? "" : editor.code}
                  />
                </label>
                <label>
                  Checklist name
                  <input
                    name="name"
                    required
                    maxLength={140}
                    defaultValue={editor === "new" ? "" : editor.name}
                  />
                </label>
                <label>
                  Checks, one per line
                  <textarea
                    name="items"
                    rows={5}
                    required
                    defaultValue={
                      editor === "new" ? "" : editor.items.join("\n")
                    }
                  />
                </label>
                <button>Issue checklist</button>
                <button type="button" onClick={() => setEditor(null)}>
                  Cancel checklist
                </button>
              </fieldset>
            </form>
          )}
          {draft && (
            <form onSubmit={submit}>
              <fieldset disabled={busy}>
                <legend>
                  {draft.previous ? "Reinspection" : "Field inspection"} ·{" "}
                  {draft.checklist.code} R{draft.checklist.revision}
                </legend>
                {draft.previous ? (
                  <p>
                    {draft.previous.work_package} · Follow up the original
                    checklist. Reviewer’s reason: {draft.previous.reason}
                  </p>
                ) : draft.appointment ? (
                  <p>
                    Final inspection {draft.appointment.reference} ·{" "}
                    {draft.appointment.work_package} ·{" "}
                    {draft.appointment.instruction}
                  </p>
                ) : (
                  <label>
                    Inspection work package
                    <select name="package" required defaultValue="">
                      <option value="">Select package</option>
                      {data.packages.map((p) => (
                        <option value={p.id} key={p.id}>
                          {p.name}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                <label>
                  Inspection date
                  <input
                    name="day"
                    type="date"
                    min={draft.previous?.work_date}
                    required
                  />
                </label>
                <label>
                  Inspection area
                  <input
                    name="area"
                    defaultValue={
                      draft.previous?.area ?? draft.appointment?.area
                    }
                    readOnly={!!draft.previous || !!draft.appointment}
                    required
                    maxLength={240}
                  />
                </label>
                {draft.checklist.items.map((item, i) => (
                  <fieldset key={i}>
                    <legend>{item}</legend>
                    <label>
                      {item} result
                      <select name={"result" + i} required defaultValue="">
                        <option value="">Select observation</option>
                        {Object.entries(labels).map(([v, n]) => (
                          <option value={v} key={v}>
                            {n}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      {item} note
                      <textarea name={"note" + i} maxLength={1000} />
                    </label>
                  </fieldset>
                ))}
                <p>Explain every failed or inapplicable check.</p>
                <label>
                  Inspection photograph
                  <input
                    type="file"
                    accept="image/jpeg,image/png"
                    name="photo"
                    required
                  />
                </label>
                <button>Submit inspection</button>
                <button type="button" onClick={() => setDraft(null)}>
                  Cancel inspection
                </button>
              </fieldset>
            </form>
          )}
          <h3>Field observations</h3>
          {!data.records.length && (
            <p>No inspections are available for review.</p>
          )}
          {data.records.map((r) => (
            <article
              key={r.id}
              id={"inspection-" + r.id}
              aria-label={r.area + " inspection " + r.work_date}
            >
              <h4>
                {r.area} ·{" "}
                {r.decision === "recorded"
                  ? "Recorded"
                  : r.decision === "returned"
                    ? "Returned"
                    : "Awaiting review"}
              </h4>
              <p>
                {r.name} · {r.code} R{r.template_revision} · {r.work_package} ·{" "}
                {r.work_date} · {r.author}
              </p>
              <ul>
                {r.items.map((item, i) => (
                  <li key={item}>
                    <strong>
                      {labels[r.outcomes[i]]} · {item}
                    </strong>
                    {r.notes[i] && " · " + r.notes[i]}
                  </li>
                ))}
              </ul>
              <a
                href={url + "/" + r.id + "/photo"}
                target="_blank"
                rel="noreferrer"
              >
                Inspection photograph
              </a>
              <p>Record {r.id}</p>
              {r.previous_id && <p>Follow-up to {r.previous_id}</p>}
              {r.follow_up && <p>Follow-up inspection {r.follow_up}</p>}
              {r.decision && (
                <p>
                  Reviewed by {r.reviewer} · {r.reason}
                </p>
              )}
              {r.own &&
                r.decision === "returned" &&
                !r.follow_up &&
                !draft &&
                !editor && (
                  <button
                    disabled={busy}
                    onClick={() =>
                      setDraft({
                        previous: r,
                        checklist: {
                          code: r.code,
                          revision: r.template_revision,
                          name: r.name,
                          items: r.items,
                        },
                      })
                    }
                  >
                    Reinspect returned work
                  </button>
                )}
              {!r.decision && r.own && (
                <p>Awaiting a different project manager.</p>
              )}
              {!r.decision && data.manager && !r.own && (
                <form onSubmit={(e) => review(e, r.id)}>
                  <fieldset disabled={busy}>
                    <legend>Independent review</legend>
                    <label>
                      Inspection decision
                      <select name="decision" required defaultValue="">
                        <option value="">Select decision</option>
                        <option value="returned">Return for follow-up</option>
                        {!r.outcomes.includes("fail") && (
                          <option value="recorded">Record observations</option>
                        )}
                      </select>
                    </label>
                    <label>
                      Inspection review reason
                      <textarea name="reason" required maxLength={1000} />
                    </label>
                    <button>Save inspection review</button>
                  </fieldset>
                </form>
              )}
            </article>
          ))}
        </>
      )}
    </section>
  );
}
