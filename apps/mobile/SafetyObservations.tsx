import { useEffect, useRef, useState } from "react";
import { Image, Text, View } from "react-native";
import { randomUUID } from "expo-crypto";
import type { SafetyRegister } from "../../packages/contracts/safety-observations";
import { api, serviceUnavailable, type Session } from "./api";
import { Btn, Input, s } from "./field-ui";
import { captureFieldPhoto } from "./field-photo";
import { originalPhoto } from "./original-photo";
import {
  fieldSafetyRegister,
  observedTime,
  safetyPayload,
  type SafetyDraft,
} from "./safety-draft";
import * as store from "./store";

type Props = {
  session: Session;
  project: string;
  save: (draft: SafetyDraft, queue: boolean) => Promise<void>;
  cache: (key: string, data: SafetyRegister) => Promise<void>;
  onQueued: () => void;
  onDenied: () => Promise<void>;
};
const statusLabels = {
  reported: "Reported",
  assigned: "Assigned",
  responded: "Awaiting review",
  returned: "Returned",
  reviewed: "Follow-up reviewed",
};
export default function SafetyObservations(props: Props) {
  const { session, project } = props,
    url = "/v1/projects/" + project + "/safety-observations",
    cacheKey = project + ":safety";
  const [data, setData] = useState<SafetyRegister | null>(null),
    [rows, setRows] = useState<store.Saved[]>([]),
    [fresh, setFresh] = useState(false),
    [notice, say] = useState(""),
    [cycle, refresh] = useState(0),
    [draft, edit] = useState<SafetyDraft | null>(null),
    [selected, show] = useState(""),
    [photo, setPhoto] = useState("");
  const callbacks = useRef(props),
    photoRequest = useRef(0);
  callbacks.current = props;
  useEffect(() => {
    let live = true;
    async function load() {
      setData(null);
      setFresh(false);
      say("Loading safety observations…");
      const saved = (await store.drafts(session.owner)).filter(
        (r) => r.project === project && r.task.startsWith(store.safetyPrefix),
      );
      if (!live) return;
      setRows(saved);
      try {
        const { data: register } = await api<SafetyRegister>(url, session);
        if (!live) return;
        const snapshot = fieldSafetyRegister(register);
        await callbacks.current.cache(cacheKey, snapshot);
        if (live) {
          setData(register);
          setFresh(true);
          say("Observations refreshed");
        }
      } catch (e) {
        if (!live) return;
        if ([401, 403, 404].includes((e as { status: number }).status)) {
          await callbacks.current.onDenied();
          return;
        }
        if ((e as Error).message !== serviceUnavailable) throw e;
        const cached = await store.cached<SafetyRegister>(
          session.owner,
          cacheKey,
        );
        if (live) {
          setData(cached);
          say(
            cached
              ? "Offline · saved safety observations"
              : "Connect once to load your project locations and work packages.",
          );
        }
      }
    }
    load().catch((e) => {
      if (live) say(e.message);
    });
    return () => {
      live = false;
      photoRequest.current++;
    };
  }, [project, session, url, cacheKey, cycle]);
  function back() {
    photoRequest.current++;
    edit(null);
    show("");
    setPhoto("");
    refresh((n) => n + 1);
  }
  if (draft && data)
    return (
      <SafetyEditor
        key={draft.operation}
        {...props}
        register={data}
        initial={draft}
        fresh={fresh}
        row={rows.find((r) => r.task === store.safetyPrefix + draft.operation)}
        back={back}
      />
    );
  const record = data?.records.find((r) => r.id === selected);
  if (record && data)
    return (
      <View style={s.card}>
        <Btn onPress={back}>Back to safety observations</Btn>
        <Text style={s.sub}>{record.hazard}</Text>
        <Text style={s.notice}>
          {record.severity.toUpperCase() + " · " + statusLabels[record.status]}
        </Text>
        <Text style={s.text}>
          {record.location + " · " + record.work_package}
        </Text>
        <Text style={s.label}>
          {record.observer +
            " · " +
            observedTime(
              new Date(record.observed_at),
              record.observed_offset_minutes,
            )}
        </Text>
        <Text style={s.text}>
          {"Immediate action · " + record.immediate_action}
        </Text>
        {record.owner && (
          <Text style={s.text}>
            {"Response owner · " + record.owner + " · " + record.due_on}
          </Text>
        )}
        {data.events
          .filter((e) => e.observation_id === record.id)
          .map((e) => (
            <View key={e.revision}>
              <Text style={s.label}>
                {"R" +
                  e.revision +
                  " · " +
                  statusLabels[e.action] +
                  " · " +
                  e.author}
              </Text>
              <Text style={s.text}>{e.note}</Text>
              {e.document_name && (
                <Text style={s.text}>
                  {e.document_name + " · R" + e.document_revision}
                </Text>
              )}
            </View>
          ))}
        {fresh && record.photo_hash && !photo && (
          <Btn
            onPress={async () => {
              const request = ++photoRequest.current;
              try {
                const uri = await originalPhoto(
                  url + "/" + record.id + "/photo",
                  session,
                );
                if (request === photoRequest.current) setPhoto(uri);
              } catch (e) {
                if (request !== photoRequest.current) return;
                if ([401, 403, 404].includes((e as { status: number }).status))
                  back();
                else say((e as Error).message);
              }
            }}
          >
            View hazard photograph
          </Btn>
        )}
        {!!photo && (
          <Image
            source={{ uri: photo }}
            resizeMode="contain"
            accessibilityLabel="Original hazard photograph"
            style={s.photo}
          />
        )}
        <Text style={s.label}>{notice}</Text>
      </View>
    );
  return (
    <View style={s.card}>
      <Text style={s.sub}>Safety observations</Text>
      <Text style={s.notice}>{notice}</Text>
      <Btn onPress={back}>Refresh observations</Btn>
      {rows.map((row) => {
        const d = JSON.parse(row.body) as SafetyDraft;
        return (
          <Btn key={row.task} disabled={!data} onPress={() => edit(d)}>
            {(d.hazard || "Untitled observation") + " · " + row.state}
          </Btn>
        );
      })}
      {data && (
        <>
          <Btn
            disabled={!data.locations.length || !data.packages.length}
            onPress={() =>
              edit({
                operation: randomUUID(),
                observedAt: observedTime(new Date()),
                hazard: "",
                severity: "",
                immediateAction: "",
                location: "",
                package: "",
              })
            }
          >
            Report a hazard
          </Btn>
          {(!data.locations.length || !data.packages.length) && (
            <Text style={s.notice}>
              Add a location and work package in Project setup.
            </Text>
          )}
          {!data.records.length && (
            <Text style={s.text}>No safety observations in your register.</Text>
          )}
          {data.records.map((r) => (
            <Btn key={r.id} onPress={() => show(r.id)}>
              {r.hazard + " · " + statusLabels[r.status]}
            </Btn>
          ))}
        </>
      )}
    </View>
  );
}

function SafetyEditor({
  session,
  project,
  initial,
  register,
  row,
  fresh,
  save,
  onQueued,
  back,
}: Props & {
  initial: SafetyDraft;
  register: SafetyRegister;
  row?: store.Saved;
  fresh: boolean;
  back: () => void;
}) {
  const [d, setDraft] = useState(initial),
    latest = useRef(initial),
    write = useRef(Promise.resolve()),
    working = useRef(false);
  const [busy, setBusy] = useState(false),
    [confirm, setConfirm] = useState(false),
    [msg, say] = useState(row?.message || (row ? "Draft saved on device" : ""));
  const locked = !!row && row.state !== "draft";
  async function edit(patch: Partial<SafetyDraft>) {
    const next = { ...latest.current, ...patch };
    latest.current = next;
    setDraft(next);
    say("Saving draft…");
    write.current = save(next, false);
    await write.current;
    if (latest.current === next) say("Draft saved on device");
  }
  function change(patch: Partial<SafetyDraft>) {
    if (!working.current && !locked)
      void edit(patch).catch((e) => say(e.message));
  }
  async function run(fn: () => Promise<void>) {
    if (working.current) return;
    working.current = true;
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      say((e as Error).message);
    } finally {
      working.current = false;
      setBusy(false);
    }
  }
  return (
    <View style={s.card}>
      <Btn
        disabled={busy}
        onPress={() =>
          void run(async () => {
            await write.current;
            back();
          })
        }
      >
        Back to safety observations
      </Btn>
      {locked ? (
        <>
          <Text style={s.sub}>{d.hazard}</Text>
          <Text style={s.text}>{d.immediateAction}</Text>
          <Text style={s.label}>{d.severity + " · " + d.observedAt}</Text>
          {fresh && row.state === "conflict" && (
            <Btn
              disabled={busy}
              onPress={() =>
                void run(async () => {
                  if (!confirm) {
                    setConfirm(true);
                    return;
                  }
                  await store.discardObservation(
                    session.owner,
                    project,
                    row.task,
                    d.operation,
                    "conflict",
                  );
                  back();
                })
              }
            >
              {confirm
                ? "Confirm discard of safety draft"
                : "Discard conflicting observation"}
            </Btn>
          )}
        </>
      ) : (
        <>
          <Input
            label="Observed hazard"
            multiline
            value={d.hazard}
            change={(hazard) => change({ hazard })}
          />
          <Input
            label="Immediate action taken"
            multiline
            value={d.immediateAction}
            change={(immediateAction) => change({ immediateAction })}
          />
          <Input
            label="Observed time with UTC offset"
            value={d.observedAt}
            change={(observedAt) => change({ observedAt })}
          />
          <Text style={s.label}>{d.severity || "Choose severity"}</Text>
          {(["low", "moderate", "high", "critical"] as const).map(
            (severity) => (
              <Btn
                key={severity}
                disabled={busy}
                onPress={() => change({ severity })}
              >
                {"Severity " + severity}
              </Btn>
            ),
          )}
          <Text style={s.label}>
            {register.locations.find((l) => l.id === d.location)?.name ||
              "Choose location"}
          </Text>
          {register.locations.map((l) => (
            <Btn
              key={l.id}
              disabled={busy}
              onPress={() => change({ location: l.id })}
            >
              {"Use location " + l.name}
            </Btn>
          ))}
          <Text style={s.label}>
            {register.packages.find((k) => k.id === d.package)?.name ||
              "Choose work package"}
          </Text>
          {register.packages.map((k) => (
            <Btn
              key={k.id}
              disabled={busy}
              onPress={() => change({ package: k.id })}
            >
              {"Use package " + k.name}
            </Btn>
          ))}
          <Btn
            disabled={busy}
            onPress={() =>
              void run(async () => {
                const photo = await captureFieldPhoto();
                if (photo) await edit({ photo });
              })
            }
          >
            {d.photo ? "Retake hazard photograph" : "Capture hazard photograph"}
          </Btn>
          {d.photo && (
            <Btn disabled={busy} onPress={() => change({ photo: undefined })}>
              Remove photograph
            </Btn>
          )}
        </>
      )}
      {!!d.photo && (
        <Image
          source={{ uri: "data:image/jpeg;base64," + d.photo }}
          accessibilityLabel="Saved hazard photograph"
          style={s.photo}
          resizeMode="contain"
        />
      )}
      <Text style={s.notice} accessibilityLiveRegion="polite">
        {msg}
      </Text>
      {!locked && (
        <Btn
          disabled={busy}
          onPress={() =>
            void run(async () => {
              await write.current;
              await save(safetyPayload(latest.current), true);
              onQueued();
            })
          }
        >
          Queue safety observation
        </Btn>
      )}
    </View>
  );
}
