import { useEffect, useRef, useState } from "react";
import { Image, Text, View } from "react-native";
import { randomUUID } from "expo-crypto";
import {
  defectInput,
  type DefectInput,
  type DefectRegister,
} from "../../packages/contracts/defects";
import { fieldDay } from "../../packages/contracts/field-day";
import { api, serviceUnavailable, type Session } from "./api";
import { Btn, Input, s } from "./field-ui";
import { captureFieldPhoto } from "./field-photo";
import { originalPhoto } from "./original-photo";
import * as store from "./store";

export type DefectDraft = Omit<DefectInput, "severity"> & {
  severity: DefectInput["severity"] | "";
};
type Props = {
  project: string;
  session: Session;
  save: (d: DefectDraft, queue: boolean) => Promise<void>;
  cache: (key: string, d: DefectRegister) => Promise<void>;
  onDenied: () => Promise<void>;
  onQueued: () => void;
};
export default function Defects(props: Props) {
  const { project, session } = props,
    url = "/v1/projects/" + project + "/defects",
    key = project + ":defects";
  const callbacks = useRef(props);
  const photoRequest = useRef(0);
  callbacks.current = props;
  const [register, setRegister] = useState<DefectRegister | null>(null),
    [rows, setRows] = useState<store.Saved[]>([]),
    [cycle, reload] = useState(0),
    [fresh, setFresh] = useState(false),
    [message, notice] = useState("");
  const [draft, setDraft] = useState<DefectDraft | null>(null),
    [recordId, select] = useState(""),
    [photo, setPhoto] = useState("");
  useEffect(() => {
    let live = true;
    async function load() {
      setRegister(null);
      setFresh(false);
      notice("Loading field defects…");
      const local = (await store.drafts(session.owner)).filter(
        (r) => r.project === project && r.task.startsWith(store.defectPrefix),
      );
      if (!live) return;
      setRows(local);
      try {
        const { data } = await api<DefectRegister>(url, session);
        if (!live) return;
        await callbacks.current.cache(key, {
          ...data,
          manager: false,
          records: data.records.filter((r) => r.own),
        });
        if (live) {
          setRegister(data);
          setFresh(true);
          notice("Defect register updated");
        }
      } catch (e) {
        if (!live) return;
        if ([401, 403, 404].includes((e as { status?: number }).status ?? 0)) {
          await callbacks.current.onDenied();
          return;
        }
        if ((e as Error).message !== serviceUnavailable) throw e;
        const snapshot = await store.cached<DefectRegister>(session.owner, key);
        if (live) {
          setRegister(snapshot);
          notice(
            snapshot
              ? "Offline · saved defect register"
              : "Connect once to load locations and work packages.",
          );
        }
      }
    }
    load().catch((e) => {
      if (live) notice(e.message);
    });
    return () => {
      live = false;
    };
  }, [key, project, session, url, cycle]);
  function back() {
    photoRequest.current++;
    setDraft(null);
    select("");
    setPhoto("");
    reload((n) => n + 1);
  }
  const row = rows.find(
    (r) => r.task === store.defectPrefix + draft?.operation,
  );
  const record = register?.records.find((r) => r.id === recordId);
  if (draft && register)
    return (
      <DefectEditor
        key={draft.operation}
        initial={draft}
        register={register}
        row={row}
        back={back}
        fresh={fresh}
        {...props}
      />
    );
  if (record)
    return (
      <View style={s.card}>
        <Btn onPress={back}>Back to defects</Btn>
        <Text style={s.sub}>{record.title}</Text>
        <Text style={s.text}>
          {record.severity +
            " · " +
            record.location +
            " · " +
            record.work_package}
        </Text>
        <Text style={s.text}>{record.description}</Text>
        <Text style={s.label}>
          {record.observed_on + " · " + record.observer}
        </Text>
        <Text style={s.text}>
          {record.case_reference
            ? record.case_reference +
              " · " +
              record.case_status +
              " · " +
              record.responsible_name +
              " · " +
              record.current_due
            : "Awaiting assignment"}
        </Text>
        {fresh && !photo && (
          <Btn
            onPress={async () => {
              const request = ++photoRequest.current;
              try {
                const image = await originalPhoto(
                  url + "/" + record.id + "/photo",
                  session,
                );
                if (request === photoRequest.current) setPhoto(image);
              } catch (e) {
                if (request !== photoRequest.current) return;
                if (
                  [401, 403, 404].includes(
                    (e as { status?: number }).status ?? 0,
                  )
                )
                  await props.onDenied();
                else notice((e as Error).message);
              }
            }}
          >
            View original photograph
          </Btn>
        )}
        {!!photo && (
          <Image
            source={{ uri: photo }}
            style={s.photo}
            resizeMode="contain"
            accessibilityLabel="Original defect photograph"
          />
        )}
        <Text style={s.label}>{message}</Text>
      </View>
    );
  return (
    <View style={s.card}>
      <Text style={s.sub}>Field defects</Text>
      <Text style={s.notice}>{message}</Text>
      <Btn onPress={back}>Refresh defects</Btn>
      {rows.map((r) => {
        const d = JSON.parse(r.body) as DefectDraft;
        return (
          <Btn key={r.task} disabled={!register} onPress={() => setDraft(d)}>
            {(d.title || "Untitled defect") + " · " + r.state}
          </Btn>
        );
      })}
      {register && (
        <>
          <Btn
            disabled={!register.locations.length || !register.packages.length}
            onPress={() =>
              setDraft({
                operation: randomUUID(),
                ...fieldDay(),
                title: "",
                description: "",
                photo: "",
                location: "",
                package: "",
                severity: "",
              })
            }
          >
            Report a defect
          </Btn>
          {(!register.locations.length || !register.packages.length) && (
            <Text style={s.notice}>
              A project location and work package are required.
            </Text>
          )}
          {!register.records.length && (
            <Text style={s.text}>No reported defects in this register.</Text>
          )}
          {register.records.map((r) => (
            <Btn
              key={r.id}
              onPress={() => {
                setPhoto("");
                select(r.id);
              }}
            >
              {r.title + " · " + (r.case_status ?? "awaiting assignment")}
            </Btn>
          ))}
        </>
      )}
    </View>
  );
}
function DefectEditor({
  initial,
  register,
  row,
  back,
  save,
  onQueued,
  session,
  project,
  fresh,
}: Props & {
  initial: DefectDraft;
  register: DefectRegister;
  row?: store.Saved;
  back: () => void;
  fresh: boolean;
}) {
  const [d, setDraft] = useState(initial),
    latest = useRef(initial),
    lastWrite = useRef(Promise.resolve()),
    [message, notice] = useState(
      row?.message || (row ? "Draft saved on device" : ""),
    ),
    [busy, setBusy] = useState(false),
    [confirm, setConfirm] = useState(false);
  const locked = !!row && row.state !== "draft",
    working = useRef(false);
  async function edit(patch: Partial<DefectDraft>) {
    const next = { ...latest.current, ...patch };
    latest.current = next;
    setDraft(next);
    notice("Saving draft…");
    lastWrite.current = save(next, false);
    await lastWrite.current;
    if (latest.current === next) notice("Draft saved on device");
  }
  function change(patch: Partial<DefectDraft>) {
    if (!working.current && !locked)
      void edit(patch).catch((e) => notice(e.message));
  }
  async function run(fn: () => Promise<void>) {
    if (working.current) return;
    working.current = true;
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      notice((e as Error).message);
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
            await lastWrite.current;
            back();
          })
        }
      >
        Back to defects
      </Btn>
      {locked ? (
        <>
          <Text style={s.sub}>{d.title}</Text>
          <Text style={s.text}>{d.description}</Text>
          <Text style={s.label}>
            {d.severity +
              " · " +
              d.day +
              " · " +
              (register.locations.find((l) => l.id === d.location)?.name ??
                d.location) +
              " · " +
              (register.packages.find((k) => k.id === d.package)?.name ??
                d.package)}
          </Text>
          {fresh && row.state === "conflict" && (
            <Btn
              disabled={busy}
              onPress={() => {
                if (!confirm) {
                  setConfirm(true);
                  return;
                }
                void run(async () => {
                  await store.discardObservation(
                    session.owner,
                    project,
                    row.task,
                    d.operation,
                    "conflict",
                  );
                  back();
                });
              }}
            >
              {confirm
                ? "Confirm discard of local defect"
                : "Discard conflicting defect"}
            </Btn>
          )}
        </>
      ) : (
        <>
          <Input
            label="Defect title"
            value={d.title}
            change={(title) => change({ title })}
          />
          <Input
            label="Observed condition"
            value={d.description}
            change={(description) => change({ description })}
          />
          <Input
            label="Observation date"
            value={d.day}
            change={(day) => change({ day })}
          />
          <Text style={s.label}>{d.severity || "Choose severity"}</Text>
          {(["minor", "major", "critical"] as const).map((severity) => (
            <Btn
              key={severity}
              disabled={busy}
              onPress={() => change({ severity })}
            >
              {"Severity " + severity}
            </Btn>
          ))}
          <Text style={s.label}>
            {register.locations.find((l) => l.id === d.location)?.name ??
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
            {register.packages.find((k) => k.id === d.package)?.name ??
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
            {d.photo ? "Retake defect photograph" : "Capture defect photograph"}
          </Btn>
        </>
      )}
      {!!d.photo && (
        <Image
          accessibilityLabel="Saved defect photograph"
          source={{ uri: "data:image/jpeg;base64," + d.photo }}
          style={s.photo}
          resizeMode="contain"
        />
      )}
      <Text style={s.notice} accessibilityLiveRegion="polite">
        {message}
      </Text>
      {!locked && (
        <Btn
          disabled={busy}
          onPress={() =>
            void run(async () => {
              const input = defectInput.safeParse(latest.current);
              if (!input.success)
                throw Error(
                  "Enter the title, condition, date, severity, location, work package and photograph.",
                );
              if (
                input.data.day >
                fieldDay(new Date(), input.data.offsetMinutes).day
              )
                throw Error("Observation date is in the future.");
              await save(input.data, true);
              onQueued();
            })
          }
        >
          Queue defect
        </Btn>
      )}
    </View>
  );
}
