import { useEffect, useRef, useState } from "react";
import { Text, View } from "react-native";
import * as Crypto from "expo-crypto";
import type {
  RequisitionDraft,
  RequisitionRegister,
} from "../../packages/contracts/views";
import { api, type Session } from "./api";
import { Btn, Input, s } from "./field-ui";
import * as store from "./store";
type Props = {
  project: string;
  session: Session;
  manager: boolean;
  save: (d: RequisitionDraft, queue: boolean) => Promise<void>;
  onQueued: () => void;
  onDenied: () => Promise<void>;
};
const blank = (): RequisitionDraft => ({
  operation: Crypto.randomUUID(),
  package: "",
  purpose: "",
  requiredBy: "",
  lines: [],
});
export default function Requisitions({
  project,
  session,
  manager,
  save,
  onQueued,
  onDenied,
}: Props) {
  const url = "/v1/projects/" + project + "/requisitions",
    cacheKey = project + ":requisitions";
  const [register, setRegister] = useState<RequisitionRegister | null>(null),
    [draft, setDraft] = useState(blank),
    [state, setState] = useState("draft"),
    [error, setError] = useState(""),
    [notice, setNotice] = useState(""),
    [busy, setBusy] = useState(true),
    [search, setSearch] = useState(""),
    [reviewId, setReviewId] = useState(""),
    [reason, setReason] = useState("");
  const live = useRef(false),
    entry = useRef(draft),
    lastWrite = useRef(Promise.resolve()),
    sending = useRef(false);
  async function refresh() {
    await lastWrite.current;
    const local = (await store.drafts(session.owner)).find(
      (r) => r.project === project && r.task === store.requisitionKey,
    );
    if (!live.current) return;
    const value: RequisitionDraft = local ? JSON.parse(local.body) : blank();
    entry.current = value;
    setDraft(value);
    setState(local?.state ?? "draft");
    setError(local?.message ?? "");
    try {
      const { data } = await api<RequisitionRegister>(url, session);
      if (!live.current) return;
      // Persist the catalogue for field entry. Review decisions require a live session.
      await store.cache(session.owner, cacheKey, {
        packages: data.packages,
        materials: data.materials,
        records: [],
      });
      if (live.current) {
        setRegister(data);
        setNotice("");
      }
    } catch (e) {
      if ([401, 403, 404].includes((e as { status?: number }).status ?? 0)) {
        if (live.current) await onDenied();
        return;
      }
      const snapshot = await store.cached<RequisitionRegister>(
        session.owner,
        cacheKey,
      );
      if (live.current) {
        setRegister(snapshot);
        setNotice(
          snapshot
            ? "Offline · using saved project materials and packages."
            : "Connect once to load materials and work packages.",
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
  function edit(changes: Partial<RequisitionDraft>) {
    if (busy || sending.current || state !== "draft") return;
    const next = { ...entry.current, ...changes };
    entry.current = next;
    setDraft(next);
    setError("");
    lastWrite.current = save(next, false).catch((e) => {
      if (live.current) setError(e.message);
    });
  }
  const outdated = draft.lines.filter(
    (l) =>
      !register?.materials.some(
        (m) => m.id === l.material && m.revision === l.revision,
      ),
  );
  async function queue() {
    if (sending.current || state !== "draft") return;
    if (
      !draft.package ||
      !/^\d{4}-\d{2}-\d{2}$/.test(draft.requiredBy) ||
      !draft.purpose.trim() ||
      !draft.lines.length ||
      outdated.length ||
      draft.lines.some(
        (l) =>
          !/^\d{1,12}(\.\d{1,3})?$/.test(l.quantity) ||
          !/[1-9]/.test(l.quantity),
      )
    ) {
      setError(
        "Select a package, date and current material quantities, and enter the reason.",
      );
      return;
    }
    sending.current = true;
    try {
      await save(entry.current, true);
      setState("queued");
      onQueued();
    } finally {
      sending.current = false;
    }
  }
  function quantity(material: string, revision: number, value: string) {
    const lines = entry.current.lines.filter((l) => l.material !== material);
    if (value) lines.push({ material, revision, quantity: value });
    edit({ lines });
  }
  async function review(id: string, decision: "approved" | "returned") {
    try {
      await api(url + "/" + id + "/review", session, { decision, reason });
      setReviewId("");
      setReason("");
      await refresh();
    } catch (e) {
      if ([401, 403, 404].includes((e as { status?: number }).status ?? 0)) {
        await onDenied();
        return;
      }
      throw e;
    }
  }
  return (
    <View style={{ gap: 12 }}>
      <Text style={s.sub}>Material requisitions</Text>
      <Btn disabled={busy} onPress={() => void run(refresh)}>
        Refresh requisitions
      </Btn>
      {!!error && (
        <Text accessibilityRole="alert" style={s.notice}>
          {error}
        </Text>
      )}
      {!!notice && <Text style={s.label}>{notice}</Text>}
      {busy && <Text style={s.label}>Loading…</Text>}
      {register && (
        <>
          {state === "draft" ? (
            <>
              <Text style={s.sub}>
                {draft.replaces ? "Revised request" : "New request"}
              </Text>
              {register.packages.map((p) => (
                <Btn
                  key={p.id}
                  disabled={busy}
                  onPress={() => edit({ package: p.id })}
                >
                  {(draft.package === p.id
                    ? "Selected package · "
                    : "Use package · ") + p.name}
                </Btn>
              ))}
              <Input
                label="Required by (YYYY-MM-DD)"
                value={draft.requiredBy}
                change={(requiredBy) => edit({ requiredBy })}
              />
              <Input
                label="Reason for requisition"
                value={draft.purpose}
                change={(purpose) => edit({ purpose })}
              />
              <Input label="Find item" value={search} change={setSearch} />
              {outdated.length > 0 && (
                <>
                  <Text style={s.notice}>
                    Some selected materials changed or were retired. Remove
                    their old quantities and check the current specifications.
                  </Text>
                  <Btn
                    onPress={() =>
                      edit({
                        lines: draft.lines.filter((l) => !outdated.includes(l)),
                      })
                    }
                  >
                    Remove outdated quantities
                  </Btn>
                </>
              )}
              {register.materials
                .filter((m) =>
                  (m.code + " " + m.name)
                    .toLowerCase()
                    .includes(search.trim().toLowerCase()),
                )
                .map((m) => (
                  <View style={s.card} key={m.id}>
                    <Text style={s.text}>
                      {m.name} · Rev {m.revision}
                    </Text>
                    <Text style={s.label}>{m.specification}</Text>
                    <Input
                      label={"Quantity · " + m.code + " (" + m.unit + ")"}
                      value={
                        draft.lines.find(
                          (l) =>
                            l.material === m.id && l.revision === m.revision,
                        )?.quantity ?? ""
                      }
                      change={(v) => quantity(m.id, m.revision, v)}
                    />
                  </View>
                ))}
              <Btn disabled={busy} onPress={() => void run(queue)}>
                Queue requisition
              </Btn>
            </>
          ) : (
            <Text style={s.notice}>
              Requisition · {state}. Open Today to check synchronization.
            </Text>
          )}
          <Text style={s.sub}>Request history</Text>
          {!register.records.length && (
            <Text style={s.label}>
              {notice
                ? "Connect to view request history."
                : "No requisitions recorded."}
            </Text>
          )}
          {register.records.map((r) => (
            <View key={r.id} style={s.card}>
              <Text style={s.text}>
                MR-{r.number} · Revision {r.revision} · {r.status}
              </Text>
              <Text style={s.label}>
                {r.package} · {r.required_by}
              </Text>
              <Text style={s.text}>{r.purpose}</Text>
              {r.lines.map((l) => (
                <Text key={l.material} style={s.text}>
                  {l.code} · {l.quantity} {l.unit} · Rev {l.revision}
                  {!l.current ? " · Material changed" : ""}
                </Text>
              ))}
              <Text style={s.label}>
                {r.requester}
                {r.reviewer && " · Reviewed by " + r.reviewer}
              </Text>
              {!!r.reason && <Text style={s.text}>{r.reason}</Text>}
              {r.own &&
                r.status === "returned" &&
                !r.replaced &&
                state === "draft" &&
                !draft.replaces &&
                !draft.package &&
                !draft.purpose &&
                !draft.requiredBy &&
                !draft.lines.length && (
                  <Btn
                    onPress={() =>
                      edit({
                        operation: Crypto.randomUUID(),
                        replaces: r.id,
                        package: r.package_id,
                        purpose: r.purpose,
                        requiredBy: r.required_by,
                        lines: r.lines.map((l) => ({
                          material: l.material,
                          revision: l.revision,
                          quantity: l.quantity,
                        })),
                      })
                    }
                  >
                    Revise returned request
                  </Btn>
                )}
              {manager &&
                !r.own &&
                r.status === "submitted" &&
                (reviewId === r.id ? (
                  <>
                    <Input
                      label="Review reason"
                      value={reason}
                      change={setReason}
                    />
                    <Btn
                      disabled={busy || r.lines.some((l) => !l.current)}
                      onPress={() => void run(() => review(r.id, "approved"))}
                    >
                      Approve requisition
                    </Btn>
                    <Btn
                      disabled={busy || !reason.trim()}
                      onPress={() => void run(() => review(r.id, "returned"))}
                    >
                      Return for revision
                    </Btn>
                  </>
                ) : (
                  <Btn
                    onPress={() => {
                      setReviewId(r.id);
                      setReason("");
                    }}
                  >
                    Review requisition
                  </Btn>
                ))}
            </View>
          ))}
        </>
      )}
    </View>
  );
}
