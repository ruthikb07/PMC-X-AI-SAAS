"use client";
import { recoveryKey } from "./lib/recovery";
import { NextStep } from "./components/next-step";
import { useEffect, useRef, useState, type FormEvent } from "react";
import type { Request } from "./rfqs";

type SourceKind = "supplier_invoice" | "contractor_bill";
type Source = {
  kind: SourceKind;
  id: string;
  reference: string;
  currency: string;
  amount: string;
  document: string | null;
  documentRevision: number | null;
};
const statuses = {
  submitted: "Submitted",
  posted: "Posted",
  returned: "Returned",
  reversal_requested: "Reversal requested",
  reversed: "Reversed",
};
const decisions = {
  post: "Post expenditure",
  return: "Return expenditure",
  request_reversal: "Request reversal",
  reverse: "Approve reversal",
  decline_reversal: "Decline reversal",
};
type Event = {
  action: keyof typeof decisions;
  reason: string;
  actor: string;
  name: string;
  at: string;
};
type Entry = {
  id: string;
  reference: string;
  incurredOn: string;
  currency: string;
  amount: string;
  code: string;
  codeRevision: number;
  codeName: string;
  document: string;
  documentRevision: number;
  documentName: string;
  sourceKind: SourceKind | null;
  sourceId: string | null;
  sourceReference: string | null;
  sourceEligible: boolean;
  basis: string;
  availableForPayment: string;
  awaitingSettlement: string;
  actor: string;
  preparer: string;
  status: keyof typeof statuses;
  events: Event[];
};
const paymentDecisions = {
  clear: "Confirm bank settlement",
  return: "Return payment",
  request_void: "Request correction",
  void: "Void incorrect payment",
  decline_void: "Decline correction",
};
type Payment = {
  id: string;
  entryId: string;
  reference: string;
  amount: string;
  settledOn: string;
  document: string;
  documentRevision: number;
  actor: string;
  preparer: string;
  lastActor: string | null;
  version: number;
  status: "recorded" | "cleared" | "returned" | "void_requested" | "voided";
  events: {
    action: keyof typeof paymentDecisions;
    name: string;
    reason: string;
    at: string;
  }[];
};
type Register = {
  payments: Payment[];
  viewer: string;
  codes: { code: string; revision: number; name: string }[];
  documents: { id: string; revision: number; name: string }[];
  entries: Entry[];
  sources: Source[];
  totals: { currency: string; amount: string }[];
};
const sourceNames = {
  supplier_invoice: "Supplier invoice",
  contractor_bill: "Contractor bill",
};
const docKey = (id: string, revision: number) => id + "/" + revision;
const sourceKey = (s: Source) => s.kind + "/" + s.id;

type ExpenseDraft = {
  reference: string;
  incurredOn: string;
  code: string;
  codeRevision: number;
  currency: string;
  amount: string;
  document: string;
  basis: string;
  pending?: { key: string; operation: string };
};
function readExpense(key: string, data: Register) {
  const raw = sessionStorage.getItem(key);
  if (!raw) return null;
  const draft: ExpenseDraft = JSON.parse(raw);
  if (
    !draft ||
    ![
      draft.reference,
      draft.incurredOn,
      draft.code,
      draft.currency,
      draft.amount,
      draft.document,
      draft.basis,
    ].every((v) => typeof v === "string") ||
    !Number.isInteger(draft.codeRevision) ||
    !["INR", "AED", "USD", "GBP", "EUR"].includes(draft.currency)
  )
    throw Error("Invalid expense recovery copy.");
  const warnings = [];
  if (
    draft.code &&
    !data.codes.some(
      (c) => c.code === draft.code && c.revision === draft.codeRevision,
    )
  ) {
    draft.code = "";
    warnings.push("Select the cost code again. Its revision has changed.");
  }
  if (
    draft.document &&
    !data.documents.some((d) => docKey(d.id, d.revision) === draft.document)
  ) {
    draft.document = "";
    warnings.push("Select an available document again.");
  }
  if (
    warnings.length ||
    typeof draft.pending?.key !== "string" ||
    !/^[0-9a-f-]{36}$/i.test(draft.pending?.operation ?? "")
  )
    delete draft.pending;
  return { draft, warnings };
}

export default function Expenditures({
  project,
  request,
}: {
  project: string;
  request: Request;
}) {
  const base = "/v1/projects/" + project,
    url = base + "/expenditures";
  const [data, setData] = useState<Register | null>(null);
  const [editing, setEditing] = useState(false),
    [selectedSource, setSource] = useState("");
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [notice, setNotice] = useState("");
  const retry = useRef<{ key: string; operation: string } | null>(null);
  const working = useRef(false);
  const [restored, setRestored] = useState<ExpenseDraft | null>(null);
  const [recovery, setRecovery] = useState("");
  const localKey = (viewer: string) =>
    recoveryKey(viewer, project, "direct-expense");
  const expenseForm = useRef<HTMLFormElement>(null);
  function clearDraft() {
    if (data)
      try {
        sessionStorage.removeItem(localKey(data.viewer));
      } catch {}
    setRestored(null);
    setRecovery("");
  }
  function remember(form: HTMLFormElement, pending?: ExpenseDraft["pending"]) {
    if (!data || selectedSource) return;
    const f = new FormData(form);
    const text = (name: string) => String(f.get(name) ?? "");
    const draft: ExpenseDraft = {
      reference: text("reference"),
      incurredOn: text("incurredOn"),
      code: text("code"),
      codeRevision:
        data.codes.find((c) => c.code === text("code"))?.revision ?? 0,
      currency: text("currency"),
      amount: text("amount"),
      document: text("document"),
      basis: text("basis"),
      pending,
    };
    try {
      sessionStorage.setItem(localKey(data.viewer), JSON.stringify(draft));
      setRecovery(
        "Direct expense kept in this tab until you submit or discard it.",
      );
    } catch {
      setRecovery(
        "This browser could not keep a draft. Stay on this page until you submit.",
      );
    }
  }
  function receive(value: Register) {
    setData(value);
    setEditing(false);
    setSource("");
    setRestored(null);
    setRecovery("");
    try {
      const copy = readExpense(localKey(value.viewer), value);
      if (!copy) return;
      setRestored(copy.draft);
      retry.current = copy.draft.pending ?? null;
      setEditing(true);
      setRecovery(
        [
          "Expense draft restored on this tab.",
          ...copy.warnings,
          copy.draft.pending
            ? "Check the history below. Submitting unchanged details will retry the same entry."
            : "",
        ].join(" "),
      );
    } catch {
      setRecovery(
        "Could not read a saved draft. Check expenditure history before starting again.",
      );
    }
  }
  useEffect(() => {
    let live = true;
    request<Register>(url)
      .then((value) => {
        if (live) receive(value);
      })
      .catch((e) => {
        if (live) setError(e.message);
      });
    return () => {
      live = false;
    };
  }, [url, request]);

  async function perform(
    path?: string,
    payload?: Record<string, unknown>,
    message = "",
  ) {
    if (working.current) return;
    working.current = true;
    setBusy(true);
    setNotice("");
    setError("");
    try {
      if (path && payload) {
        const key = JSON.stringify([path, payload]);
        if (retry.current?.key !== key)
          retry.current = { key, operation: crypto.randomUUID() };
        if (path === url && expenseForm.current && !selectedSource)
          remember(expenseForm.current, retry.current);
        await request(path, { ...payload, operation: retry.current.operation });
        if (path === url) clearDraft();
        retry.current = null;
        setNotice(message);
      }
      setEditing(false);
      setSource("");
      receive(await request<Register>(url));
    } catch (e) {
      if ([401, 403, 404].includes((e as { status?: number }).status ?? 0)) {
        clearDraft();
        setData(null);
        setEditing(false);
        setSource("");
      }
      setError((e as Error).message);
    } finally {
      working.current = false;
      setBusy(false);
    }
  }
  const source = data?.sources.find((s) => sourceKey(s) === selectedSource);
  const pinned =
    source?.kind === "supplier_invoice" &&
    source.document &&
    source.documentRevision
      ? { id: source.document, revision: source.documentRevision }
      : null;
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!data) return;
    const f = new FormData(e.currentTarget);
    const code = data.codes.find((c) => c.code === f.get("code"));
    const doc =
      pinned ??
      data.documents.find(
        (d) => docKey(d.id, d.revision) === f.get("document"),
      );
    if (!code || !doc) return;
    void perform(
      url,
      {
        reference: f.get("reference"),
        incurredOn: f.get("incurredOn"),
        code: code.code,
        codeRevision: code.revision,
        document: doc.id,
        documentRevision: doc.revision,
        currency: source?.currency ?? f.get("currency"),
        amount: source?.amount ?? f.get("amount"),
        sourceKind: source?.kind ?? null,
        sourceId: source?.id ?? null,
        basis: f.get("basis"),
      },
      "Expenditure submitted for independent review.",
    );
  }
  function decide(e: FormEvent<HTMLFormElement>, entry: Entry) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    void perform(
      url + "/" + entry.id + "/events",
      {
        action: f.get("action"),
        reason: f.get("reason"),
        expectedVersion: entry.events.length,
      },
      "Expenditure decision recorded.",
    );
  }
  return (
    <section className="panel" aria-label="Actual expenditure">
      <h2>Actual expenditure</h2>
      <button disabled={busy} onClick={() => void perform()}>
        Refresh expenditure
      </button>
      {notice && <p role="status">{notice}</p>}
      {recovery && !selectedSource && <p role="status">{recovery}</p>}
      {error && <p role="alert">{error}</p>}
      {!data && !error && <p role="status">Loading expenditure…</p>}
      {data && (
        <>
          <h3>Recognized costs</h3>
          {data.totals.length === 0 && <p>No posted expenditure.</p>}
          {data.totals.map((t) => (
            <p key={t.currency}>
              Recognized expenditure · {t.currency} {t.amount}
            </p>
          ))}
          {!data.codes.length ? (
            <p>Create an active cost code to record expenditure.</p>
          ) : !data.documents.length &&
            !data.sources.some(
              (s) => s.kind === "supplier_invoice" && s.document,
            ) ? (
            <p>
              Issue a supporting document before recording expenditure.{" "}
              <NextStep to="Drawings" />
            </p>
          ) : (
            !editing && (
              <button onClick={() => setEditing(true)} disabled={busy}>
                Record expenditure
              </button>
            )
          )}
          {editing && (
            <form
              ref={expenseForm}
              onSubmit={submit}
              onChange={(e) => {
                if (
                  (e.target as HTMLElement).getAttribute("aria-label") !==
                  "Commercial source"
                )
                  remember(e.currentTarget);
              }}
            >
              <fieldset disabled={busy}>
                <legend>Record expenditure</legend>
                <label>
                  Expenditure reference
                  <input
                    name="reference"
                    defaultValue={restored?.reference ?? ""}
                    required
                  />
                </label>
                <label>
                  Date incurred
                  <input
                    type="date"
                    name="incurredOn"
                    defaultValue={restored?.incurredOn ?? ""}
                    required
                  />
                </label>
                <label>
                  Cost code
                  <select
                    aria-label="Cost code"
                    name="code"
                    defaultValue={restored?.code ?? ""}
                    required
                  >
                    <option value="" disabled>
                      Select a cost code
                    </option>
                    {data.codes.map((c) => (
                      <option key={c.code} value={c.code}>
                        {c.code} · {c.name} · R{c.revision}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Commercial source
                  <select
                    aria-label="Commercial source"
                    value={selectedSource}
                    onChange={(e) => setSource(e.target.value)}
                  >
                    <option value="">Direct expenditure</option>
                    {data.sources.map((s) => (
                      <option key={sourceKey(s)} value={sourceKey(s)}>
                        {sourceNames[s.kind]} · {s.reference} · {s.currency}{" "}
                        {s.amount}
                      </option>
                    ))}
                  </select>
                </label>
                {source ? (
                  <>
                    <label>
                      Currency
                      <input value={source.currency} readOnly />
                    </label>
                    <label>
                      Amount
                      <input value={source.amount} readOnly />
                    </label>
                  </>
                ) : (
                  <>
                    <label>
                      Currency
                      <select
                        aria-label="Currency"
                        name="currency"
                        defaultValue={restored?.currency ?? "INR"}
                      >
                        {["INR", "AED", "USD", "GBP", "EUR"].map((c) => (
                          <option key={c}>{c}</option>
                        ))}
                      </select>
                    </label>
                    <label>
                      Amount
                      <input
                        name="amount"
                        defaultValue={restored?.amount ?? ""}
                        inputMode="decimal"
                        pattern="[0-9]+([.][0-9]{1,2})?"
                        required
                      />
                    </label>
                  </>
                )}
                {pinned ? (
                  <p>
                    <a
                      href={
                        base +
                        "/documents/" +
                        docKey(pinned.id, pinned.revision)
                      }
                      target="_blank"
                      rel="noreferrer"
                    >
                      Original supplier invoice · Revision {pinned.revision}
                    </a>
                  </p>
                ) : (
                  <label>
                    Supporting document
                    <select
                      aria-label="Supporting document"
                      name="document"
                      defaultValue={restored?.document ?? ""}
                      required
                    >
                      <option value="" disabled>
                        Select issued evidence
                      </option>
                      {data.documents.map((d) => (
                        <option
                          key={docKey(d.id, d.revision)}
                          value={docKey(d.id, d.revision)}
                        >
                          {d.name} · Revision {d.revision}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                <label>
                  Expenditure basis
                  <textarea
                    name="basis"
                    defaultValue={restored?.basis ?? ""}
                    required
                  />
                </label>
                <button>Submit expenditure</button>
                <button
                  type="button"
                  onClick={() => {
                    clearDraft();
                    retry.current = null;
                    setSource("");
                    setEditing(false);
                  }}
                >
                  {recovery && !selectedSource
                    ? "Discard expense draft"
                    : "Cancel"}
                </button>
              </fieldset>
            </form>
          )}
          <h3>Expenditure history</h3>
          {!data.entries.length && <p>No expenditure entries.</p>}
          {data.entries.map((entry) => {
            const pending = entry.status === "reversal_requested";
            const requestEvent = [...entry.events]
              .reverse()
              .find((ev) => ev.action === "request_reversal");
            const canReview =
              (entry.status === "submitted" && entry.actor !== data.viewer) ||
              (pending && requestEvent && requestEvent.actor !== data.viewer);
            return (
              <article key={entry.id} aria-label={entry.reference}>
                <h3>
                  {entry.reference} · {statuses[entry.status]}
                </h3>
                <p>
                  {entry.currency} {entry.amount} · {entry.incurredOn} ·{" "}
                  {entry.preparer}
                </p>
                <p>
                  {entry.code} · {entry.codeName} · R{entry.codeRevision}
                </p>
                <p>{entry.basis}</p>
                {entry.sourceKind && (
                  <p>
                    {sourceNames[entry.sourceKind]} · {entry.sourceReference}
                  </p>
                )}
                {entry.sourceKind && !entry.sourceEligible && (
                  <p role="status">
                    Review the linked commercial record. Its eligibility has
                    changed since submission.
                  </p>
                )}
                <p>
                  <a
                    href={
                      base +
                      "/documents/" +
                      docKey(entry.document, entry.documentRevision)
                    }
                    target="_blank"
                    rel="noreferrer"
                  >
                    {entry.documentName} · Revision {entry.documentRevision}
                  </a>
                </p>
                {entry.events.length > 0 && (
                  <ol>
                    {entry.events.map((ev, i) => (
                      <li key={i}>
                        {decisions[ev.action]} · {ev.name} ·{" "}
                        <time dateTime={ev.at}>
                          {new Date(ev.at).toLocaleString()}
                        </time>{" "}
                        · {ev.reason}
                      </li>
                    ))}
                  </ol>
                )}
                {!entry.sourceKind &&
                  (entry.status === "posted" ||
                    data.payments.some((p) => p.entryId === entry.id)) && (
                    <details>
                      <summary>Bank settlements for {entry.reference}</summary>
                      <p>
                        Awaiting cleared payment · {entry.currency}{" "}
                        {entry.awaitingSettlement}
                      </p>
                      <p>
                        Available to record · {entry.currency}{" "}
                        {entry.availableForPayment}
                      </p>
                      {data.payments
                        .filter((p) => p.entryId === entry.id)
                        .map((payment) => {
                          const actions: (keyof typeof paymentDecisions)[] =
                            payment.status === "recorded" &&
                            payment.actor !== data.viewer
                              ? ["clear", "return"]
                              : payment.status === "cleared"
                                ? ["request_void"]
                                : payment.status === "void_requested" &&
                                    payment.lastActor !== data.viewer
                                  ? ["void", "decline_void"]
                                  : [];
                          return (
                            <section
                              key={payment.id}
                              aria-label={payment.reference}
                            >
                              <h4>
                                {payment.reference} ·{" "}
                                {payment.status.replace("_", " ")}
                              </h4>
                              <p>
                                {entry.currency} {payment.amount} ·{" "}
                                {payment.settledOn} · {payment.preparer}
                              </p>
                              <a
                                href={
                                  base +
                                  "/documents/" +
                                  docKey(
                                    payment.document,
                                    payment.documentRevision,
                                  )
                                }
                                target="_blank"
                                rel="noreferrer"
                              >
                                Bank evidence · Revision{" "}
                                {payment.documentRevision}
                              </a>
                              <ol>
                                {payment.events.map((ev, i) => (
                                  <li key={i}>
                                    {paymentDecisions[ev.action]} · {ev.name} ·{" "}
                                    {new Date(ev.at).toLocaleString()} ·{" "}
                                    {ev.reason}
                                  </li>
                                ))}
                              </ol>
                              {actions.length > 0 && (
                                <form
                                  onSubmit={(e) => {
                                    e.preventDefault();
                                    const f = new FormData(e.currentTarget);
                                    void perform(
                                      url +
                                        "/payments/" +
                                        payment.id +
                                        "/events",
                                      {
                                        action: f.get("action"),
                                        reason: f.get("reason"),
                                        expectedVersion: payment.version,
                                      },
                                      "Bank settlement decision recorded.",
                                    );
                                  }}
                                >
                                  <fieldset disabled={busy}>
                                    <legend>Review bank settlement</legend>
                                    <label>
                                      Settlement decision
                                      <select
                                        name="action"
                                        required
                                        defaultValue=""
                                      >
                                        <option value="" disabled>
                                          Select a decision
                                        </option>
                                        {actions.map((a) => (
                                          <option key={a} value={a}>
                                            {paymentDecisions[a]}
                                          </option>
                                        ))}
                                      </select>
                                    </label>
                                    <label>
                                      Settlement review reason
                                      <textarea name="reason" required />
                                    </label>
                                    <button>Record settlement decision</button>
                                  </fieldset>
                                </form>
                              )}
                            </section>
                          );
                        })}
                      {entry.status === "posted" &&
                        /[1-9]/.test(entry.availableForPayment) && (
                          <form
                            onSubmit={(e) => {
                              e.preventDefault();
                              const f = new FormData(e.currentTarget);
                              const doc = data.documents.find(
                                (d) =>
                                  docKey(d.id, d.revision) ===
                                  f.get("document"),
                              );
                              if (!doc) return;
                              void perform(
                                url + "/" + entry.id + "/payments",
                                {
                                  reference: f.get("reference"),
                                  settledOn: f.get("settledOn"),
                                  amount: f.get("amount"),
                                  document: doc.id,
                                  documentRevision: doc.revision,
                                },
                                "Settlement submitted for independent review.",
                              );
                            }}
                          >
                            <fieldset disabled={busy}>
                              <legend>Record bank settlement</legend>
                              <label>
                                Bank reference
                                <input
                                  name="reference"
                                  maxLength={140}
                                  required
                                />
                              </label>
                              <label>
                                Bank settlement date
                                <input type="date" name="settledOn" required />
                              </label>
                              <label>
                                Settlement amount ({entry.currency})
                                <input
                                  name="amount"
                                  inputMode="decimal"
                                  pattern="[0-9]+([.][0-9]{1,2})?"
                                  required
                                />
                              </label>
                              <label>
                                Bank evidence
                                <select
                                  name="document"
                                  defaultValue=""
                                  required
                                >
                                  <option value="" disabled>
                                    Select issued evidence
                                  </option>
                                  {data.documents.map((d) => (
                                    <option
                                      key={d.id}
                                      value={docKey(d.id, d.revision)}
                                    >
                                      {d.name} · Revision {d.revision}
                                    </option>
                                  ))}
                                </select>
                              </label>
                              <button>Submit bank settlement</button>
                            </fieldset>
                          </form>
                        )}
                    </details>
                  )}
                {canReview && (
                  <form onSubmit={(e) => decide(e, entry)}>
                    <fieldset disabled={busy}>
                      <legend>Review {entry.reference}</legend>
                      <label>
                        Decision
                        <select
                          aria-label="Decision"
                          defaultValue=""
                          name="action"
                          required
                        >
                          <option value="" disabled>
                            Select a decision
                          </option>
                          {(pending
                            ? (["reverse", "decline_reversal"] as const)
                            : (["post", "return"] as const)
                          ).map((a) => (
                            <option
                              key={a}
                              value={a}
                              disabled={
                                a === "post" &&
                                !!entry.sourceKind &&
                                !entry.sourceEligible
                              }
                            >
                              {decisions[a]}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label>
                        Decision reason
                        <textarea name="reason" required />
                      </label>
                      <button>Record decision</button>
                    </fieldset>
                  </form>
                )}
                {entry.status === "posted" &&
                  (entry.sourceKind ||
                    entry.amount === entry.availableForPayment) && (
                    <details>
                      <summary>Reverse posted expenditure</summary>
                      <form onSubmit={(e) => decide(e, entry)}>
                        <fieldset disabled={busy}>
                          <legend>Reverse {entry.reference}</legend>
                          <input
                            name="action"
                            type="hidden"
                            value="request_reversal"
                          />
                          <label>
                            Reversal reason
                            <textarea name="reason" required />
                          </label>
                          <button>Request reversal</button>
                        </fieldset>
                      </form>
                    </details>
                  )}
              </article>
            );
          })}
        </>
      )}
    </section>
  );
}
