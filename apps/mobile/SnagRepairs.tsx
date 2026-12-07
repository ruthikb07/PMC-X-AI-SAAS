import { useEffect, useRef, useState } from "react";
import { Text, Image, View } from "react-native";
import { randomUUID } from "expo-crypto";
import type { SnagRegister } from "../../packages/contracts/snag-lists";
import { api, serviceUnavailable, type Session } from "./api";
import { Btn, Input, s } from "./field-ui";
import { captureFieldPhoto } from "./field-photo";
import { originalPhoto } from "./original-photo";
import {
  assignedSnags,
  repairPayload,
  type SnagRepairDraft,
} from "./snag-repair";
import * as store from "./store";

type Props = {
  project: string;
  session: Session;
  cache: (key: string, data: SnagRegister) => Promise<void>;
  save: (draft: SnagRepairDraft, queue: boolean) => Promise<void>;
  onQueued: () => void;
  onDenied: () => Promise<void>;
};
type Item = SnagRegister["items"][number];
const labels = {
  open: "Open",
  assigned: "Reassigned",
  returned: "Returned for repair",
  repaired: "Awaiting verification",
  verified: "Verified",
};

export default function SnagRepairs(props: Props) {
  const { project, session } = props,
    url = "/v1/projects/" + project + "/snag-lists",
    key = project + ":snag-repairs";
  const [register, setRegister] = useState<SnagRegister | null>(null),
    [rows, setRows] = useState<store.Saved[]>([]),
    [fresh, setFresh] = useState(false),
    [msg, notice] = useState(""),
    [selected, select] = useState(""),
    [cycle, reload] = useState(0),
    [confirm, setConfirm] = useState("");
  const callbacks = useRef(props);
  callbacks.current = props;
  useEffect(() => {
    let live = true;
    async function load() {
      setRegister(null);
      setFresh(false);
      setConfirm("");
      notice("Loading assigned snags…");
      const saved = (await store.drafts(session.owner)).filter(
        (r) => r.project === project && r.task.startsWith(store.snagPrefix),
      );
      if (!live) return;
      setRows(saved);
      try {
        const { data } = await api<SnagRegister>(url, session);
        if (!live) return;
        const assigned = assignedSnags(data);
        await callbacks.current.cache(key, assigned);
        if (live) {
          setRegister(assigned);
          setFresh(true);
          notice("Assigned snags updated");
        }
      } catch (e) {
        if (!live) return;
        if ([401, 403, 404].includes((e as { status: number }).status)) {
          await callbacks.current.onDenied();
          return;
        }
        if ((e as Error).message !== serviceUnavailable) throw e;
        const cached = await store.cached<SnagRegister>(session.owner, key);
        if (live) {
          setRegister(cached);
          notice(
            cached
              ? "Offline · saved snag assignments"
              : "Connect once to load your snag assignments.",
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
  }, [session, project, url, key, cycle]);
  function back() {
    select("");
    reload((n) => n + 1);
  }
  const item = register?.items.find((i) => i.id === selected),
    row = rows.find((r) => r.task === store.snagPrefix + selected);
  if (item && register)
    return (
      <RepairDetail
        key={item.id}
        {...props}
        item={item}
        data={register}
        row={row}
        fresh={fresh}
        back={back}
      />
    );
  return (
    <View style={s.card}>
      <Text style={s.sub}>My snag repairs</Text>
      <Text style={s.notice}>{msg}</Text>
      <Btn onPress={back}>Refresh snag assignments</Btn>
      {register && !register.items.length && (
        <Text style={s.text}>No assigned snag items.</Text>
      )}
      {register?.items.map((i) => (
        <Btn key={i.id} onPress={() => select(i.id)}>
          {i.title + " · " + labels[i.status]}
        </Btn>
      ))}
      {fresh &&
        register &&
        rows
          .filter(
            (r) =>
              !register.items.some((i) => store.snagPrefix + i.id === r.task) &&
              r.state !== "queued",
          )
          .map((r) => (
            <View key={r.task}>
              <Text style={s.notice}>
                An unsent repair belongs to an item no longer assigned to you.
              </Text>
              <Btn
                onPress={async () => {
                  if (confirm !== r.task) {
                    setConfirm(r.task);
                    return;
                  }
                  try {
                    await store.discardObservation(
                      session.owner,
                      project,
                      r.task,
                      JSON.parse(r.body).operation,
                      r.state as "draft" | "conflict",
                    );
                    back();
                  } catch (e) {
                    notice((e as Error).message);
                  }
                }}
              >
                {confirm === r.task
                  ? "Confirm discard of unassigned repair"
                  : "Discard unassigned repair"}
              </Btn>
            </View>
          ))}
    </View>
  );
}

function RepairDetail({
  project,
  session,
  save,
  onQueued,
  onDenied,
  item,
  data,
  row,
  fresh,
  back,
}: Props & {
  item: Item;
  data: SnagRegister;
  row?: store.Saved;
  fresh: boolean;
  back: () => void;
}) {
  const [draft, setDraft] = useState<SnagRepairDraft>(() =>
    row
      ? JSON.parse(row.body)
      : {
          item: item.id,
          operation: randomUUID(),
          expectedRevision: item.revision,
          reason: "",
          photo: "",
          document: "",
          documentRevision: 0,
        },
  );
  const latest = useRef(draft),
    lastWrite = useRef(Promise.resolve()),
    working = useRef(false);
  const [busy, setBusy] = useState(false),
    [msg, notice] = useState(
      row?.message || (row ? "Draft saved on device" : ""),
    ),
    [confirm, setConfirm] = useState(false),
    [image, show] = useState<{ label: string; uri: string } | null>(null);
  const list = data.lists.find((l) => l.id === item.list_id),
    events = data.events.filter((e) => e.item_id === item.id);
  const stale = !!row && draft.expectedRevision !== item.revision;
  const editable =
    !stale &&
    (!row || row.state === "draft") &&
    !list?.closed_at &&
    !["repaired", "verified"].includes(item.status);
  async function edit(patch: Partial<SnagRepairDraft>) {
    const next = { ...latest.current, ...patch };
    latest.current = next;
    setDraft(next);
    notice("Saving draft…");
    lastWrite.current = save(next, false);
    await lastWrite.current;
    if (latest.current === next) notice("Draft saved on device");
  }
  async function act(fn: () => Promise<void>) {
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
  async function viewPhoto(path: string, label: string) {
    try {
      show({
        label,
        uri: await originalPhoto(
          "/v1/projects/" + project + "/snag-lists/items/" + item.id + path,
          session,
        ),
      });
    } catch (e) {
      if ((e as { status: number }).status === 401) {
        await onDenied();
        return;
      }
      if ([403, 404].includes((e as { status: number }).status)) {
        back();
        return;
      }
      throw e;
    }
  }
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
        Back to snag repairs
      </Btn>
      <Text style={s.sub}>{item.title}</Text>
      <Text style={s.label}>
        {list?.reference + " · " + list?.location + " · " + list?.work_package}
      </Text>
      <Text style={s.text}>{item.description}</Text>
      <Text style={s.text}>{item.instruction}</Text>
      <Text style={s.label}>{labels[item.status] + " · Due " + item.due}</Text>
      {list?.closed_at && (
        <Text style={s.notice}>{"Walkdown closed · " + list.close_reason}</Text>
      )}
      {fresh && (
        <Btn
          disabled={busy}
          onPress={() =>
            void act(() => viewPhoto("/photo", "Original snag photograph"))
          }
        >
          View original snag photograph
        </Btn>
      )}
      {events.map((e) => (
        <View key={e.revision}>
          <Text style={s.label}>
            {"R" + e.revision + " · " + labels[e.action] + " · " + e.author}
          </Text>
          <Text style={s.text}>{e.reason}</Text>
          {e.document_name && (
            <Text style={s.label}>
              {e.document_name + " · R" + e.document_revision}
            </Text>
          )}
          {fresh && e.photo_hash && (
            <Btn
              disabled={busy}
              onPress={() =>
                void act(() =>
                  viewPhoto(
                    "/events/" + e.revision + "/photo",
                    "Submitted repair photograph",
                  ),
                )
              }
            >
              {"View repair photograph R" + e.revision}
            </Btn>
          )}
        </View>
      ))}
      {image && (
        <Image
          style={s.photo}
          resizeMode="contain"
          source={{ uri: image.uri }}
          accessibilityLabel={image.label}
        />
      )}
      {editable && (
        <>
          <Input
            label="Repair performed"
            value={draft.reason}
            multiline
            change={(reason) => {
              if (!working.current)
                void edit({ reason }).catch((e) => notice(e.message));
            }}
          />
          <Btn
            disabled={busy}
            onPress={() =>
              void act(async () => {
                const photo = await captureFieldPhoto();
                if (photo)
                  await edit({ photo, document: "", documentRevision: 0 });
              })
            }
          >
            {draft.photo
              ? "Retake repair photograph"
              : "Capture repair photograph"}
          </Btn>
          {data.documents.map((d) => (
            <Btn
              key={d.id + "/" + d.revision}
              disabled={busy}
              onPress={() =>
                void act(() =>
                  edit({
                    document: d.id,
                    documentRevision: d.revision,
                    photo: "",
                  }),
                )
              }
            >
              {(draft.document === d.id && draft.documentRevision === d.revision
                ? "Selected · "
                : "Use evidence · ") +
                d.name +
                " R" +
                d.revision}
            </Btn>
          ))}
        </>
      )}
      {!!draft.photo && (
        <Image
          style={s.photo}
          resizeMode="contain"
          source={{ uri: "data:image/jpeg;base64," + draft.photo }}
          accessibilityLabel="Saved repair photograph"
        />
      )}
      <Text style={s.notice} accessibilityLiveRegion="polite">
        {msg}
      </Text>
      {stale && (
        <Text style={s.notice}>
          {"The item changed from revision " +
            draft.expectedRevision +
            " to " +
            item.revision +
            ". Check the current instructions before submitting new work."}
        </Text>
      )}
      {editable && (
        <Btn
          disabled={busy}
          onPress={() =>
            void act(async () => {
              const d = latest.current;
              if (!d.reason.trim() || (!d.photo && !d.document))
                throw Error(
                  "Describe the repair and capture a photograph or choose an issued record.",
                );
              repairPayload(d);
              await save(d, true);
              onQueued();
            })
          }
        >
          Queue snag repair
        </Btn>
      )}
      {fresh &&
        row &&
        row.state !== "queued" &&
        (stale || row.state === "conflict") && (
          <Btn
            disabled={busy}
            onPress={() =>
              void act(async () => {
                if (!confirm) {
                  setConfirm(true);
                  return;
                }
                await store.discardObservation(
                  session.owner,
                  project,
                  row.task,
                  draft.operation,
                  row.state as "draft" | "conflict",
                );
                back();
              })
            }
          >
            {confirm
              ? "Confirm discard of snag draft"
              : "Discard superseded snag draft"}
          </Btn>
        )}
    </View>
  );
}
