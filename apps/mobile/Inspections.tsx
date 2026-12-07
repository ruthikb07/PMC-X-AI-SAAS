import { useEffect, useRef, useState } from "react";
import { Text, View, Image } from "react-native";
import * as Crypto from "expo-crypto";
import { originalPhoto } from "./original-photo";
import type {
  Checklist,
  InspectionRegister,
  InspectionRecord,
} from "../../packages/contracts/inspections";
import {
  inspectionPayload,
  newObservation,
  staleObservation,
  type InspectionDraft,
} from "./inspection-draft";
import { api, serviceUnavailable, type Session } from "./api";
import { Btn, Input, s } from "./field-ui";
import { captureFieldPhoto } from "./field-photo";
import * as store from "./store";

type Props = {
  session: Session;
  project: string;
  save: (draft: InspectionDraft, queue: boolean) => Promise<void>;
  cache: (key: string, data: InspectionRegister) => Promise<void>;
  onQueued: () => void;
  onDenied: () => Promise<void>;
};
const outcomes = {
  pass: "Passed",
  fail: "Failed",
  na: "Not applicable",
} as const;
function today() {
  const d = new Date();
  return [
    d.getFullYear(),
    String(d.getMonth() + 1).padStart(2, "0"),
    String(d.getDate()).padStart(2, "0"),
  ].join("-");
}
export default function Inspections(props: Props) {
  const { session, project } = props,
    url = "/v1/projects/" + project + "/inspections",
    key = project + ":inspections";
  const callbacks = useRef(props);
  callbacks.current = props;
  const [cycle, refresh] = useState(0),
    [register, setRegister] = useState<InspectionRegister | null>(null),
    [fresh, setFresh] = useState(false),
    [message, notice] = useState("");
  const [rows, setRows] = useState<store.Saved[]>([]),
    [editor, setEditor] = useState<InspectionDraft | null>(null),
    [selected, select] = useState("");
  useEffect(() => {
    let live = true;
    async function load() {
      setFresh(false);
      setRegister(null);
      notice("Loading inspections…");
      const local = (await store.drafts(session.owner)).filter(
        (r) =>
          r.project === project && r.task.startsWith(store.inspectionPrefix),
      );
      if (!live) return;
      setRows(local);
      try {
        const { data } = await api<InspectionRegister>(url, session);
        if (!live) return;
        await callbacks.current.cache(key, {
          ...data,
          manager: false,
          appointments: (data.appointments ?? []).filter(
            (a) => a.assigned_to_me,
          ),
          records: data.records.filter((r) => r.own),
        });
        if (live) {
          setRegister(data);
          setFresh(true);
          notice("Inspection register updated");
        }
      } catch (e) {
        if (!live) return;
        if ([401, 403, 404].includes((e as { status?: number }).status ?? 0)) {
          await callbacks.current.onDenied();
          return;
        }
        if ((e as Error).message !== serviceUnavailable) throw e;
        const data = await store.cached<InspectionRegister>(session.owner, key);
        if (live) {
          setRegister(data);
          notice(
            data
              ? "Offline · saved inspection register"
              : "Connect once to load the project checklists.",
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
  }, [key, url, session, cycle, project]);
  const reload = () => {
    setEditor(null);
    select("");
    refresh((n) => n + 1);
  };
  const open = (t: Checklist, r?: InspectionRecord) => {
    select("");
    setEditor(newObservation(t, Crypto.randomUUID(), today(), r));
  };
  const record = register?.records.find((r) => r.id === selected);
  if (editor && register)
    return (
      <InspectionEditor
        key={editor.operation}
        initial={editor}
        row={rows.find(
          (r) => r.task === store.inspectionPrefix + editor.operation,
        )}
        register={register}
        fresh={fresh}
        {...props}
        back={reload}
      />
    );
  if (record && register)
    return (
      <Observed
        key={record.id}
        row={record}
        url={url}
        session={session}
        fresh={fresh}
        manager={register.manager}
        openRelated={select}
        back={reload}
        onDenied={props.onDenied}
        reinspect={() =>
          open(
            {
              code: record.code,
              revision: record.template_revision,
              name: record.name,
              items: record.items,
            },
            record,
          )
        }
      />
    );
  return (
    <View style={s.card}>
      <Text style={s.sub}>Quality inspections</Text>
      <Text style={s.label}>{message}</Text>
      <Btn onPress={reload}>Refresh inspections</Btn>
      {rows.length > 0 && <Text style={s.sub}>Saved on device</Text>}
      {rows.map((row) => {
        const d = JSON.parse(row.body) as InspectionDraft;
        return (
          <Btn key={row.task} disabled={!register} onPress={() => setEditor(d)}>
            {(d.area || d.checklist.name) + " · " + row.state}
          </Btn>
        );
      })}
      {register && (
        <>
          <Text style={s.sub}>Issued checklists</Text>
          {!register.templates.length && (
            <Text style={s.text}>No checklist has been issued.</Text>
          )}
          {!register.packages.length && (
            <Text style={s.notice}>A work package is required.</Text>
          )}
          {register.templates.map((t) => (
            <Btn
              key={t.code}
              disabled={!register.packages.length}
              onPress={() => open(t)}
            >
              {"Inspect " + t.name + " · R" + t.revision}
            </Btn>
          ))}
          {(register.appointments ?? [])
            .filter((a) => a.assigned_to_me)
            .map((a) => (
              <View key={a.id} style={s.card}>
                <Text style={s.sub}>{"Final inspection " + a.reference}</Text>
                <Text style={s.text}>
                  {a.work_package + " · " + a.area + " · Due " + a.due_on}
                </Text>
                <Text style={s.text}>{a.instruction}</Text>
                <Text style={s.label}>
                  {a.cancellation ??
                    a.review_reason ??
                    a.status.replace("_", " ")}
                </Text>
                {a.status === "scheduled" && (
                  <Btn
                    onPress={() => {
                      select("");
                      setEditor({
                        ...newObservation(
                          {
                            code: a.code,
                            revision: a.template_revision,
                            name: a.template_name,
                            items: a.items,
                          },
                          Crypto.randomUUID(),
                          today(),
                        ),
                        finalAppointment: a.id,
                        package: a.package_id,
                        area: a.area,
                      });
                    }}
                  >
                    {"Inspect appointment " + a.reference}
                  </Btn>
                )}
                {a.inspection_id && (
                  <Btn onPress={() => select(a.inspection_id!)}>
                    {"Open observation " + a.reference}
                  </Btn>
                )}
              </View>
            ))}
          <Text style={s.sub}>
            {fresh ? "Field observations" : "Your saved observations"}
          </Text>
          {!register.records.length && (
            <Text style={s.text}>No observations to display.</Text>
          )}
          {register.records.map((r) => (
            <Btn key={r.id} onPress={() => select(r.id)}>
              {r.area +
                " · " +
                (r.decision ?? "awaiting review") +
                " · " +
                r.work_date}
            </Btn>
          ))}
        </>
      )}
    </View>
  );
}
function InspectionEditor({
  initial,
  row,
  register,
  fresh,
  back,
  project,
  session,
  save,
  onQueued,
}: Props & {
  initial: InspectionDraft;
  row?: store.Saved;
  register: InspectionRegister;
  fresh: boolean;
  back: () => void;
}) {
  const [draft, setDraft] = useState(initial),
    latest = useRef(initial),
    lastWrite = useRef(Promise.resolve()),
    live = useRef(true),
    working = useRef(false);
  const [notice, message] = useState(
      row?.message || (row ? "Draft saved on device" : ""),
    ),
    [busy, setBusy] = useState(false),
    [confirm, setConfirm] = useState(false);
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);
  const stale = staleObservation(draft, register),
    locked = stale || row?.state === "queued" || row?.state === "conflict";
  const set = (patch: Partial<InspectionDraft>) => {
    const next = { ...latest.current, ...patch };
    latest.current = next;
    setDraft(next);
    message("Saving draft…");
    const write = save(next, false)
      .then(() => {
        if (live.current && latest.current === next)
          message("Draft saved on device");
      })
      .catch((e) => {
        if (live.current) message(e.message);
        throw e;
      });
    lastWrite.current = write;
    return write;
  };
  const edit = (patch: Partial<InspectionDraft>) => {
    if (!working.current && !locked) void set(patch).catch(() => {});
  };
  function answer(
    i: number,
    patch: Partial<InspectionDraft["answers"][number]>,
  ) {
    edit({
      answers: latest.current.answers.map((a, j) =>
        i === j ? { ...a, ...patch } : a,
      ),
    });
  }
  async function act(fn: () => Promise<void>) {
    if (working.current) return;
    working.current = true;
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      if (live.current) message((e as Error).message);
    } finally {
      working.current = false;
      if (live.current) setBusy(false);
    }
  }
  const current = register.templates.find(
    (t) => t.code === draft.checklist.code,
  );
  return (
    <View style={s.card}>
      <Btn
        disabled={busy}
        onPress={() =>
          void act(async () => {
            await lastWrite.current;
            back();
          })
        }
      >
        Back to inspections
      </Btn>
      <Text style={s.sub}>
        {draft.checklist.name + " · R" + draft.checklist.revision}
      </Text>
      {draft.previous && (
        <Text style={s.notice}>
          Reinspection of the returned work at {draft.area}
        </Text>
      )}
      {locked ? (
        <>
          <Text style={s.notice}>
            {row?.message ||
              (stale
                ? "The issued checklist or returned observation changed."
                : "Inspection queued for delivery.")}
          </Text>
          <Text style={s.text}>{draft.area + " · " + draft.day}</Text>
          {current && (
            <Text style={s.label}>
              {"Currently issued R" +
                current.revision +
                " · " +
                current.items.join(" · ")}
            </Text>
          )}
          {draft.checklist.items.map((item, i) => (
            <Text key={item} style={s.text}>
              {item +
                " · " +
                (draft.answers[i].outcome || "unanswered") +
                " · " +
                draft.answers[i].note}
            </Text>
          ))}
          {fresh && row && row.state !== "queued" && (
            <Btn
              disabled={busy}
              onPress={() => {
                if (!confirm) {
                  setConfirm(true);
                  return;
                }
                void act(async () => {
                  await store.discardObservation(
                    session.owner,
                    project,
                    store.inspectionPrefix + draft.operation,
                    draft.operation,
                    row.state as "draft" | "conflict",
                  );
                  back();
                });
              }}
            >
              {confirm
                ? "Confirm discard of local inspection"
                : "Discard local inspection"}
            </Btn>
          )}
        </>
      ) : (
        <>
          <Text style={s.label}>
            {register.packages.find((p) => p.id === draft.package)?.name ??
              "Choose the inspected work package"}
          </Text>
          {!draft.previous &&
            !draft.finalAppointment &&
            register.packages.map((p) => (
              <Btn
                key={p.id}
                disabled={busy}
                onPress={() => edit({ package: p.id })}
              >
                {"Use package " + p.name}
              </Btn>
            ))}
          <Input
            label="Inspection date"
            value={draft.day}
            change={(day) => edit({ day })}
          />
          {!!draft.finalAppointment && <Text style={s.text}>{draft.area}</Text>}
          {!draft.previous && !draft.finalAppointment && (
            <Input
              label="Inspection area"
              value={draft.area}
              change={(area) => edit({ area })}
            />
          )}
          {draft.checklist.items.map((item, i) => (
            <View key={item} style={s.card}>
              <Text style={s.sub}>{item}</Text>
              <Text style={s.label}>
                {draft.answers[i].outcome
                  ? outcomes[draft.answers[i].outcome as keyof typeof outcomes]
                  : "Awaiting observation"}
              </Text>
              {(Object.keys(outcomes) as (keyof typeof outcomes)[]).map(
                (outcome) => (
                  <Btn
                    key={outcome}
                    disabled={busy}
                    onPress={() => answer(i, { outcome })}
                  >
                    {item + " · " + outcomes[outcome]}
                  </Btn>
                ),
              )}
              <Input
                label={item + " note"}
                value={draft.answers[i].note}
                change={(note) => answer(i, { note })}
              />
            </View>
          ))}
          <Btn
            disabled={busy}
            onPress={() =>
              void act(async () => {
                const photo = await captureFieldPhoto();
                if (photo && live.current) await set({ photo });
              })
            }
          >
            {draft.photo
              ? "Retake inspection photograph"
              : "Capture inspection photograph"}
          </Btn>
        </>
      )}
      {!!draft.photo && (
        <Image
          accessibilityLabel="Saved inspection photograph"
          source={{ uri: "data:image/jpeg;base64," + draft.photo }}
          style={s.photo}
          resizeMode="contain"
        />
      )}
      {!!notice && (
        <Text accessibilityLiveRegion="polite" style={s.notice}>
          {notice}
        </Text>
      )}
      {!locked && (
        <Btn
          disabled={busy}
          onPress={() =>
            void act(async () => {
              const d = latest.current;
              if (
                !d.package ||
                !d.area.trim() ||
                !d.photo ||
                d.answers.some((a) => !a.outcome)
              )
                throw Error(
                  "Choose a package, enter the area, assess each check and capture a photograph.",
                );
              if (d.answers.some((a) => a.outcome !== "pass" && !a.note.trim()))
                throw Error("Explain every failed or inapplicable check.");
              try {
                inspectionPayload(d);
              } catch {
                throw Error(
                  "Check the date, area and notes, and assess at least one applicable item.",
                );
              }
              await save(d, true);
              onQueued();
            })
          }
        >
          Queue inspection
        </Btn>
      )}
    </View>
  );
}
function Observed({
  row,
  url,
  session,
  fresh,
  manager,
  openRelated,
  back,
  onDenied,
  reinspect,
}: {
  row: InspectionRecord;
  url: string;
  session: Session;
  fresh: boolean;
  manager: boolean;
  openRelated: (id: string) => void;
  back: () => void;
  onDenied: () => Promise<void>;
  reinspect: () => void;
}) {
  const [photo, setPhoto] = useState(""),
    [reason, setReason] = useState(""),
    [message, notice] = useState(""),
    [busy, setBusy] = useState(false);
  async function run(fn: () => Promise<void>) {
    setBusy(true);
    notice("");
    try {
      await fn();
    } catch (e) {
      if ([401, 403, 404].includes((e as { status?: number }).status ?? 0))
        await onDenied();
      else notice((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function viewPhoto() {
    setPhoto(await originalPhoto(url + "/" + row.id + "/photo", session));
  }
  async function review(decision: "recorded" | "returned") {
    if (!reason.trim()) throw Error("Enter a review reason.");
    await api(url + "/" + row.id + "/review", session, { decision, reason });
    back();
  }
  return (
    <View style={s.card}>
      <Btn onPress={back}>Back to inspections</Btn>
      <Text style={s.sub}>
        {row.area + " · " + (row.decision ?? "awaiting review")}
      </Text>
      <Text style={s.label}>
        {row.name +
          " R" +
          row.template_revision +
          " · " +
          row.work_package +
          " · " +
          row.work_date +
          " · " +
          row.author}
      </Text>
      {row.items.map((item, i) => (
        <Text key={item} style={s.text}>
          {item +
            " · " +
            outcomes[row.outcomes[i]] +
            (row.notes[i] ? " · " + row.notes[i] : "")}
        </Text>
      ))}
      {row.reviewer && (
        <Text style={s.text}>{row.reviewer + " · " + row.reason}</Text>
      )}
      {fresh && !photo && (
        <Btn disabled={busy} onPress={() => void run(viewPhoto)}>
          View inspection photograph
        </Btn>
      )}
      {!!photo && (
        <Image
          accessible
          accessibilityLabel="Original inspection photograph"
          source={{ uri: photo }}
          style={s.photo}
          resizeMode="contain"
        />
      )}
      {row.decision === "returned" && row.own && !row.follow_up && (
        <Btn onPress={reinspect}>Reinspect returned work</Btn>
      )}
      {!!row.previous_id && (
        <Btn onPress={() => openRelated(row.previous_id!)}>
          View returned inspection
        </Btn>
      )}
      {!!row.follow_up && (
        <Btn onPress={() => openRelated(row.follow_up!)}>
          View follow-up inspection
        </Btn>
      )}
      {fresh && manager && !row.own && !row.decision && (
        <>
          <Input
            label="Inspection review reason"
            value={reason}
            change={setReason}
          />
          <Btn
            disabled={!photo || busy}
            onPress={() => void run(() => review("returned"))}
          >
            Return for follow-up
          </Btn>
          {!row.outcomes.includes("fail") && (
            <Btn
              disabled={!photo || busy}
              onPress={() => void run(() => review("recorded"))}
            >
              Record observations
            </Btn>
          )}
        </>
      )}
      {!!message && <Text style={s.notice}>{message}</Text>}
    </View>
  );
}
