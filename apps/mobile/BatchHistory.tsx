import { useEffect, useRef, useState } from "react";
import { AppState, Text, View } from "react-native";
import { api, type Session } from "./api";
import { Btn, Input, s } from "./field-ui";
import {
  type MaterialBatch,
  type BatchTrace,
  batchEventNames,
  batchDetailLabels,
} from "../../packages/contracts/batch-history";

export default function BatchHistory({
  project,
  session,
  onDenied,
}: {
  project: string;
  session: Session;
  onDenied: () => Promise<void>;
}) {
  const url = "/v1/projects/" + project + "/batch-history",
    [batches, setBatches] = useState<MaterialBatch[]>([]),
    [selected, setSelected] = useState<MaterialBatch | null>(null),
    [trace, setTrace] = useState<BatchTrace | null>(null),
    [search, setSearch] = useState(""),
    [visible, setVisible] = useState(30),
    [busy, setBusy] = useState(true),
    [error, setError] = useState("");
  const serial = useRef(0),
    selection = useRef<MaterialBatch | null>(null);
  async function read(lot: MaterialBatch | null, after?: string) {
    const current = ++serial.current;
    selection.current = lot;
    setSelected(lot);
    setBusy(true);
    setError("");
    if (!after) setTrace(null);
    if (!lot) {
      setBatches([]);
      setVisible(30);
    }
    try {
      if (lot) {
        const path =
          url +
          "/" +
          lot.material_id +
          "?batch=" +
          encodeURIComponent(lot.batch) +
          "&limit=20" +
          (after ? "&after=" + encodeURIComponent(after) : "");
        const { data } = await api<BatchTrace>(path, session);
        if (current === serial.current)
          setTrace((previous) => ({
            ...data,
            events:
              after && previous
                ? [...previous.events, ...data.events]
                : data.events,
          }));
      } else {
        const { data } = await api<MaterialBatch[]>(url, session);
        if (current === serial.current) setBatches(data);
      }
    } catch (e) {
      if (current !== serial.current) return;
      if ([401, 403, 404].includes((e as { status?: number }).status ?? 0)) {
        setTrace(null);
        setBatches([]);
        await onDenied();
      } else
        setError(
          (e as Error).message || "Reconnect to load project batch history.",
        );
    } finally {
      if (current === serial.current) setBusy(false);
    }
  }
  useEffect(() => {
    void read(null);
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "active") void read(selection.current);
      else {
        serial.current++;
        setBatches([]);
        setTrace(null);
      }
    });
    return () => {
      serial.current++;
      sub.remove();
    };
  }, [project, session.token]);
  const q = search.trim().toLocaleLowerCase(),
    matches = batches.filter((b) =>
      (b.code + " " + b.batch).toLocaleLowerCase().includes(q),
    );
  return (
    <View style={s.card}>
      <Text style={s.sub}>Material batch history</Text>
      {busy && <Text style={s.label}>Loading batch records…</Text>}
      {!!error && (
        <Text accessibilityRole="alert" style={s.text}>
          {error}
        </Text>
      )}
      {selected ? (
        <>
          <Text style={s.sub}>
            {selected.code} · {selected.batch || "Unspecified batch"}
          </Text>
          {!selected.batch && (
            <Text style={s.text}>These records have no batch identifier.</Text>
          )}
          <Btn disabled={busy} onPress={() => void read(selected)}>
            Refresh this batch
          </Btn>
          <Btn onPress={() => void read(null)}>Choose another batch</Btn>
          {trace && (
            <>
              <Text style={s.sub}>Warehouse balances</Text>
              {trace.positions.length ? (
                trace.positions.map((p) => (
                  <Text key={p.warehouse_code} style={s.text}>
                    {p.warehouse_code} · {p.balance} {trace.material.unit}
                  </Text>
                ))
              ) : (
                <Text style={s.text}>
                  No warehouse stock movements for this batch.
                </Text>
              )}
              {trace.packages.map((p) => (
                <View key={p.number} style={s.card}>
                  <Text style={s.sub}>
                    {p.package_name} · Issue {p.number}
                  </Text>
                  <Text style={s.text}>
                    {p.issued} issued · {p.installed} installed · {p.wasted}{" "}
                    wasted · {p.returned} returned · {p.remaining}{" "}
                    {trace.material.unit} remaining
                  </Text>
                </View>
              ))}
              <Text style={s.sub}>Recorded history</Text>
              {trace.events.map((e) => (
                <View key={e.kind + e.event_id} style={s.card}>
                  <Text style={s.sub}>
                    {batchEventNames[e.kind]} · {e.reference}
                  </Text>
                  <Text style={s.text}>
                    {e.source_ref}
                    {e.origin ? " · From " + e.origin : ""}
                    {e.destination ? " · To " + e.destination : ""}
                  </Text>
                  {Object.entries(e.details)
                    .filter(([, v]) => v !== "")
                    .map(([k, v]) => (
                      <Text key={k} style={s.text}>
                        {batchDetailLabels[k] ?? k} · {v}
                      </Text>
                    ))}
                  <Text style={s.label}>
                    {e.actor} · {new Date(e.occurred_at).toLocaleString()}
                  </Text>
                </View>
              ))}
              {trace.next && (
                <Btn
                  disabled={busy}
                  onPress={() => void read(selected, trace.next!)}
                >
                  Load older events
                </Btn>
              )}
            </>
          )}
        </>
      ) : (
        <>
          <Input
            label="Find material or batch"
            value={search}
            change={(v) => {
              setSearch(v);
              setVisible(30);
            }}
          />
          <Btn disabled={busy} onPress={() => void read(null)}>
            Refresh batch list
          </Btn>
          {!busy && !error && !matches.length && (
            <Text style={s.text}>
              {batches.length
                ? "No matching batches."
                : "No recorded batches in this project."}
            </Text>
          )}
          {matches.slice(0, visible).map((b) => (
            <Btn
              key={JSON.stringify([b.material_id, b.batch])}
              onPress={() => void read(b)}
            >
              {b.code + " · " + (b.batch || "Unspecified batch")}
            </Btn>
          ))}
          {matches.length > visible && (
            <Btn onPress={() => setVisible((n) => n + 30)}>
              Show more batches
            </Btn>
          )}
        </>
      )}
    </View>
  );
}
