"use client";
import { useEffect, useRef, useState } from "react";
import type { Request } from "./rfqs";

type Resource = {
  kind: string;
  name: string;
  unit: string;
  quantity: string;
  rate: string;
  source: string;
};
type Analysis = {
  id: string;
  revision: number;
  basis: string;
  resources: (Resource & { cost: string })[];
  currency: string;
  unit: string;
  quoted_rate: string;
  analysed_rate: string;
  variance: string;
  author: string;
  recorded_at: string;
};
const fresh = (): Resource => ({
  kind: "material",
  name: "",
  unit: "",
  quantity: "",
  rate: "",
  source: "",
});
const labels = {
  name: "Resource name",
  unit: "Resource unit",
  quantity: "Consumption per BOQ unit",
  rate: "Resource unit price",
  source: "Price source",
};

function ItemAnalysis({
  url,
  revision,
  code,
  unit,
  currency,
  request,
}: {
  url: string;
  revision: number;
  code: string;
  unit: string;
  currency: string;
  request: Request;
}) {
  const [history, setHistory] = useState<Analysis[] | null>(null),
    [error, setError] = useState("");
  const [refresh, setRefresh] = useState(0),
    [busy, setBusy] = useState(false),
    [editing, setEditing] = useState(false);
  const [basis, setBasis] = useState(""),
    [rows, setRows] = useState<Resource[]>([]);
  const pending = useRef<{ payload: string; operation: string } | null>(null);
  useEffect(() => {
    let current = true;
    setHistory(null);
    setEditing(false);
    setError("");
    request<Analysis[]>(
      url +
        "?" +
        new URLSearchParams({ boqRevision: String(revision), lineCode: code }),
    ).then(
      (v) => {
        if (current) setHistory(v);
      },
      (e) => {
        if (current) setError(e.message);
      },
    );
    return () => {
      current = false;
    };
  }, [url, revision, code, request, refresh]);
  const latest = history?.[0];
  function start() {
    setRows(
      latest?.resources.map(({ cost, ...values }) => values) ?? [fresh()],
    );
    setBasis(latest?.basis ?? "");
    setEditing(true);
    pending.current = null;
  }
  function edit(i: number, key: keyof Resource, value: string) {
    setRows((old) =>
      old.map((row, index) => (index === i ? { ...row, [key]: value } : row)),
    );
  }
  async function save() {
    setBusy(true);
    setError("");
    const body = {
      boqRevision: revision,
      lineCode: code,
      expectedRevision: latest?.revision ?? 0,
      basis,
      resources: rows,
    };
    const payload = JSON.stringify(body);
    if (pending.current?.payload !== payload)
      pending.current = { payload, operation: crypto.randomUUID() };
    try {
      await request(url, { ...body, operation: pending.current.operation });
      setEditing(false);
      setHistory(null);
      setRefresh((n) => n + 1);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      {error && (
        <p role="alert">
          {error}{" "}
          <button type="button" onClick={() => setRefresh((n) => n + 1)}>
            Reload saved analyses
          </button>
        </p>
      )}
      {history === null && !error && (
        <p role="status">Loading rate analysis…</p>
      )}
      {history !== null && !editing && (
        <button type="button" onClick={start}>
          {latest ? "Revise rate analysis" : "Prepare rate analysis"}
        </button>
      )}
      {editing && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
        >
          <fieldset disabled={busy}>
            <legend>
              Resource inputs for one {unit} of {code} · {currency}
            </legend>
            <label>
              Analysis basis
              <input
                required
                maxLength={800}
                value={basis}
                onChange={(e) => setBasis(e.target.value)}
              />
            </label>
            {rows.map((row, i) => (
              <fieldset key={i}>
                <legend>Resource {i + 1}</legend>
                <label>
                  Resource type
                  <select
                    aria-label="Resource type"
                    value={row.kind}
                    onChange={(e) => edit(i, "kind", e.target.value)}
                  >
                    {["material", "labour", "equipment", "other"].map((k) => (
                      <option key={k}>{k}</option>
                    ))}
                  </select>
                </label>
                {(Object.keys(labels) as (keyof typeof labels)[]).map((k) => (
                  <label key={k}>
                    {labels[k]}
                    <input
                      required
                      value={row[k]}
                      inputMode={
                        k === "quantity" || k === "rate" ? "decimal" : "text"
                      }
                      onChange={(e) => edit(i, k, e.target.value)}
                    />
                  </label>
                ))}
                {rows.length > 1 && (
                  <button
                    type="button"
                    onClick={() =>
                      setRows((old) => old.filter((_, ix) => ix !== i))
                    }
                  >
                    Remove resource {i + 1}
                  </button>
                )}
              </fieldset>
            ))}
            <button
              type="button"
              disabled={rows.length >= 100}
              onClick={() => setRows((old) => [...old, fresh()])}
            >
              Add resource
            </button>
            <button type="submit">Save rate analysis</button>
            <button type="button" onClick={() => setEditing(false)}>
              Cancel rate edit
            </button>
          </fieldset>
        </form>
      )}
      {history?.length === 0 && !editing && (
        <p>No analysis recorded for this item.</p>
      )}
      {history?.map((a) => (
        <details key={a.id} open={a.id === latest?.id}>
          <summary>
            Analysis R{a.revision} · {a.currency} {a.analysed_rate} per {a.unit}
          </summary>
          <p>
            Quoted {a.currency} {a.quoted_rate} · Analysed less quoted{" "}
            {a.currency} {a.variance}
          </p>
          <p>
            {a.basis} · {a.author} · {new Date(a.recorded_at).toLocaleString()}
          </p>
          <div
            className="boq-ledger"
            role="region"
            aria-label="Resource costs"
            tabIndex={0}
          >
            <table aria-label={"Resources for analysis R" + a.revision}>
              <thead>
                <tr>
                  {[
                    "Resource",
                    "Type",
                    "Consumption",
                    "Unit price",
                    "Cost per BOQ unit",
                    "Source",
                  ].map((label) => (
                    <th scope="col" key={label}>
                      {label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {a.resources.map((row, i) => (
                  <tr key={i}>
                    <th scope="row">{row.name}</th>
                    <td>{row.kind}</td>
                    <td>
                      {row.quantity} {row.unit}
                    </td>
                    <td>
                      {a.currency} {row.rate}
                    </td>
                    <td>
                      {a.currency} {row.cost}
                    </td>
                    <td>{row.source}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      ))}
    </>
  );
}
export default function RateAnalysis({
  project,
  revision,
  items,
  currency,
  request,
}: {
  project: string;
  revision: number;
  currency: string;
  items: { code: string; description: string; unit: string }[];
  request: Request;
}) {
  const [code, setCode] = useState(items[0].code);
  const item = items.find((line) => line.code === code)!;
  return (
    <section aria-label="BOQ unit rate analysis">
      <h3>Unit rate analysis</h3>
      <label>
        Approved BOQ item
        <select
          aria-label="Approved BOQ item"
          value={code}
          onChange={(e) => setCode(e.target.value)}
        >
          {items.map((line) => (
            <option key={line.code} value={line.code}>
              {line.code} · {line.description}
            </option>
          ))}
        </select>
      </label>
      <ItemAnalysis
        key={code}
        url={"/v1/projects/" + project + "/rate-analyses"}
        revision={revision}
        code={code}
        unit={item.unit}
        currency={currency}
        request={request}
      />
    </section>
  );
}
