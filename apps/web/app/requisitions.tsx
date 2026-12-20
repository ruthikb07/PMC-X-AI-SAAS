"use client";
import { NextStep } from "./components/next-step";
import { useTaskChoice, useReviewTarget } from "./components/task-choice";
import { useEffect, useRef, useState, type FormEvent } from "react";
import type { RequisitionRegister } from "../../../packages/contracts/views";
type Request = <T>(url: string, body?: unknown) => Promise<T>;
type RecordRow = RequisitionRegister["records"][number];
export default function Requisitions({
  project,
  manager,
  request,
}: {
  project: string;
  manager: boolean;
  request: Request;
}) {
  const url = "/v1/projects/" + project + "/requisitions";
  const [data, setData] = useState<RequisitionRegister | null>(null),
    [edit, setEdit] = useState<RecordRow | "new" | null>(null),
    [error, setError] = useState(""),
    [notice, setNotice] = useState(""),
    [busy, setBusy] = useState(false);
  const pending = useRef<{ key: string; operation: string } | null>(null);
  const source = edit && edit !== "new" ? edit : null;
  useEffect(() => {
    let alive = true;
    request<RequisitionRegister>(url)
      .then((r) => {
        if (alive) setData(r);
      })
      .catch((e) => {
        if (alive) setError(e.message);
      });
    return () => {
      alive = false;
    };
  }, [request, url]);
  async function run(fn?: () => Promise<string>) {
    setError("");
    setNotice("");
    setBusy(true);
    try {
      const message = await fn?.();
      const result = await request<RequisitionRegister>(url);
      setData(result);
      setEdit(null);
      setNotice(message ?? "Register refreshed.");
    } catch (e) {
      if ([401, 403, 404].includes((e as { status?: number }).status ?? 0)) {
        setData(null);
        setEdit(null);
      }
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!data) return;
    const fields = new FormData(e.currentTarget);
    const lines = data.materials
      .map((m) => ({
        material: m.id,
        revision: m.revision,
        quantity: String(fields.get(m.id) ?? "").trim(),
      }))
      .filter((l) => l.quantity);
    if (!lines.length) {
      setError("Enter a quantity for at least one material.");
      return;
    }
    const body = {
        package: fields.get("package"),
        purpose: fields.get("purpose"),
        requiredBy: fields.get("requiredBy"),
        replaces: source?.id,
        lines,
      },
      key = JSON.stringify(body);
    if (pending.current?.key !== key)
      pending.current = { key, operation: crypto.randomUUID() };
    const operation = pending.current.operation;
    void run(async () => {
      const result = await request<{ number: number; revision: number }>(url, {
        ...body,
        operation,
      });
      mode.choose("history");
      return (
        "Submitted MR-" + result.number + " · Revision " + result.revision + "."
      );
    });
  }
  useReviewTarget(!!data);
  const mode = useTaskChoice(
    data?.records.some((r) => manager && !r.own && r.status === "submitted")
      ? "history"
      : "new",
  );
  return (
    <section className="panel boq">
      <h2>Material requisitions</h2>
      {error && <p role="alert">{error}</p>}
      {notice && <p role="status">{notice}</p>}
      <button disabled={busy} onClick={() => void run()}>
        Refresh requisitions
      </button>
      {!data && !error && <p role="status">Loading requisitions…</p>}
      {data && (
        <>
          {mode.picker({
            new: [
              "Request materials",
              "Choose where the materials will be used and when you need them. Enter quantities only for the items required.",
            ],
            history: [
              "Request history",
              "Track past requests, correct a return or review another person’s request.",
            ],
          })}
          <div hidden={!mode.show("new")}>
            {!data.packages.length || !data.materials.length ? (
              <p>
                A work package and an active material are required to submit a
                requisition.
                <NextStep to="Materials" />
                <NextStep to="Project setup" />
              </p>
            ) : (
              !edit && (
                <button
                  disabled={busy}
                  onClick={() => {
                    pending.current = null;
                    setEdit("new");
                  }}
                >
                  New requisition
                </button>
              )
            )}
            {edit && (
              <form key={source?.id ?? "new"} onSubmit={submit}>
                <fieldset disabled={busy}>
                  <legend>
                    {source
                      ? "Revise MR-" + source.number
                      : "New material requisition"}
                  </legend>
                  {source && (
                    <p>
                      Review the current specifications and quantities before
                      resubmitting. Retired materials cannot be included.
                    </p>
                  )}
                  <label>
                    Work package
                    <select
                      aria-label="Work package"
                      name="package"
                      required
                      defaultValue={source?.package_id ?? ""}
                    >
                      <option disabled value="">
                        Choose work package
                      </option>
                      {data.packages.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Required by
                    <input
                      name="requiredBy"
                      type="date"
                      required
                      defaultValue={source?.required_by}
                    />
                  </label>
                  <label>
                    Reason for request
                    <textarea
                      name="purpose"
                      required
                      maxLength={1500}
                      defaultValue={source?.purpose}
                    />
                  </label>
                  {data.materials.map((m) => (
                    <label key={m.id}>
                      Quantity · {m.code} ({m.unit})
                      <span>
                        {m.name} · Rev {m.revision} · {m.specification}
                      </span>
                      <input
                        name={m.id}
                        aria-label={"Quantity for " + m.code}
                        inputMode="decimal"
                        pattern="[0-9]{1,12}(\.[0-9]{1,3})?"
                        defaultValue={
                          source?.lines.find(
                            (l) =>
                              l.material === m.id && l.revision === m.revision,
                          )?.quantity
                        }
                      />
                    </label>
                  ))}
                  <button>Submit requisition</button>
                  <button type="button" onClick={() => setEdit(null)}>
                    Cancel entry
                  </button>
                </fieldset>
              </form>
            )}
          </div>
          <div hidden={!mode.show("history")}>
            <h3>Request history</h3>
            {!data.records.length && <p>No requisitions recorded.</p>}
            {data.records.map((r) => (
              <article key={r.id} id={"request-" + r.id}>
                <h3>
                  MR-{r.number} · Revision {r.revision} · {r.status}
                </h3>
                <p>
                  {r.package} · Required by {r.required_by}
                </p>
                <p>{r.purpose}</p>
                <div className="boq-ledger">
                  <table
                    aria-label={
                      "MR-" + r.number + " revision " + r.revision + " items"
                    }
                  >
                    <thead>
                      <tr>
                        <th>Material</th>
                        <th>Specification</th>
                        <th>Quantity</th>
                      </tr>
                    </thead>
                    <tbody>
                      {r.lines.map((l) => (
                        <tr key={l.material}>
                          <td>
                            {l.code} · {l.name} · Rev {l.revision}
                            {!l.current && " · Material changed"}
                          </td>
                          <td>{l.specification}</td>
                          <td>
                            {l.quantity} {l.unit}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <p>
                  Requested by {r.requester}
                  {r.reviewer && " · Reviewed by " + r.reviewer}
                </p>
                {r.reason && <p>{r.reason}</p>}
                {r.own && r.status === "returned" && !r.replaced && (
                  <button
                    disabled={busy}
                    onClick={() => {
                      setEdit(r);
                      mode.choose("new");
                      pending.current = null;
                    }}
                  >
                    Revise MR-{r.number}
                  </button>
                )}
                {manager && !r.own && r.status === "submitted" && (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      const body = Object.fromEntries(
                        new FormData(e.currentTarget),
                      );
                      void run(async () => {
                        await request(url + "/" + r.id + "/review", body);
                        return "Requisition decision saved.";
                      });
                    }}
                  >
                    <fieldset disabled={busy}>
                      <legend>Review MR-{r.number}</legend>
                      <label>
                        Requisition decision
                        <select
                          aria-label="Requisition decision"
                          required
                          name="decision"
                          defaultValue=""
                        >
                          <option disabled value="">
                            Choose decision
                          </option>
                          <option
                            value="approved"
                            disabled={r.lines.some((l) => !l.current)}
                          >
                            Approve
                          </option>
                          <option value="returned">Return for revision</option>
                        </select>
                      </label>
                      <label>
                        Review note (required for return)
                        <input name="reason" maxLength={1000} />
                      </label>
                      <button>Record requisition decision</button>
                    </fieldset>
                  </form>
                )}
              </article>
            ))}
          </div>
        </>
      )}
    </section>
  );
}
