import { useCallback, useEffect, useRef, useState } from "react";
import { AppState, Image, Text, View } from "react-native";
import NetInfo from "@react-native-community/netinfo";
import { randomUUID } from "expo-crypto";
import type {
  PermitAction,
  PermitRegister,
} from "../../packages/contracts/work-permits";
import { api, type Session } from "./api";
import { originalPhoto } from "./original-photo";
import { Btn, Input, s } from "./field-ui";
import {
  permitActions,
  permitStatuses,
} from "../../packages/contracts/permit-labels";

type FieldAction = Extract<
  PermitAction,
  "acknowledged" | "suspended" | "closed" | "withdrawn"
>;
const fieldActions = new Set<PermitAction>([
  "acknowledged",
  "suspended",
  "closed",
  "withdrawn",
]);
type Pending = {
  id: string;
  revision: number;
  action: FieldAction;
  operation: string;
  note: string;
};
type Props = {
  project: string;
  session: Session;
  onDenied: () => Promise<void>;
  onConnected: () => void;
};
export default function WorkPermits({
  project,
  session,
  onDenied,
  onConnected,
}: Props) {
  const url = "/v1/projects/" + project + "/work-permits";
  const [data, setData] = useState<PermitRegister | null>(null),
    [selected, select] = useState(""),
    [message, say] = useState("Checking the permit register…");
  const [pending, edit] = useState<Pending | null>(null),
    [busy, setBusy] = useState(false),
    [image, setImage] = useState("");
  const current = useRef(0),
    photoRequest = useRef(0),
    check = useRef<AbortController | null>(null),
    saving = useRef(false),
    active = useRef(false),
    callbacks = useRef({ onDenied, onConnected });
  callbacks.current = { onDenied, onConnected };
  const hide = useCallback(() => {
    current.current++;
    photoRequest.current++;
    check.current?.abort();
    setData(null);
    setImage("");
  }, []);
  const refresh = useCallback(async () => {
    if (!active.current) return;
    const n = ++current.current;
    check.current?.abort();
    const controller = new AbortController();
    check.current = controller;
    const timer = setTimeout(() => controller.abort(), 8000);
    try {
      const { data: result } = await api<PermitRegister>(
        url,
        session,
        undefined,
        controller.signal,
      );
      if (current.current !== n) return;
      callbacks.current.onConnected();
      setData(result);
      say("");
      edit((prev) => {
        if (!prev) return null;
        const w = result.permits.find((r) => r.id === prev.id);
        return w?.revision === prev.revision && w.actions.includes(prev.action)
          ? prev
          : null;
      });
    } catch (error) {
      if (current.current !== n) return;
      hide();
      say("Live permit status unavailable. Reconnect and refresh.");
      if ([401, 403, 404].includes((error as { status: number }).status))
        await callbacks.current.onDenied();
    } finally {
      clearTimeout(timer);
    }
  }, [session, url, hide]);
  useEffect(() => {
    active.current = true;
    let foreground = AppState.currentState === "active",
      connected = true;
    const step = () => {
      if (foreground && connected) void refresh();
    };
    const connection = NetInfo.addEventListener((n) => {
      connected = n.isConnected !== false;
      if (!connected) {
        hide();
        say("Live permit status unavailable. Reconnect and refresh.");
      } else step();
    });
    const app = AppState.addEventListener("change", (state) => {
      foreground = state === "active";
      if (foreground) step();
      else hide();
    });
    step();
    const timer = setInterval(step, 12000);
    return () => {
      active.current = false;
      clearInterval(timer);
      connection();
      app.remove();
      current.current++;
      photoRequest.current++;
      check.current?.abort();
    };
  }, [refresh, hide]);
  useEffect(() => {
    if (!data) return;
    // Refresh at the next server-recorded boundary, including while the screen is open.
    const checked = Date.parse(data.asOf),
      remaining = data.permits
        .flatMap((w) => [
          Date.parse(w.valid_from) - checked,
          Date.parse(w.valid_until) - checked,
        ])
        .filter((n) => n > 0 && n <= 12000);
    if (!remaining.length) return;
    const timer = setTimeout(
      () => {
        hide();
        void refresh();
      },
      Math.min(...remaining),
    );
    return () => clearTimeout(timer);
  }, [data, refresh, hide]);
  const record = data?.permits.find((r) => r.id === selected);
  function choose(id: string) {
    select(id);
    edit(null);
    setImage("");
    photoRequest.current++;
  }
  async function showEvidence(path: string) {
    const n = ++photoRequest.current;
    try {
      const img = await originalPhoto(path, session);
      if (n === photoRequest.current) setImage(img);
    } catch {
      if (n === photoRequest.current) {
        setImage("");
        say("Evidence unavailable. Refresh the register.");
        void refresh();
      }
    }
  }
  async function submit() {
    if (!pending || !pending.note.trim() || saving.current) return;
    saving.current = true;
    setBusy(true);
    try {
      await api(url + "/" + pending.id + "/decisions", session, {
        action: pending.action,
        expectedRevision: pending.revision,
        finding: pending.note.trim(),
        operation: pending.operation,
      });
      edit(null);
      await refresh();
    } catch (err) {
      await refresh();
      say((err as Error).message);
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }
  return (
    <View style={s.card}>
      <Btn onPress={() => void refresh()} disabled={busy}>
        Refresh permits
      </Btn>
      {!!message && (
        <Text accessibilityLiveRegion="polite" style={s.text}>
          {message}
        </Text>
      )}
      {data && (
        <Text style={s.label}>
          {"Server status at " + new Date(data.asOf).toLocaleString()}
        </Text>
      )}
      {record && data ? (
        <>
          <Btn disabled={busy} onPress={() => choose("")}>
            Back to permits
          </Btn>
          <Text style={s.sub}>
            {record.reference + " · " + permitStatuses[record.status]}
          </Text>
          <Text style={s.text}>{record.work}</Text>
          <Text style={s.text}>
            {record.location + " · " + record.work_package}
          </Text>
          <Text style={s.text}>{"Holder · " + record.holder}</Text>
          <Text style={s.text}>
            {"Window · " +
              new Date(record.valid_from).toLocaleString() +
              " – " +
              new Date(record.valid_until).toLocaleString()}
          </Text>
          <Text style={s.text}>{"Hazards · " + record.hazards}</Text>
          <Text style={s.text}>{"Controls · " + record.controls}</Text>
          {record.document_id ? (
            <Btn
              onPress={() =>
                void showEvidence(
                  "/v1/projects/" +
                    project +
                    "/documents/" +
                    record.document_id +
                    "/" +
                    record.document_revision,
                )
              }
            >
              {"Request evidence · " +
                record.document_name +
                " R" +
                record.document_revision}
            </Btn>
          ) : (
            <Text style={s.text}>Request evidence restricted</Text>
          )}
          {data.decisions
            .filter((d) => d.permit_id === record.id)
            .map((d) => (
              <View key={d.revision}>
                <Text style={s.text}>
                  {"R" + d.revision + " · " + d.action + " · " + d.author}
                </Text>
                <Text style={s.text}>{d.finding}</Text>
                {d.document_id && (
                  <Btn
                    onPress={() =>
                      void showEvidence(
                        "/v1/projects/" +
                          project +
                          "/documents/" +
                          d.document_id +
                          "/" +
                          d.document_revision,
                      )
                    }
                  >
                    {"Decision evidence · " +
                      d.document_name +
                      " R" +
                      d.document_revision}
                  </Btn>
                )}
              </View>
            ))}
          {!!image && (
            <Image
              accessibilityLabel="Pinned permit evidence"
              source={{ uri: image }}
              resizeMode="contain"
              style={{ height: 220 }}
            />
          )}
          {pending ? (
            <>
              <Input
                label="Permit decision note"
                value={pending.note}
                change={(note) =>
                  edit({ ...pending, note, operation: randomUUID() })
                }
                multiline
              />
              <Btn
                tone={pending.action === "acknowledged" ? "approve" : "glass"}
                disabled={busy || !pending.note.trim()}
                onPress={() => void submit()}
              >
                {"Confirm · " + permitActions[pending.action]}
              </Btn>
              <Btn disabled={busy} onPress={() => edit(null)}>
                Cancel decision
              </Btn>
            </>
          ) : (
            record.actions
              .filter((a) => fieldActions.has(a))
              .map((action) => (
                <Btn
                  key={action}
                  onPress={() =>
                    edit({
                      id: record.id,
                      revision: record.revision,
                      action: action as FieldAction,
                      operation: randomUUID(),
                      note: "",
                    })
                  }
                >
                  {permitActions[action]}
                </Btn>
              ))
          )}
        </>
      ) : data ? (
        <>
          {data.permits.length === 0 && (
            <Text style={s.text}>No permits are visible in this project.</Text>
          )}
          {data.permits.map((w) => (
            <Btn key={w.id} onPress={() => choose(w.id)}>
              {w.reference + " · " + permitStatuses[w.status]}
            </Btn>
          ))}
        </>
      ) : null}
    </View>
  );
}
