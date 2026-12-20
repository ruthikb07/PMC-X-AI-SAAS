"use client";
import { useWorkspace } from "./components/workspace-context";
import { recoveryKey } from "./lib/recovery";
import { useTaskChoice } from "./components/task-choice";
import { useEffect, useRef, useState } from "react";
import BoqImport from "./boq-import";
import RateAnalysis from "./rate-analysis";
import { downloadExport } from "./export-download";
type Line = {
  code: string;
  description: string;
  unit: string;
  quantity: string;
  rate: string;
};
type Draft = {
  expectedRevision: number;
  currency: string;
  items: Line[];
  operation?: string;
};
function validDraft(saved: Draft) {
  return (
    saved &&
    Number.isInteger(saved.expectedRevision) &&
    ["AED", "EUR", "GBP", "INR", "USD"].includes(saved.currency) &&
    Array.isArray(saved.items) &&
    saved.items.length > 0 &&
    saved.items.every(
      (line) =>
        line &&
        Object.keys(labels).every(
          (k) => typeof line[k as keyof Line] === "string",
        ),
    )
  );
}
type Revision = {
  revision: number;
  currency: string;
  total: string;
  approved_at: string | null;
};
type Schedule = {
  items: (Line & { amount: string })[];
  total: string;
  currency: string;
};
type Request = <T>(url: string, body?: unknown) => Promise<T>;
const emptyLine = (): Line => ({
  code: "",
  description: "",
  unit: "",
  quantity: "",
  rate: "",
});
const labels = {
  code: "Item code",
  description: "Description",
  unit: "Unit",
  quantity: "Quantity",
  rate: "Unit rate",
};
export default function Boq({
  project,
  request,
}: {
  project: string;
  request: Request;
}) {
  const url = "/v1/projects/" + project + "/boq";
  const { ws } = useWorkspace();
  const key = recoveryKey(ws.user.id, project, "boq");
  const [recovery, setRecovery] = useState("");
  const [older, setOlder] = useState<Draft | null>(null);
  const [compare, setCompare] = useState(false);
  function remember(draft: Draft | null) {
    try {
      if (draft) sessionStorage.setItem(key, JSON.stringify(draft));
      else sessionStorage.removeItem(key);
      setRecovery(
        draft
          ? "Unsaved changes kept on this tab. Save a revision to share them."
          : "",
      );
    } catch {
      setRecovery(
        "Browser storage is unavailable. Save before leaving this page.",
      );
    }
  }
  const [history, setHistory] = useState<Revision[]>([]);
  const [lines, setLines] = useState<Line[]>([emptyLine()]);
  const [currency, setCurrency] = useState("INR");
  const [detail, setDetail] = useState<Schedule | null>(null);
  const [shown, setShown] = useState(0);
  const [page, setPage] = useState(0);
  const pageSize = 40;
  const [busy, setBusy] = useState(true),
    [error, setError] = useState("");
  const generation = useRef(0);
  const pending = useRef<{ payload: string; operation: string } | null>(null);
  async function load(revision?: number) {
    const run = ++generation.current;
    setBusy(true);
    setError("");
    try {
      const versions = await request<Revision[]>(url);
      const selected = revision ?? versions[0]?.revision ?? 0;
      const data = selected
        ? await request<Schedule>(url + "/" + selected)
        : null;
      if (generation.current !== run) return;
      setHistory(versions);
      setShown(selected);
      setPage(0);
      setDetail(data);
      setCurrency(data?.currency ?? "INR");
      setLines(
        data?.items.map(({ code, description, unit, quantity, rate }) => ({
          code,
          description,
          unit,
          quantity,
          rate,
        })) ?? [emptyLine()],
      );
      pending.current = null;
      setRecovery("");
      setOlder(null);
      setCompare(false);
      if (selected === (versions[0]?.revision ?? 0)) {
        try {
          const raw = sessionStorage.getItem(key);
          if (raw) {
            const stored: Draft = JSON.parse(raw);
            if (!validDraft(stored)) throw Error();
            const { expectedRevision, currency, items, operation } = stored;
            if (
              expectedRevision === selected &&
              (!data || data.currency === currency)
            ) {
              setLines(items);
              setCurrency(currency);
              if (operation)
                pending.current = {
                  operation,
                  payload: JSON.stringify({
                    expectedRevision,
                    currency,
                    items,
                  }),
                };
              setRecovery(
                "Draft restored on this tab. Check your items before saving.",
              );
            } else setOlder(stored);
          }
        } catch {
          setRecovery(
            "This tab could not recover your draft. Check the saved revision.",
          );
        }
      }
    } catch (e) {
      if (generation.current === run) setError((e as Error).message);
    } finally {
      if (generation.current === run) setBusy(false);
    }
  }
  useEffect(() => {
    void load();
    return () => {
      generation.current++;
    };
  }, [url, key]);
  const latest = history[0]?.revision ?? 0;
  const selected = history.find((r) => r.revision === shown);
  const baseline = history.find((r) => r.approved_at);
  const current = shown === latest;
  const original = detail?.items.map(
    ({ code, description, unit, quantity, rate }) => ({
      code,
      description,
      unit,
      quantity,
      rate,
    }),
  );
  const dirty = !original || JSON.stringify(lines) !== JSON.stringify(original);
  function edit(items: Line[], nextCurrency = currency) {
    setLines(items);
    setCurrency(nextCurrency);
    const pristine =
      JSON.stringify(items) === JSON.stringify(original ?? [emptyLine()]) &&
      nextCurrency === (detail?.currency ?? "INR");
    remember(
      pristine
        ? null
        : { expectedRevision: shown, currency: nextCurrency, items },
    );
    pending.current = null;
  }
  const visiblePage = Math.min(page, Math.floor((lines.length - 1) / pageSize));
  const offset = visiblePage * pageSize;
  async function save(approve: boolean) {
    setBusy(true);
    setError("");
    try {
      if (approve) await request(url + "/" + shown + "/approve", {});
      else {
        const body = { expectedRevision: shown, currency, items: lines };
        const payload = JSON.stringify(body);
        if (pending.current?.payload !== payload)
          pending.current = { payload, operation: crypto.randomUUID() };
        remember({ ...body, operation: pending.current.operation });
        await request(url, { ...body, operation: pending.current.operation });
        remember(null);
      }
      await load();
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }
  const mode = useTaskChoice("items");
  return (
    <section className="panel boq">
      <div className="record-actions">
        <h2>Bill of quantities</h2>
        <button
          type="button"
          className="quiet"
          disabled={busy}
          onClick={() => {
            setError("");
            void downloadExport(
              "/v1/projects/" + project + "/exports/commercial.xlsx",
              "commercial-ledger.xlsx",
            ).catch((e) => setError((e as Error).message));
          }}
        >
          Download Commercial Workbook (.xlsx)
        </button>
      </div>
      <p>
        {baseline
          ? `Approved baseline · Revision ${baseline.revision} · ${baseline.currency} ${baseline.total}`
          : "No approved baseline"}
      </p>
      {history.length > 0 && (
        <label>
          BOQ revision
          <select
            aria-label="BOQ revision"
            disabled={busy}
            value={shown}
            onChange={(e) => void load(Number(e.target.value))}
          >
            {history.map((v) => (
              <option key={v.revision} value={v.revision}>
                Revision {v.revision} · {v.approved_at ? "Approved" : "Draft"} ·{" "}
                {v.currency} {v.total}
              </option>
            ))}
          </select>
        </label>
      )}
      {detail && (
        <p>
          Recorded total · {detail.currency} {detail.total}
        </p>
      )}
      {error && (
        <p role="alert">
          {error}{" "}
          <button className="quiet" onClick={() => void load()}>
            Reload saved revision
          </button>
        </p>
      )}
      {recovery && <p role="status">{recovery}</p>}
      {older && (
        <section>
          <p role="status">
            A newer revision is available. Check the saved items against your
            local draft before editing. If your last save was interrupted, it
            may already be recorded.
          </p>
          <button
            type="button"
            aria-expanded={compare}
            onClick={() => setCompare(!compare)}
          >
            {compare ? "Hide my unsaved items" : "Show my unsaved items"}
          </button>
          {compare && (
            <div className="boq-ledger">
              <table aria-label="Unsaved items">
                <thead>
                  <tr>
                    {Object.values(labels).map((k) => (
                      <th scope="col" key={k}>
                        {k}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {older.items.map((row, i) => (
                    <tr key={i}>
                      {(Object.keys(labels) as (keyof Line)[]).map((k) => (
                        <td key={k}>{row[k]}</td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}
      {(older ||
        recovery.startsWith("Draft restored") ||
        recovery.startsWith("Unsaved changes")) && (
        <button
          className="quiet"
          disabled={busy}
          type="button"
          onClick={() => {
            remember(null);
            void load();
          }}
        >
          Discard local draft
        </button>
      )}
      {mode.picker({
        items: [
          "Enter items",
          "Add one line per type of work. Enter the quantity and price per unit, then save a revision before approval.",
        ],
        file: [
          "Import a file",
          "Choose a CSV if your quantities are already in a spreadsheet. Preview the total before saving.",
        ],
        rates: [
          "Check rates",
          "Choose an approved revision to see the cost breakdown behind each rate.",
        ],
      })}
      <div hidden={!mode.show("file")}>
        {(!current ||
          !!older ||
          busy ||
          (dirty &&
            !!(
              detail ||
              lines.length !== 1 ||
              Object.values(lines[0]).some(Boolean)
            ))) && (
          <p>
            {busy
              ? "Loading the revision…"
              : !current
                ? "Switch to the latest revision first."
                : "Save your changes before importing. Your draft is still in Enter items."}
          </p>
        )}
        {current &&
          !busy &&
          (!dirty ||
            (!detail &&
              lines.length === 1 &&
              Object.values(lines[0]).every((v) => !v))) && (
            <BoqImport
              expanded={mode.show("file") && !mode.show("items")}
              key={shown + ":" + currency}
              url={url}
              revision={shown}
              currency={currency}
              request={request}
              onImported={load}
            />
          )}
      </div>
      <div hidden={!mode.show("items")}>
        {lines.length > pageSize && (
          <nav aria-label="BOQ item pages">
            <button
              type="button"
              disabled={!visiblePage}
              onClick={() => setPage(visiblePage - 1)}
            >
              Previous items
            </button>
            <span>
              Items {offset + 1}–{Math.min(lines.length, offset + pageSize)} of{" "}
              {lines.length}
            </span>
            <button
              type="button"
              disabled={offset + pageSize >= lines.length}
              onClick={() => setPage(visiblePage + 1)}
            >
              Next items
            </button>
          </nav>
        )}
        {!current && detail ? (
          <div className="boq-ledger">
            <table aria-label="Saved BOQ items">
              <thead>
                <tr>
                  {[
                    "Item code",
                    "Description",
                    "Unit",
                    "Quantity",
                    "Unit rate",
                    "Amount",
                  ].map((h) => (
                    <th key={h} scope="col">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {detail.items.slice(offset, offset + pageSize).map((line) => (
                  <tr key={line.code}>
                    {[
                      line.code,
                      line.description,
                      line.unit,
                      line.quantity,
                      line.rate,
                      line.amount,
                    ].map((v, i) => (
                      <td key={i}>{v}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void save(false);
            }}
          >
            <fieldset disabled={busy || !current || !!older}>
              <label>
                BOQ currency
                <select
                  aria-label="BOQ currency"
                  disabled={history.length > 0}
                  value={currency}
                  onChange={(e) => edit(lines, e.target.value)}
                >
                  {["AED", "EUR", "GBP", "INR", "USD"].map((c) => (
                    <option key={c}>{c}</option>
                  ))}
                </select>
              </label>
              {lines.slice(offset, offset + pageSize).map((line, ix) => {
                const i = offset + ix;
                return (
                  <fieldset key={i}>
                    <legend>Item {i + 1}</legend>
                    {(Object.keys(labels) as (keyof Line)[]).map((k) => (
                      <label key={k}>
                        {labels[k]}
                        <input
                          required
                          value={line[k]}
                          inputMode={
                            k === "quantity" || k === "rate"
                              ? "decimal"
                              : "text"
                          }
                          onChange={(e) =>
                            edit(
                              lines.map((entry, index) =>
                                index === i
                                  ? { ...entry, [k]: e.target.value }
                                  : entry,
                              ),
                            )
                          }
                        />
                      </label>
                    ))}
                    {!dirty && detail && (
                      <p>
                        Line amount · {currency} {detail.items[i].amount}
                      </p>
                    )}
                    {lines.length > 1 && (
                      <button
                        type="button"
                        className="quiet"
                        onClick={() => edit(lines.filter((_, ix) => ix !== i))}
                      >
                        Remove item {i + 1}
                      </button>
                    )}
                  </fieldset>
                );
              })}
              <button
                type="button"
                className="quiet"
                onClick={() => {
                  setPage(Math.floor(lines.length / pageSize));
                  edit([...lines, emptyLine()]);
                }}
              >
                Add BOQ item
              </button>
              <button disabled={!dirty}>Save BOQ revision</button>
            </fieldset>
          </form>
        )}
        {current && selected && !selected.approved_at && (
          <button
            className="btn-3d-approve"
            disabled={busy || dirty || !!older}
            onClick={() => void save(true)}
          >
            Approve baseline
          </button>
        )}
      </div>
      <div hidden={!mode.show("rates")}>
        {!selected?.approved_at && (
          <p>Rate details become available once the baseline is approved.</p>
        )}
        {!busy && selected?.approved_at && detail && (
          <RateAnalysis
            key={project + ":" + shown}
            project={project}
            revision={shown}
            items={detail.items}
            currency={detail.currency}
            request={request}
          />
        )}
      </div>
    </section>
  );
}
