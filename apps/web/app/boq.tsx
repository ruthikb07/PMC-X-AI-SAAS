"use client";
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
  }, [url]);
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
        await request(url, { ...body, operation: pending.current.operation });
      }
      await load();
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }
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
      {current &&
        !busy &&
        (!dirty ||
          (!detail &&
            lines.length === 1 &&
            Object.values(lines[0]).every((v) => !v))) && (
          <BoqImport
            key={shown + ":" + currency}
            url={url}
            revision={shown}
            currency={currency}
            request={request}
            onImported={load}
          />
        )}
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
          <fieldset disabled={busy || !current}>
            <label>
              BOQ currency
              <select
                aria-label="BOQ currency"
                disabled={history.length > 0}
                value={currency}
                onChange={(e) => setCurrency(e.target.value)}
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
                          k === "quantity" || k === "rate" ? "decimal" : "text"
                        }
                        onChange={(e) =>
                          setLines((old) =>
                            old.map((entry, index) =>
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
                      onClick={() =>
                        setLines((old) => old.filter((_, ix) => ix !== i))
                      }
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
                setLines((old) => [...old, emptyLine()]);
              }}
            >
              Add BOQ item
            </button>
            <button disabled={!dirty}>Save BOQ revision</button>
          </fieldset>
        </form>
      )}
      {current && selected && !selected.approved_at && (
        <button disabled={busy || dirty} onClick={() => void save(true)}>
          Approve baseline
        </button>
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
    </section>
  );
}
