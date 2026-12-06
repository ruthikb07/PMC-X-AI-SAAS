"use client";
import { useState, useEffect, useRef, type FormEvent } from "react";
import type { Request } from "./rfqs";
type Rule = {
  warehouse_code: string;
  warehouse: string;
  material_id: string;
  code: string;
  unit: string;
  revision: number;
  minimum: string;
  target: string;
  enabled: boolean;
  warehouse_active: boolean;
  material_active: boolean;
  on_hand: string;
  alert: boolean;
  suggested: string;
};
type Register = {
  manager: boolean;
  rules: Rule[];
  history: {
    warehouse_code: string;
    code: string;
    revision: number;
    minimum: string;
    target: string;
    enabled: boolean;
    reason: string;
    actor: string;
    recorded_at: string;
  }[];
  stores: { code: string; name: string; revision: number; active: boolean }[];
  materials: {
    id: string;
    code: string;
    name: string;
    unit: string;
    active: boolean;
  }[];
};
export default function Reorder({
  project,
  request,
  onRequisition,
  onChange,
}: {
  project: string;
  request: Request;
  onRequisition: () => void;
  onChange: () => Promise<void>;
}) {
  const url = "/v1/projects/" + project + "/reorder",
    [data, setData] = useState<Register | null>(null),
    [store, setStore] = useState(""),
    [material, setMaterial] = useState(""),
    [busy, setBusy] = useState(true),
    [error, setError] = useState(""),
    [notice, setNotice] = useState("");
  const live = useRef(false),
    last = useRef<{ key: string; operation: string } | null>(null);
  async function run(write?: () => Promise<string>) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const msg = await write?.(),
        result = await request<Register>(url);
      if (live.current) {
        setData(result);
        setNotice(msg ?? "");
        setStore("");
        setMaterial("");
        last.current = null;
      }
    } catch (e) {
      if (live.current) {
        if ([401, 403, 404].includes((e as { status: number }).status))
          setData(null);
        setError((e as Error).message);
      }
    } finally {
      if (live.current) setBusy(false);
    }
  }
  useEffect(() => {
    live.current = true;
    void run();
    return () => {
      live.current = false;
    };
  }, [url, request]);
  const rule = data?.rules.find(
      (r) => r.warehouse_code === store && r.material_id === material,
    ),
    warehouse = data?.stores.find((w) => w.code === store);
  function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy || !warehouse || !material) return;
    const f = new FormData(e.currentTarget),
      body = {
        warehouse: store,
        warehouseRevision: warehouse.revision,
        material,
        expectedRevision: rule?.revision ?? 0,
        minimum: f.get("minimum"),
        target: f.get("target"),
        enabled: f.get("enabled") === "yes",
        reason: f.get("reason"),
      };
    const key = JSON.stringify(body);
    if (last.current?.key !== key)
      last.current = { key, operation: crypto.randomUUID() };
    const operation = last.current.operation;
    void run(async () => {
      const result = await request<{ revision: number }>(url, {
        ...body,
        operation,
      });
      await onChange();
      return "Reorder level revision " + result.revision + " saved.";
    });
  }
  return (
    <section className="panel boq">
      <h2>Warehouse reorder alerts</h2>
      <button disabled={busy} onClick={() => void run()}>
        Refresh reorder levels
      </button>
      {busy && !data && <p>Loading warehouse levels…</p>}
      {error && <p role="alert">{error}</p>}
      {notice && <p role="status">{notice}</p>}
      {data && (
        <>
          <h3>Active alerts</h3>
          {!data.rules.some((r) => r.alert) && (
            <p>No warehouses are at or below a configured reorder point.</p>
          )}
          {data.rules
            .filter((r) => r.alert)
            .map((r) => (
              <article key={r.warehouse_code + r.material_id}>
                <h4>
                  {r.warehouse_code} · {r.code}
                </h4>
                <p>
                  {r.on_hand} {r.unit} on hand · Reorder point {r.minimum} ·
                  Target {r.target}
                </p>
                <p>
                  Quantity to reach target · {r.suggested} {r.unit}
                </p>
              </article>
            ))}
          {data.rules.some((r) => r.alert) && (
            <>
              <p>
                Suggested quantities use current warehouse stock. Check
                outstanding orders before raising a requisition.
              </p>
              <button onClick={onRequisition}>
                Open material requisitions
              </button>
            </>
          )}
          <h3>Configured levels</h3>
          {!data.rules.length && <p>No levels configured.</p>}
          {data.rules.map((r) => (
            <p key={r.warehouse_code + r.material_id}>
              {r.warehouse_code} · {r.code} · Minimum {r.minimum} · Target{" "}
              {r.target} {r.unit} ·{" "}
              {r.enabled && r.warehouse_active && r.material_active
                ? "Monitoring"
                : "Inactive"}{" "}
              · Revision {r.revision}
            </p>
          ))}
          {data.manager && (
            <>
              <h3>Set warehouse level</h3>
              <label>
                Reorder warehouse
                <select
                  aria-label="Reorder warehouse"
                  value={store}
                  onChange={(e) => setStore(e.target.value)}
                >
                  <option value="">Select warehouse</option>
                  {data.stores
                    .filter(
                      (w) =>
                        w.active ||
                        data.rules.some((r) => r.warehouse_code === w.code),
                    )
                    .map((w) => (
                      <option key={w.code} value={w.code}>
                        {w.code} · {w.name}
                      </option>
                    ))}
                </select>
              </label>
              <label>
                Reorder material
                <select
                  aria-label="Reorder material"
                  value={material}
                  onChange={(e) => setMaterial(e.target.value)}
                >
                  <option value="">Select material</option>
                  {data.materials
                    .filter(
                      (m) =>
                        m.active ||
                        data.rules.some((r) => r.material_id === m.id),
                    )
                    .map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.code} · {m.name}
                      </option>
                    ))}
                </select>
              </label>
              {store && material && (
                <form
                  key={JSON.stringify([store, material, rule?.revision])}
                  onSubmit={save}
                >
                  <label>
                    Reorder point
                    <input
                      type="number"
                      step="0.001"
                      min="0"
                      name="minimum"
                      defaultValue={rule?.minimum}
                      required
                    />
                  </label>
                  <label>
                    Restock target
                    <input
                      type="number"
                      step="0.001"
                      min="0.001"
                      name="target"
                      defaultValue={rule?.target}
                      required
                    />
                  </label>
                  <label>
                    Monitor level
                    <select
                      aria-label="Monitor level"
                      name="enabled"
                      defaultValue={rule?.enabled === false ? "no" : "yes"}
                    >
                      <option value="yes">Enabled</option>
                      <option value="no">Disabled</option>
                    </select>
                  </label>
                  <label>
                    Reason for level change
                    <input name="reason" maxLength={600} required />
                  </label>
                  <button disabled={busy}>Save reorder level</button>
                </form>
              )}
              {!!data.history.length && (
                <details>
                  <summary>Level revision history</summary>
                  {data.history.map((r) => (
                    <p
                      key={JSON.stringify([
                        r.warehouse_code,
                        r.code,
                        r.revision,
                      ])}
                    >
                      {r.warehouse_code} · {r.code} · Revision {r.revision} ·{" "}
                      {r.minimum} / {r.target} ·{" "}
                      {r.enabled ? "Enabled" : "Disabled"} · {r.reason} ·{" "}
                      {r.actor} · {new Date(r.recorded_at).toLocaleString()}
                    </p>
                  ))}
                </details>
              )}
            </>
          )}
        </>
      )}
    </section>
  );
}
