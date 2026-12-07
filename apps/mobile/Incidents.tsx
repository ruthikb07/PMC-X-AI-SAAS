import { useEffect, useRef, useState } from "react";
import { Image, Text, View } from "react-native";
import { randomUUID } from "expo-crypto";
import type {
  IncidentCategory,
  IncidentRegister,
} from "../../packages/contracts/safety-incidents";
import { api, serviceUnavailable, type Session } from "./api";
import { Btn, Input, s } from "./field-ui";
import { captureFieldPhoto } from "./field-photo";
import { originalPhoto } from "./original-photo";
import { observedTime } from "./safety-draft";
import {
  incidentCategories,
  eligibleIncidentSources,
  fieldIncidentRegister,
  incidentPayload,
  type IncidentDraft,
} from "./incident-draft";
import { useFieldDraft } from "./use-field-draft";
import * as store from "./store";

type Props = {
  project: string;
  session: Session;
  save: (d: IncidentDraft, queue: boolean) => Promise<void>;
  cache: (key: string, data: IncidentRegister) => Promise<void>;
  onQueued: () => void;
  onDenied: () => Promise<void>;
};
const states = {
  reported: "Reported",
  assigned: "Investigator appointed",
  investigated: "Investigation submitted",
  returned: "Returned for investigation",
  reviewed: "Investigation reviewed",
};
export default function Incidents(props: Props) {
  const { project, session } = props,
    url = "/v1/projects/" + project + "/safety-incidents",
    key = project + ":incidents";
  const [data, setData] = useState<IncidentRegister | null>(null),
    [rows, setRows] = useState<store.Saved[]>([]),
    [fresh, setFresh] = useState(false),
    [cycle, refresh] = useState(0),
    [message, say] = useState(""),
    [image, setImage] = useState(""),
    [draft, edit] = useState<IncidentDraft | null>(null),
    [selected, select] = useState("");
  const callbacks = useRef(props),
    photoRequest = useRef(0);
  callbacks.current = props;
  useEffect(() => {
    let live = true;
    async function load() {
      setData(null);
      setFresh(false);
      say("Loading incidents…");
      const saved = (await store.drafts(session.owner)).filter(
        (r) => r.project === project && r.task.startsWith(store.incidentPrefix),
      );
      if (!live) return;
      setRows(saved);
      try {
        const { data: register } = await api<IncidentRegister>(url, session);
        if (!live) return;
        await callbacks.current.cache(key, fieldIncidentRegister(register));
        if (live) {
          setData(register);
          setFresh(true);
          say("Incident register updated");
        }
      } catch (e) {
        if (!live) return;
        if ([401, 403, 404].includes((e as { status: number }).status)) {
          await callbacks.current.onDenied();
          return;
        }
        if ((e as Error).message !== serviceUnavailable) throw e;
        const snapshot = await store.cached<IncidentRegister>(
          session.owner,
          key,
        );
        if (live) {
          setData(snapshot);
          say(
            snapshot
              ? "Offline · saved incidents"
              : "Connect once to load the project locations and work packages.",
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
  }, [session, project, url, key, cycle]);
  function back() {
    photoRequest.current++;
    setImage("");
    edit(null);
    select("");
    refresh((n) => n + 1);
  }
  const record = data?.incidents.find((r) => r.id === selected);
  if (draft && data)
    return (
      <IncidentEditor
        key={draft.operation}
        {...props}
        initial={draft}
        register={data}
        row={rows.find(
          (r) => r.task === store.incidentPrefix + draft.operation,
        )}
        fresh={fresh}
        back={back}
      />
    );
  if (record && data)
    return (
      <View style={s.card}>
        <Btn onPress={back}>Back to incidents</Btn>
        <Text style={s.sub}>
          {record.reference + " · " + incidentCategories[record.category]}
        </Text>
        <Text style={s.notice}>{states[record.status]}</Text>
        <Text style={s.text}>{record.account}</Text>
        <Text style={s.text}>{"Actual impact · " + record.actual_impact}</Text>
        <Text style={s.text}>
          {"Immediate response · " + record.immediate_action}
        </Text>
        <Text style={s.label}>
          {record.location + " · " + record.work_package}
        </Text>
        <Text style={s.label}>
          {record.reporter +
            " · " +
            observedTime(new Date(record.occurred_at), record.offset_minutes)}
        </Text>
        {record.related_hazard && (
          <Text style={s.text}>
            {"Prior observation · " + record.related_hazard}
          </Text>
        )}
        {record.investigator && (
          <Text style={s.text}>
            {"Investigator · " + record.investigator + " · " + record.due_on}
          </Text>
        )}
        {data.events
          .filter((e) => e.incident_id === record.id)
          .map((e) => (
            <View key={e.revision}>
              <Text style={s.label}>
                {"R" + e.revision + " · " + states[e.action] + " · " + e.author}
              </Text>
              {e.note && <Text style={s.text}>{e.note}</Text>}
              {e.findings && <Text style={s.text}>{e.findings}</Text>}
              {e.corrective_action && (
                <Text style={s.text}>
                  {"Corrective action · " + e.corrective_action}
                </Text>
              )}
              {e.document_name && (
                <Text style={s.label}>
                  {e.document_name + " · R" + e.document_revision}
                </Text>
              )}
            </View>
          ))}
        {fresh && record.photo_hash && !image && (
          <Btn
            onPress={async () => {
              const seq = ++photoRequest.current;
              try {
                const uri = await originalPhoto(
                  url + "/" + record.id + "/photo",
                  session,
                );
                if (seq === photoRequest.current) setImage(uri);
              } catch (e) {
                if (seq !== photoRequest.current) return;
                if ([401, 403, 404].includes((e as { status: number }).status))
                  back();
                else say((e as Error).message);
              }
            }}
          >
            View incident photograph
          </Btn>
        )}
        {!!image && (
          <Image
            source={{ uri: image }}
            resizeMode="contain"
            style={s.photo}
            accessibilityLabel="Original incident photograph"
          />
        )}
        <Text style={s.label}>{message}</Text>
      </View>
    );
  return (
    <View style={s.card}>
      <Text style={s.sub}>Incident reports</Text>
      <Text style={s.notice}>{message}</Text>
      <Btn onPress={back}>Refresh incidents</Btn>
      {rows.map((row) => {
        const d = JSON.parse(row.body) as IncidentDraft;
        return (
          <Btn key={row.task} disabled={!data} onPress={() => edit(d)}>
            {(d.reference || "Untitled incident") + " · " + row.state}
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
                reference: "",
                category: "",
                location: "",
                package: "",
                account: "",
                actualImpact: "",
                immediateAction: "",
                observedAt: observedTime(new Date()),
              })
            }
          >
            Report an incident
          </Btn>
          {(!data.locations.length || !data.packages.length) && (
            <Text style={s.notice}>
              Add a project location and work package first.
            </Text>
          )}
          {!data.incidents.length && (
            <Text style={s.text}>No incidents in your register.</Text>
          )}
          {data.incidents.map((r) => (
            <Btn key={r.id} onPress={() => select(r.id)}>
              {r.reference + " · " + states[r.status]}
            </Btn>
          ))}
        </>
      )}
    </View>
  );
}
function IncidentEditor({
  project,
  session,
  initial,
  register,
  row,
  fresh,
  save,
  onQueued,
  back,
}: Props & {
  initial: IncidentDraft;
  register: IncidentRegister;
  row?: store.Saved;
  fresh: boolean;
  back: () => void;
}) {
  const { d, latest, write, busy, locked, msg, edit, change, run } =
    useFieldDraft(initial, row, save);
  const [confirm, setConfirm] = useState(false);
  const sources = eligibleIncidentSources(register, d),
    source = sources.find((o) => o.id === d.observation);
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
        Back to incidents
      </Btn>
      {locked ? (
        <>
          <Text style={s.sub}>{d.reference}</Text>
          <Text style={s.text}>{d.account}</Text>
          <Text style={s.label}>{d.observedAt}</Text>
          {fresh && row?.state === "conflict" && (
            <>
              <Btn
                disabled={busy}
                onPress={() =>
                  void run(async () => {
                    await save({ ...d, operation: randomUUID() }, false);
                    back();
                  })
                }
              >
                Copy incident for correction
              </Btn>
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
                  ? "Confirm discard of incident"
                  : "Discard conflicting incident"}
              </Btn>
            </>
          )}
        </>
      ) : (
        <>
          <Input
            label="Incident reference"
            value={d.reference}
            change={(reference) => change({ reference })}
          />
          <Input
            label="What happened"
            multiline
            value={d.account}
            change={(account) => change({ account })}
          />
          <Input
            label="Actual impact"
            multiline
            value={d.actualImpact}
            change={(actualImpact) => change({ actualImpact })}
          />
          <Input
            label="Immediate response"
            multiline
            value={d.immediateAction}
            change={(immediateAction) => change({ immediateAction })}
          />
          <Input
            label="Occurrence time with UTC offset"
            value={d.observedAt}
            change={(observedAt) => change({ observedAt })}
          />
          <Text style={s.label}>
            {d.category
              ? incidentCategories[d.category]
              : "Choose incident category"}
          </Text>
          {(Object.keys(incidentCategories) as IncidentCategory[]).map(
            (category) => (
              <Btn
                key={category}
                disabled={busy}
                onPress={() => change({ category })}
              >
                {"Category " + incidentCategories[category]}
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
            {register.packages.find((p) => p.id === d.package)?.name ||
              "Choose work package"}
          </Text>
          {register.packages.map((p) => (
            <Btn
              key={p.id}
              disabled={busy}
              onPress={() => change({ package: p.id })}
            >
              {"Use package " + p.name}
            </Btn>
          ))}
          <Text style={s.label}>
            {source
              ? "Linked observation · " + source.hazard
              : d.observation
                ? "Linked observation unavailable"
                : "Related observation (optional)"}
          </Text>
          {sources.map((o) => (
            <Btn
              key={o.id}
              disabled={busy}
              onPress={() => change({ observation: o.id })}
            >
              {"Link observation · " + o.hazard}
            </Btn>
          ))}
          {!!d.observation && (
            <Btn
              disabled={busy}
              onPress={() => change({ observation: undefined })}
            >
              Remove observation link
            </Btn>
          )}
          <Btn
            disabled={busy}
            onPress={() =>
              void run(async () => {
                const photo = await captureFieldPhoto();
                if (photo) await edit({ photo });
              })
            }
          >
            {d.photo
              ? "Retake incident photograph"
              : "Capture incident photograph"}
          </Btn>
          {!!d.photo && (
            <Btn disabled={busy} onPress={() => change({ photo: undefined })}>
              Remove photograph
            </Btn>
          )}
        </>
      )}
      {!!d.photo && (
        <Image
          source={{ uri: "data:image/jpeg;base64," + d.photo }}
          resizeMode="contain"
          accessibilityLabel="Saved incident photograph"
          style={s.photo}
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
              await save(incidentPayload(latest.current, register), true);
              onQueued();
            })
          }
        >
          Queue incident report
        </Btn>
      )}
    </View>
  );
}
