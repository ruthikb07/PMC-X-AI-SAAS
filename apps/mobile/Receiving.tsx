import { useEffect, useState, useRef } from "react";
import { View, Text } from "react-native";
import * as Crypto from "expo-crypto";
import { api, type Session } from "./api";
import { Btn, Input, s } from "./field-ui";
import * as store from "./store";
import type {
  ReceivingRegister,
  ReceiptDraft,
  ReceiptLine,
} from "../../packages/contracts/views";
type Props = {
  project: string;
  session: Session;
  save: (d: ReceiptDraft, queue: boolean) => Promise<void>;
  onQueued: () => void;
  onDenied: () => Promise<void>;
};
const empty = (): ReceiptDraft => ({
  operation: Crypto.randomUUID(),
  reference: "",
  order: "",
  warehouse: "",
  warehouseRevision: 0,
  deliveryOn: new Date().toISOString().slice(0, 10),
  lines: [],
});
export default function Receiving({
  project,
  session,
  save,
  onQueued,
  onDenied,
}: Props) {
  const cacheKey = project + ":receiving",
    url = "/v1/projects/" + project + "/receiving";
  const [data, setData] = useState<ReceivingRegister | null>(null),
    [draft, setDraft] = useState(empty),
    [state, setState] = useState("draft"),
    [busy, setBusy] = useState(true),
    [showSchedule, setShowSchedule] = useState(false),
    [durability, setDurability] = useState(""),
    [error, setError] = useState(""),
    [notice, setNotice] = useState("");
  const latest = useRef(draft),
    writes = useRef(Promise.resolve()),
    live = useRef(false),
    sending = useRef(false);
  async function refresh() {
    await writes.current;
    const local = (await store.drafts(session.owner)).find(
      (r) => r.project === project && r.task === store.receiptKey,
    );
    if (!live.current) return;
    latest.current = local ? JSON.parse(local.body) : empty();
    setDurability(local?.state === "draft" ? "Draft saved on device" : "");
    setDraft(latest.current);
    setState(local?.state ?? "draft");
    setError(local?.message ?? "");
    try {
      const { data } = await api<ReceivingRegister>(url, session);
      if (!live.current) return;
      await store.cache(session.owner, cacheKey, {
        ...data,
        receipts: [],
        stock: [],
        warehouses: data.warehouses.filter((w) => w.active),
        orders: data.orders.filter((o) =>
          o.lines.some((l) => /[1-9]/.test(l.remaining)),
        ),
      });
      if (live.current) {
        setData(data);
        setNotice("");
      }
    } catch (e) {
      if ([401, 403, 404].includes((e as { status?: number }).status ?? 0)) {
        if (live.current) await onDenied();
        return;
      }
      const snapshot = await store.cached<ReceivingRegister>(
        session.owner,
        cacheKey,
      );
      if (live.current) {
        setData(snapshot);
        setNotice(
          snapshot
            ? "Offline · using saved delivery balances."
            : "Connect once to load issued orders and warehouses.",
        );
      }
    }
  }
  async function run(fn: () => Promise<void>) {
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      if (live.current) setError((e as Error).message);
    } finally {
      if (live.current) setBusy(false);
    }
  }
  useEffect(() => {
    live.current = true;
    void run(refresh);
    return () => {
      live.current = false;
    };
  }, [session.token, project]);
  function edit(change: Partial<ReceiptDraft>) {
    if (busy || sending.current || state !== "draft") return;
    latest.current = { ...latest.current, ...change };
    setDraft(latest.current);
    setError("");
    const snapshot = latest.current;
    setDurability("Saving draft on device…");
    writes.current = save(snapshot, false).then(
      () => {
        if (live.current && latest.current === snapshot)
          setDurability("Draft saved on device");
      },
      (e) => {
        if (live.current && latest.current === snapshot) {
          setDurability("Draft save failed");
          setError(e.message);
        }
      },
    );
  }
  function updateLine(index: number, change: Partial<ReceiptLine>) {
    edit({
      lines: latest.current.lines.map((l, i) =>
        i === index ? { ...l, ...change } : l,
      ),
    });
  }
  const order = data?.orders.find((o) => o.id === draft.order);
  async function submit() {
    if (sending.current || state !== "draft") return;
    const d = latest.current;
    if (
      !data?.warehouses.some(
        (w) =>
          w.active &&
          w.code === d.warehouse &&
          w.revision === d.warehouseRevision,
      ) ||
      !order ||
      !d.reference.trim() ||
      !/^\d{4}-\d{2}-\d{2}$/.test(d.deliveryOn) ||
      !d.lines.length ||
      d.lines.some(
        (l) =>
          !order.lines.some((i) => i.material === l.material) ||
          ![l.accepted, l.rejected].every((n) =>
            /^\d{1,12}(\.\d{1,3})?$/.test(n),
          ) ||
          !/[1-9]/.test(l.accepted + l.rejected) ||
          (/[1-9]/.test(l.rejected) && !l.reason.trim()),
      )
    ) {
      setError(
        "Select the current warehouse and order, enter the delivery note, date and quantities, and explain rejections.",
      );
      return;
    }
    sending.current = true;
    try {
      await save(d, true);
      setState("queued");
      onQueued();
    } finally {
      sending.current = false;
    }
  }
  return (
    <View style={s.card}>
      <Text style={s.sub}>Warehouse receiving</Text>
      <Text style={s.label}>Receipt · {state}</Text>
      {notice && <Text style={s.text}>{notice}</Text>}
      {error && <Text style={s.text}>{error}</Text>}
      <Btn disabled={busy} onPress={() => void run(refresh)}>
        Refresh receiving
      </Btn>
      {data && (
        <Btn disabled={busy} onPress={() => setShowSchedule((open) => !open)}>
          {showSchedule ? "Hide delivery schedule" : "View delivery schedule"}
        </Btn>
      )}
      {data && showSchedule && (
        <View style={s.card}>
          <Text style={s.sub}>Scheduled deliveries</Text>
          {data.schedule ? (
            <>
              <Text style={s.label}>
                Balances as of {new Date(data.schedule.asOf).toLocaleString()}
              </Text>
              {data.schedule.rows.length === 0 && (
                <Text style={s.text}>No issued order lines to receive.</Text>
              )}
              {data.schedule.rows.map((r) => (
                <View
                  key={[r.order_id, r.material_id, r.due].join("/")}
                  style={s.card}
                >
                  <Text style={s.sub}>
                    PO-{r.number} · {r.code} · {r.due}
                  </Text>
                  <Text style={s.text}>
                    {r.supplier} · {r.destination}
                  </Text>
                  <Text style={s.text}>
                    {r.revision === 0
                      ? "Issued order date"
                      : "Schedule revision " + r.revision}{" "}
                    · {r.status}
                  </Text>
                  <Text style={s.text}>
                    Scheduled {r.quantity} · Accepted {r.fulfilled} ·
                    Outstanding {r.outstanding} {r.unit}
                  </Text>
                  {/[1-9]/.test(r.late_accepted) && (
                    <Text style={s.notice}>
                      Accepted late {r.late_accepted} {r.unit}
                    </Text>
                  )}
                </View>
              ))}
            </>
          ) : (
            <Text style={s.text}>
              Connect and refresh receiving to save delivery dates on this
              device.
            </Text>
          )}
        </View>
      )}
      {data && state === "draft" && (
        <>
          {data.orders
            .filter((o) => o.lines.some((l) => /[1-9]/.test(l.remaining)))
            .map((o) => (
              <Btn
                key={o.id}
                onPress={() =>
                  edit({
                    order: o.id,
                    lines: o.id === draft.order ? latest.current.lines : [],
                  })
                }
              >
                {(draft.order === o.id ? "Selected PO-" : "Use PO-") +
                  o.number +
                  " · " +
                  o.supplier}
              </Btn>
            ))}
          {data.warehouses
            .filter((w) => w.active)
            .map((w) => (
              <Btn
                key={w.code}
                onPress={() =>
                  edit({ warehouse: w.code, warehouseRevision: w.revision })
                }
              >
                {(draft.warehouse === w.code
                  ? "Selected warehouse · "
                  : "Use warehouse · ") + w.code}
              </Btn>
            ))}
          <Input
            label="Delivery note reference"
            value={draft.reference}
            change={(reference) => edit({ reference })}
          />
          <Input
            label="Receipt date (UTC)"
            value={draft.deliveryOn}
            change={(deliveryOn) => edit({ deliveryOn })}
          />
          {order && (
            <>
              <Text style={s.text}>
                {order.destination} · Due {order.delivery_on}
              </Text>
              {order.lines
                .filter((l) => /[1-9]/.test(l.remaining))
                .map((l) => (
                  <Btn
                    key={l.material}
                    onPress={() =>
                      edit({
                        lines: [
                          ...latest.current.lines,
                          {
                            material: l.material,
                            batch: "",
                            accepted: "",
                            rejected: "0",
                            reason: "",
                          },
                        ],
                      })
                    }
                  >
                    {"Add " +
                      l.code +
                      " · " +
                      l.remaining +
                      " " +
                      l.unit +
                      " outstanding"}
                  </Btn>
                ))}
            </>
          )}
          {draft.lines.map((l, i) => (
            <View key={i} style={s.card}>
              <Text style={s.sub}>
                {order?.lines.find((x) => x.material === l.material)?.code} ·
                Line {i + 1}
              </Text>
              <Input
                label={"Batch " + (i + 1)}
                value={l.batch}
                change={(batch) => updateLine(i, { batch })}
              />
              <Input
                label={"Accepted quantity " + (i + 1)}
                value={l.accepted}
                change={(accepted) => updateLine(i, { accepted })}
              />
              <Input
                label={"Rejected quantity " + (i + 1)}
                value={l.rejected}
                change={(rejected) => updateLine(i, { rejected })}
              />
              <Input
                label={"Rejection reason " + (i + 1)}
                value={l.reason}
                change={(reason) => updateLine(i, { reason })}
              />
              <Btn
                onPress={() =>
                  edit({
                    lines: latest.current.lines.filter((_, n) => n !== i),
                  })
                }
              >
                {"Remove line " + (i + 1)}
              </Btn>
            </View>
          ))}
          {!!durability && <Text style={s.label}>{durability}</Text>}
          <Btn disabled={busy} onPress={() => void run(submit)}>
            Queue goods receipt
          </Btn>
        </>
      )}
      {data?.stock.map((i) => (
        <Text
          key={JSON.stringify([i.warehouse_code, i.code, i.batch])}
          style={s.text}
        >
          {i.warehouse_code} · {i.code} · {i.batch || "Unspecified batch"} ·{" "}
          {i.balance} {i.unit}
        </Text>
      ))}
      {data?.receipts.map((r) => (
        <Text key={r.id} style={s.text}>
          GRN-{r.number} · {r.reference} · {r.warehouse_name}
        </Text>
      ))}
    </View>
  );
}
