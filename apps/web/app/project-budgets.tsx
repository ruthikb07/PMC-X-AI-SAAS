"use client";
import { useEffect, useRef, useState, type FormEvent } from "react";
import type { Request } from "./rfqs";
import { BudgetVariance, type Variance } from "./budget-variance";
type Cost = { code: string; revision: number; name: string };
type Line = Cost & { amount: string };
type Proposal = {
  id: string;
  revision: number;
  basis: string;
  currency: string;
  total: string;
  lines: Line[];
  status: "submitted" | "returned" | "approved";
  actor: string;
  preparer: string;
  recorded_at: string;
  reason: string | null;
  reviewer: string | null;
  approved_ceiling: string | null;
  limit_revision: number | null;
  previous_approved_revision: number | null;
  change_from_approved: string | null;
};
type Limit = {
  reviewer: string;
  reviewer_name: string;
  currency: string;
  revision: number;
  ceiling: string;
  reason: string;
  author: string;
};
type Register = {
  owner: boolean;
  viewer: string;
  codes: Cost[];
  managers: { id: string; name: string }[];
  limits: Limit[];
  proposals: Proposal[];
  variance?: Variance;
  commitments?: {
    currency: string;
    budget_revision: number | null;
    budget: string | null;
    committed: string;
    balance: string | null;
    orders: {
      id: string;
      kind: "work_order" | "purchase_order";
      reference: string;
      counterparty: string;
      issuedAt: string;
      amount: string;
    }[];
  }[];
};
const currencies = ["INR", "AED", "USD", "GBP", "EUR"];
const emptyLine = () => ({ code: "", revision: 0, name: "", amount: "" });
function decimalTotal(lines: Line[]) {
  if (
    !lines.length ||
    lines.some((l) => !/^\d{1,24}(\.\d{1,2})?$/.test(l.amount))
  )
    return null;
  const cents = lines.reduce((a, l) => {
    const [whole, part = ""] = l.amount.split(".");
    return a + BigInt(whole) * BigInt(100) + BigInt(part.padEnd(2, "0"));
  }, BigInt(0));
  return (
    (cents / BigInt(100)).toString() +
    "." +
    (cents % BigInt(100)).toString().padStart(2, "0")
  );
}
export default function ProjectBudgets({
  project,
  request,
}: {
  project: string;
  request: Request;
}) {
  const url = "/v1/projects/" + project + "/budgets";
  const [data, setData] = useState<Register | null>(null),
    [generation, reload] = useState(0),
    [busy, setBusy] = useState(false);
  const [editor, edit] = useState<"limit" | "proposal" | null>(null),
    [lines, setLines] = useState<Line[]>([]),
    [currency, setCurrency] = useState("INR"),
    [reviewer, assign] = useState("");
  const [error, fail] = useState(""),
    [notice, say] = useState("");
  const retry = useRef<{ key: string; operation: string } | null>(null);
  useEffect(() => {
    let live = true;
    setData(null);
    edit(null);
    fail("");
    request<Register>(url)
      .then((r) => {
        if (live) setData(r);
      })
      .catch((e) => {
        if (live) fail(e.message);
      });
    return () => {
      live = false;
    };
  }, [url, request, generation]);
  const latest = data?.proposals[0],
    approved = data?.proposals.find((p) => p.status === "approved");
  const limit = data?.limits.find(
    (l) => l.reviewer === reviewer && l.currency === currency,
  );
  async function save(path: string, body: Record<string, unknown>) {
    if (busy) return;
    const key = JSON.stringify([path, body]);
    if (retry.current?.key !== key)
      retry.current = { key, operation: crypto.randomUUID() };
    setBusy(true);
    fail("");
    say("");
    try {
      await request(path, { ...body, operation: retry.current.operation });
      retry.current = null;
      edit(null);
      say("Budget register updated.");
      reload((n) => n + 1);
    } catch (e) {
      const status = (e as { status?: number }).status;
      if (status === 401 || status === 403 || status === 404) {
        setData(null);
        edit(null);
        if (status === 403) {
          // A delegate can exceed their ceiling while retaining read access.
          // Only restore budget details after a fresh membership check.
          try {
            setData(await request<Register>(url));
          } catch (readError) {
            fail((readError as Error).message);
            return;
          }
        }
      }
      fail((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    if (editor === "limit")
      void save(url + "/limits", {
        expectedRevision: limit?.revision ?? 0,
        reviewer,
        currency,
        ceiling: String(f.get("ceiling")),
        reason: String(f.get("reason")),
      });
    if (editor === "proposal")
      void save(url, {
        expectedRevision: latest?.revision ?? 0,
        currency,
        basis: String(f.get("basis")),
        lines: lines.map(({ code, revision, amount }) => ({
          code,
          revision,
          amount,
        })),
      });
  }
  function review(e: FormEvent<HTMLFormElement>, p: Proposal) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    void save(url + "/" + p.id + "/review", {
      decision: String(f.get("decision")),
      reason: String(f.get("reason")),
    });
  }
  const change = (i: number, line: Line) =>
    setLines((old) => old.map((l, j) => (j === i ? line : l)));
  const preview = decimalTotal(lines);
  return (
    <section className="panel" aria-label="Project budget">
      <h2>Project budget</h2>
      <button disabled={busy} onClick={() => reload((n) => n + 1)}>
        Refresh budget
      </button>
      {error && <p role="alert">{error}</p>}
      {notice && <p role="status">{notice}</p>}
      {!data && !error && <p role="status">Loading budget…</p>}
      {data && (
        <>
          <h3>Approved budget</h3>
          <p>
            {approved
              ? "Revision " +
                approved.revision +
                " · " +
                approved.currency +
                " " +
                approved.total
              : "No approved project budget."}
          </p>
          <section aria-label="Issued order commitments">
            <h3>Issued order commitments</h3>
            {data.commitments === undefined && (
              <p role="status">
                Issued order totals are unavailable from the current backend.
              </p>
            )}
            {data.commitments?.length === 0 && (
              <p>No approved budget or issued orders for this project.</p>
            )}
            {data.commitments?.map((c) => (
              <div key={c.currency}>
                <p>
                  Issued orders · {c.currency} {c.committed}
                </p>
                <p>
                  {c.balance === null
                    ? "No approved budget in " + c.currency
                    : "Budget R" +
                      c.budget_revision +
                      " less issued orders · " +
                      c.currency +
                      " " +
                      c.balance}
                </p>
                {c.orders.length > 0 && (
                  <details>
                    <summary>
                      {c.currency} order details ({c.orders.length})
                    </summary>
                    <ul>
                      {c.orders.map((order) => (
                        <li key={order.kind + order.id}>
                          {order.kind === "work_order"
                            ? "Work order "
                            : "Purchase order "}
                          {order.reference} · {order.counterparty} ·{" "}
                          {c.currency} {order.amount}
                          {" · Issued "}
                          <time dateTime={order.issuedAt}>
                            {new Date(order.issuedAt).toLocaleDateString()}
                          </time>
                        </li>
                      ))}
                    </ul>
                  </details>
                )}
              </div>
            ))}
          </section>
          <BudgetVariance project={project} report={data.variance} />
          {!editor &&
            latest?.status !== "submitted" &&
            (data.codes.length || approved ? (
              <button
                onClick={() => {
                  setCurrency(approved?.currency ?? latest?.currency ?? "INR");
                  setLines(latest?.lines ?? [emptyLine()]);
                  edit("proposal");
                }}
              >
                Prepare budget proposal
              </button>
            ) : (
              <p>Create an active project cost code to prepare a budget.</p>
            ))}
          {data.owner && !editor && (
            <button
              onClick={() => {
                assign("");
                setCurrency(approved?.currency ?? "INR");
                edit("limit");
              }}
            >
              Set budget review limit
            </button>
          )}
          {editor && (
            <form onSubmit={submit}>
              <fieldset disabled={busy}>
                <legend>
                  {editor === "limit"
                    ? "Set delegated budget limit"
                    : "Prepare budget proposal"}
                </legend>
                <label>
                  Currency
                  <select
                    aria-label="Budget currency"
                    value={currency}
                    disabled={editor === "proposal" && !!approved}
                    onChange={(e) => setCurrency(e.target.value)}
                  >
                    {currencies.map((c) => (
                      <option key={c}>{c}</option>
                    ))}
                  </select>
                </label>
                {editor === "limit" ? (
                  <>
                    <label>
                      Reviewing manager
                      <select
                        aria-label="Reviewing manager"
                        value={reviewer}
                        required
                        onChange={(e) => assign(e.target.value)}
                      >
                        <option value="">Choose a manager</option>
                        {data.managers.map((m) => (
                          <option key={m.id} value={m.id}>
                            {m.name}
                          </option>
                        ))}
                      </select>
                    </label>
                    <p>
                      Current limit · {currency} {limit?.ceiling ?? "0.00"}
                    </p>
                    <label>
                      New approval ceiling
                      <input
                        name="ceiling"
                        inputMode="decimal"
                        required
                        pattern="[0-9]{1,30}([.][0-9]{1,2})?"
                      />
                    </label>
                    <p>
                      A zero ceiling removes approval authority in this
                      currency.
                    </p>
                    <label>
                      Authority reason
                      <textarea name="reason" required maxLength={800} />
                    </label>
                    <button>Save budget limit</button>
                  </>
                ) : (
                  <>
                    <label>
                      Budget basis
                      <textarea name="basis" required maxLength={1600} />
                    </label>
                    {lines.map((l, i) => (
                      <fieldset key={i}>
                        <legend>Allowance {i + 1}</legend>
                        <label>
                          Cost code
                          <select
                            aria-label={"Allowance " + (i + 1) + " cost code"}
                            value={JSON.stringify([l.code, l.revision])}
                            required
                            onChange={(e) => {
                              const [code, rev] = JSON.parse(e.target.value);
                              const c = data.codes.find(
                                (v) => v.code === code && v.revision === rev,
                              );
                              if (c) change(i, { ...c, amount: l.amount });
                            }}
                          >
                            {!l.code && (
                              <option value={JSON.stringify(["", 0])} disabled>
                                Choose cost code
                              </option>
                            )}
                            {l.code &&
                              !data.codes.some(
                                (c) =>
                                  c.code === l.code &&
                                  c.revision === l.revision,
                              ) && (
                                <option
                                  value={JSON.stringify([l.code, l.revision])}
                                >
                                  {l.code + " · " + l.name + " (historical)"}
                                </option>
                              )}
                            {data.codes.map((c) => (
                              <option
                                key={c.code}
                                value={JSON.stringify([c.code, c.revision])}
                              >
                                {c.code + " · " + c.name}
                              </option>
                            ))}
                          </select>
                        </label>
                        <label>
                          Allowance amount
                          <input
                            aria-label={"Allowance " + (i + 1) + " amount"}
                            required
                            inputMode="decimal"
                            pattern="[0-9]{1,24}([.][0-9]{1,2})?"
                            value={l.amount}
                            onChange={(e) =>
                              change(i, { ...l, amount: e.target.value })
                            }
                          />
                        </label>
                        {lines.length > 1 && (
                          <button
                            type="button"
                            onClick={() =>
                              setLines(lines.filter((_, j) => j !== i))
                            }
                          >
                            Remove allowance {i + 1}
                          </button>
                        )}
                      </fieldset>
                    ))}
                    {lines.length < 500 && (
                      <button
                        type="button"
                        onClick={() => setLines([...lines, emptyLine()])}
                      >
                        Add allowance
                      </button>
                    )}
                    {preview !== null && (
                      <p>
                        Proposed total · {currency} {preview}
                      </p>
                    )}
                    <button
                      disabled={
                        !preview ||
                        lines.some((l) => !l.code) ||
                        new Set(lines.map((l) => l.code)).size !== lines.length
                      }
                    >
                      Submit budget for review
                    </button>
                  </>
                )}
                <button type="button" onClick={() => edit(null)}>
                  Cancel
                </button>
              </fieldset>
            </form>
          )}
          {data.proposals.map((p) => (
            <article key={p.id} aria-label={"Budget revision " + p.revision}>
              <h3>
                Revision {p.revision} · {p.status}
              </h3>
              <p>{p.currency + " " + p.total + " · " + p.preparer}</p>
              <p>{p.basis}</p>
              {p.previous_approved_revision !== null && (
                <p>
                  Change from approved R{p.previous_approved_revision} ·{" "}
                  {p.currency} {p.change_from_approved}
                </p>
              )}
              <details>
                <summary>Budget allowances</summary>
                {p.lines.map((l) => (
                  <p key={l.code}>
                    {l.code +
                      " · " +
                      l.name +
                      " R" +
                      l.revision +
                      " · " +
                      p.currency +
                      " " +
                      l.amount}
                  </p>
                ))}
              </details>
              {p.reviewer && <p>{p.reviewer + " · " + p.reason}</p>}
              {p.approved_ceiling && (
                <p>
                  Review authority R{p.limit_revision} · {p.currency}{" "}
                  {p.approved_ceiling}
                </p>
              )}
              {p.status === "submitted" &&
                p.actor !== data.viewer &&
                !editor && (
                  <form onSubmit={(e) => review(e, p)}>
                    <fieldset disabled={busy}>
                      <legend>Review budget revision {p.revision}</legend>
                      <label>
                        Decision
                        <select
                          aria-label="Budget decision"
                          name="decision"
                          required
                          defaultValue=""
                        >
                          <option value="" disabled>
                            Select decision
                          </option>
                          <option value="approved">Approve budget</option>
                          <option value="returned">Return for revision</option>
                        </select>
                      </label>
                      <label>
                        Review reason
                        <textarea name="reason" required maxLength={800} />
                      </label>
                      <button>Record budget decision</button>
                    </fieldset>
                  </form>
                )}
            </article>
          ))}
          {data.limits.length > 0 && (
            <details>
              <summary>Budget authority history</summary>
              {data.limits.map((l) => (
                <p key={l.reviewer + l.currency + l.revision}>
                  {l.reviewer_name +
                    " · " +
                    l.currency +
                    " " +
                    l.ceiling +
                    " · R" +
                    l.revision +
                    " · " +
                    l.reason +
                    " · " +
                    l.author}
                </p>
              ))}
            </details>
          )}
        </>
      )}
    </section>
  );
}
