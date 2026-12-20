"use client";
import { NextStep } from "./components/next-step";
import { useEffect, useRef, useState, type FormEvent } from "react";
import type { Request } from "./rfqs";

type Code = { code: string; revision: number; name: string };
type Evidence = { id: string; name: string; revision: number };
type Entry = {
  id: string;
  reference: string;
  incurredOn: string;
  amount: string;
  document: string;
  documentRevision: number;
};
type Order = {
  kind: string;
  id: string;
  reference: string;
  counterparty: string;
  amount: string;
};
type Line = Code & { budget: string | null; actual: string; entries: Entry[] };
type Basis = {
  currency: string;
  basisKey: string;
  budgetRevision: number | null;
  budget: string | null;
  actual: string;
  committed: string;
  orders: Order[];
  lines: Line[];
};
type Estimate = {
  etc: string | null;
  assumption: string;
  eac: string | null;
  variance: string | null;
};
type Forecast = Omit<Basis, "lines"> &
  Omit<Estimate, "assumption"> & {
    id: string;
    revision: number;
    status: "submitted" | "approved" | "returned";
    actor: string;
    preparer: string;
    submittedAt: string;
    assumptions: string;
    document: string;
    documentRevision: number;
    documentName: string;
    reason: string | null;
    reviewer: string | null;
    lines: (Line & Estimate)[];
  };
type Register = {
  viewer: string;
  codes: Code[];
  documents: Evidence[];
  bases: Basis[];
  forecasts: Forecast[];
};
type DraftLine = Line & { remaining: string; assumption: string };
const statusLabels = {
  submitted: "Submitted",
  approved: "Approved",
  returned: "Returned",
};
const amountPattern = "[0-9]{1,30}([.][0-9]{1,2})?";
const decimal = /^\d{1,30}(\.\d{1,2})?$/;
const currencies = ["INR", "AED", "USD", "GBP", "EUR"];
function cents(s: string) {
  const [whole, part = ""] = s.split(".");
  return BigInt(whole) * 100n + BigInt(part.padEnd(2, "0"));
}
function money(c: bigint) {
  const abs = c < 0n ? -c : c;
  return (
    (c < 0n ? "-" : "") +
    (abs / 100n).toString() +
    "." +
    (abs % 100n).toString().padStart(2, "0")
  );
}

export default function CostForecasts({
  project,
  request,
}: {
  project: string;
  request: Request;
}) {
  const projectBase = "/v1/projects/" + project,
    url = projectBase + "/cost-forecasts";
  const [register, setRegister] = useState<Register | null>(null),
    [currency, setCurrency] = useState("INR");
  const [draft, setDraft] = useState<{
    basis: Basis;
    expectedRevision: number;
    lines: DraftLine[];
  } | null>(null);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [notice, setNotice] = useState("");
  const lock = useRef(false),
    retry = useRef<{ key: string; operation: string } | null>(null);
  useEffect(() => {
    let live = true;
    request<Register>(url)
      .then((r) => {
        if (live) setRegister(r);
      })
      .catch((e) => {
        if (live) setError(e.message);
      });
    return () => {
      live = false;
    };
  }, [request, url]);
  const basis = register?.bases.find((b) => b.currency === currency);
  const history =
    register?.forecasts.filter((f) => f.currency === currency) ?? [];
  const approved = history.find((f) => f.status === "approved");
  async function run(
    path?: string,
    payload?: Record<string, unknown>,
    success = "",
  ) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      if (path && payload) {
        const key = JSON.stringify([path, payload]);
        if (retry.current?.key !== key)
          retry.current = { key, operation: crypto.randomUUID() };
        await request(path, { ...payload, operation: retry.current.operation });
        retry.current = null;
        setNotice(success);
      }
      setDraft(null);
      setRegister(await request<Register>(url));
    } catch (e) {
      if ([401, 403, 404].includes((e as { status?: number }).status ?? 0)) {
        setRegister(null);
        setDraft(null);
      }
      setError((e as Error).message);
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  function prepare() {
    if (!basis) return;
    setDraft({
      basis,
      expectedRevision: history[0]?.revision ?? 0,
      lines: basis.lines.map((l) => ({ ...l, remaining: "", assumption: "" })),
    });
    setNotice("");
    setError("");
  }
  function changeLine(
    code: string,
    changes: Partial<Pick<DraftLine, "remaining" | "assumption">>,
  ) {
    setDraft(
      (d) =>
        d && {
          ...d,
          lines: d.lines.map((l) =>
            l.code === code ? { ...l, ...changes } : l,
          ),
        },
    );
  }
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!draft || !register) return;
    const f = new FormData(e.currentTarget);
    const doc = register.documents.find((d) => d.id === f.get("document"));
    if (!doc) return;
    void run(
      url,
      {
        currency,
        expectedRevision: draft.expectedRevision,
        basisKey: draft.basis.basisKey,
        assumptions: f.get("assumptions"),
        document: doc.id,
        documentRevision: doc.revision,
        lines: draft.lines.map((l) => ({
          code: l.code,
          revision: l.revision,
          etc: l.remaining === "" ? null : l.remaining,
          assumption: l.assumption,
        })),
      },
      "Forecast submitted for independent review.",
    );
  }
  const remaining =
    draft &&
    draft.lines.length > 0 &&
    draft.lines.every((l) => decimal.test(l.remaining))
      ? draft.lines.reduce((n, l) => n + cents(l.remaining), 0n)
      : null;
  const extraCodes =
    register?.codes.filter(
      (c) => !draft?.lines.some((l) => l.code === c.code),
    ) ?? [];
  return (
    <section className="panel" aria-label="Cost forecasts">
      <h2>Cost forecasts</h2>
      <button disabled={busy || !!draft} onClick={() => void run()}>
        Refresh forecasts
      </button>
      {error && <p role="alert">{error}</p>}
      {notice && <p role="status">{notice}</p>}
      {!register && !error && <p role="status">Loading forecasts…</p>}
      {register && (
        <>
          <label>
            Forecast currency
            <select
              aria-label="Forecast currency"
              disabled={busy || !!draft}
              value={currency}
              onChange={(e) => {
                setCurrency(e.target.value);
                setNotice("");
                setError("");
              }}
            >
              {currencies.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </label>
          {approved ? (
            <p>
              Approved forecast R{approved.revision} · {currency} {approved.eac}
            </p>
          ) : (
            <p>No approved forecast in {currency}.</p>
          )}
          {!draft &&
            basis &&
            (history[0]?.status === "submitted" ? (
              <p>Revision {history[0].revision} awaits independent review.</p>
            ) : !register.documents.length ? (
              <p>
                Issue a supporting project document before preparing a forecast.
                <NextStep to="Drawings" />
              </p>
            ) : !basis.lines.length && !register.codes.length ? (
              <p>
                Create a project cost code before preparing a forecast.{" "}
                <NextStep to="Cost codes" />
              </p>
            ) : (
              <button disabled={busy} onClick={prepare}>
                Prepare forecast
              </button>
            ))}
          {draft && (
            <form onSubmit={submit}>
              <fieldset disabled={busy}>
                <legend>Prepare {currency} forecast</legend>
                <p>
                  Approved budget {draft.basis.budget ?? "unavailable"} ·
                  Recognized cost {draft.basis.actual} · Issued orders{" "}
                  {draft.basis.committed}
                </p>
                <p>
                  Include outstanding orders and uncontracted work in the
                  remaining cost. Leave a missing estimate blank. Enter zero for
                  completed work.
                </p>
                <label>
                  Forecast assumptions
                  <textarea name="assumptions" required maxLength={1600} />
                </label>
                <label>
                  Supporting forecast document
                  <select
                    aria-label="Supporting forecast document"
                    name="document"
                    defaultValue=""
                    required
                  >
                    <option value="" disabled>
                      Select an issued document
                    </option>
                    {register.documents.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.name + " · R" + d.revision}
                      </option>
                    ))}
                  </select>
                </label>
                {draft.lines.map((l) => (
                  <fieldset key={l.code}>
                    <legend>
                      {l.code} · {l.name} · R{l.revision}
                    </legend>
                    <p>
                      Allowance {l.budget ?? "unavailable"} · Recognized{" "}
                      {l.actual}
                    </p>
                    <label>
                      Remaining cost for {l.code}
                      <input
                        inputMode="decimal"
                        pattern={amountPattern}
                        value={l.remaining}
                        onChange={(e) =>
                          changeLine(l.code, { remaining: e.target.value })
                        }
                      />
                    </label>
                    <label>
                      Assumption for {l.code}
                      <textarea
                        required
                        maxLength={1600}
                        value={l.assumption}
                        onChange={(e) =>
                          changeLine(l.code, { assumption: e.target.value })
                        }
                      />
                    </label>
                    {!draft.basis.lines.some((b) => b.code === l.code) && (
                      <button
                        type="button"
                        onClick={() =>
                          setDraft({
                            ...draft,
                            lines: draft.lines.filter((i) => i.code !== l.code),
                          })
                        }
                      >
                        Remove {l.code}
                      </button>
                    )}
                  </fieldset>
                ))}
                {extraCodes.length > 0 && (
                  <label>
                    Add forecast cost code
                    <select
                      aria-label="Add forecast cost code"
                      value=""
                      onChange={(e) => {
                        const c = extraCodes.find(
                          (x) => x.code === e.target.value,
                        );
                        if (c)
                          setDraft({
                            ...draft,
                            lines: [
                              ...draft.lines,
                              {
                                ...c,
                                budget: null,
                                actual: "0.00",
                                entries: [],
                                remaining: "",
                                assumption: "",
                              },
                            ],
                          });
                      }}
                    >
                      <option value="">Select a cost code</option>
                      {extraCodes.map((c) => (
                        <option key={c.code} value={c.code}>
                          {c.code} · {c.name}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                <p>
                  Estimated final cost ·{" "}
                  {remaining === null
                    ? "Incomplete"
                    : currency +
                      " " +
                      money(cents(draft.basis.actual) + remaining)}
                </p>
                <button disabled={!draft.lines.length}>Submit forecast</button>{" "}
                <button type="button" onClick={() => setDraft(null)}>
                  Cancel
                </button>
              </fieldset>
            </form>
          )}
          {history.map((f) => {
            const title = f.currency + " forecast R" + f.revision;
            const outdated =
              basis?.basisKey !== f.basisKey ||
              !register.documents.some(
                (d) => d.id === f.document && d.revision === f.documentRevision,
              );
            return (
              <article key={f.id} aria-label={title}>
                <h3>{title + " · " + statusLabels[f.status]}</h3>
                <p>
                  {f.preparer} ·{" "}
                  <time dateTime={f.submittedAt}>
                    {new Date(f.submittedAt).toLocaleString()}
                  </time>
                </p>
                <p>{f.assumptions}</p>
                <p>
                  Recognized cost · {currency} {f.actual}
                </p>
                <p>
                  Remaining estimate ·{" "}
                  {f.etc === null ? "Unknown" : currency + " " + f.etc}
                </p>
                <p>
                  Estimated final cost ·{" "}
                  {f.eac === null ? "Incomplete" : currency + " " + f.eac}
                </p>
                <p>
                  Budget less estimated final cost ·{" "}
                  {f.variance === null
                    ? "Unavailable"
                    : currency + " " + f.variance}
                </p>
                <a
                  aria-label={title + " supporting document"}
                  href={
                    projectBase +
                    "/documents/" +
                    f.document +
                    "/" +
                    f.documentRevision
                  }
                  target="_blank"
                  rel="noreferrer"
                >
                  {f.documentName} · R{f.documentRevision}
                </a>
                <details>
                  <summary>Frozen cost details</summary>
                  <p>
                    Approved budget ·{" "}
                    {f.budgetRevision === null
                      ? "Unavailable"
                      : "R" +
                        f.budgetRevision +
                        " · " +
                        currency +
                        " " +
                        f.budget}
                  </p>
                  <div
                    className="boq-ledger"
                    tabIndex={0}
                    role="region"
                    aria-label={title + " cost breakdown"}
                  >
                    <table aria-label={title + " cost codes"}>
                      <thead>
                        <tr>
                          {[
                            "Cost code",
                            "Allowance",
                            "Recognized",
                            "Remaining estimate",
                            "Estimated final cost",
                            "Budget less final cost",
                            "Assumptions and evidence",
                          ].map((h) => (
                            <th scope="col" key={h}>
                              {h}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {f.lines.map((l) => (
                          <tr key={l.code}>
                            <th scope="row" aria-label={l.code}>
                              {l.code} · {l.name} R{l.revision}
                            </th>
                            <td>{l.budget ?? "No allowance"}</td>
                            <td>{l.actual}</td>
                            <td>{l.etc ?? "Unknown"}</td>
                            <td>{l.eac ?? "Incomplete"}</td>
                            <td>{l.variance ?? "Unavailable"}</td>
                            <td>
                              {l.assumption}
                              {l.entries.length > 0 && (
                                <ul>
                                  {l.entries.map((e) => (
                                    <li key={e.id}>
                                      <a
                                        href={
                                          projectBase +
                                          "/documents/" +
                                          e.document +
                                          "/" +
                                          e.documentRevision
                                        }
                                        target="_blank"
                                        rel="noreferrer"
                                      >
                                        {e.reference} · {e.incurredOn} ·{" "}
                                        {currency} {e.amount} · Evidence R
                                        {e.documentRevision}
                                      </a>
                                    </li>
                                  ))}
                                </ul>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </details>
                <details>
                  <summary>Issued order references</summary>
                  <p>
                    Issued orders · {currency} {f.committed}
                  </p>
                  {f.orders.length > 0 ? (
                    <ul>
                      {f.orders.map((o) => (
                        <li key={o.kind + o.id}>
                          {o.reference} · {o.counterparty} · {currency}{" "}
                          {o.amount}
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p>No issued orders in this currency.</p>
                  )}
                </details>
                {f.reviewer && (
                  <p>
                    {f.reviewer} · {f.reason}
                  </p>
                )}
                {f.status === "submitted" && f.actor !== register.viewer && (
                  <>
                    {(outdated || f.eac === null) && (
                      <p>
                        {outdated
                          ? "The source records have changed. Return the forecast for revision."
                          : "The remaining estimate is incomplete. Return the forecast for revision."}
                      </p>
                    )}
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        const form = new FormData(e.currentTarget);
                        void run(
                          url + "/" + f.id + "/review",
                          {
                            decision: form.get("decision"),
                            reason: form.get("reason"),
                          },
                          "Forecast decision recorded.",
                        );
                      }}
                    >
                      <fieldset disabled={busy}>
                        <legend>Review {title}</legend>
                        <label>
                          Forecast decision
                          <select
                            name="decision"
                            aria-label="Forecast decision"
                            defaultValue=""
                            required
                          >
                            <option disabled value="">
                              Select a decision
                            </option>
                            <option
                              value="approved"
                              disabled={outdated || f.eac === null}
                            >
                              Approve forecast
                            </option>
                            <option value="returned">
                              Return for revision
                            </option>
                          </select>
                        </label>
                        <label>
                          Review reason
                          <textarea name="reason" maxLength={1600} required />
                        </label>
                        <button>Record forecast decision</button>
                      </fieldset>
                    </form>
                  </>
                )}
              </article>
            );
          })}
        </>
      )}
    </section>
  );
}
