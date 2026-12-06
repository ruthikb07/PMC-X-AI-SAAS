import { useEffect, useRef, useState } from "react";
import { Text, View } from "react-native";
import * as Crypto from "expo-crypto";
import type {
  AttendanceDay,
  AttendanceDraft,
} from "../../packages/contracts/attendance";
import { api, serviceUnavailable, type Session } from "./api";
import { Btn, Input, s } from "./field-ui";
import * as store from "./store";

type Snapshot = Pick<
  AttendanceDay,
  "day" | "workers" | "entries" | "bookings" | "summary"
> & { fetched: string };
type Props = {
  project: string;
  session: Session;
  save: (draft: AttendanceDraft, queue: boolean) => Promise<void>;
  cache: (key: string, data: Snapshot) => Promise<void>;
  onDenied: () => Promise<void>;
  onQueued: () => void;
};
function today() {
  const d = new Date();
  return [
    d.getFullYear(),
    String(d.getMonth() + 1).padStart(2, "0"),
    String(d.getDate()).padStart(2, "0"),
  ].join("-");
}
function snapshot(v: AttendanceDay): Snapshot {
  const seen = new Set<string>();
  return {
    day: v.day,
    workers: v.workers.filter((w) => w.active),
    bookings: v.bookings,
    summary: v.summary,
    entries: v.entries.filter((e) => {
      if (seen.has(e.worker)) return false;
      seen.add(e.worker);
      return true;
    }),
    fetched: new Date().toISOString(),
  };
}
export default function Attendance(props: Props) {
  const { project, session } = props;
  const [date, setDate] = useState(today),
    [day, setDay] = useState(today),
    [cycle, refresh] = useState(0),
    [worker, select] = useState("");
  const [data, setData] = useState<Snapshot | null>(null),
    [fresh, setFresh] = useState(false),
    [message, setMessage] = useState(""),
    [error, setError] = useState("");
  const [local, setLocal] = useState<store.Saved[]>([]);
  const callbacks = useRef(props);
  callbacks.current = props;
  useEffect(() => {
    let live = true;
    const key = project + ":attendance:" + day;
    async function read() {
      setData(null);
      setFresh(false);
      setError("");
      setMessage("Loading attendance…");
      const rows = (await store.drafts(session.owner)).filter(
        (r) =>
          r.project === project && r.task.startsWith(store.attendancePrefix),
      );
      if (!live) return;
      setLocal(rows);
      let value: Snapshot | null;
      try {
        const response = await api<AttendanceDay>(
          "/v1/projects/" + project + "/attendance?day=" + day,
          session,
        );
        if (!live) return;
        value = snapshot(response.data);
        await callbacks.current.cache(key, value);
        if (!live) return;
        setFresh(true);
        setMessage("Updated daily register");
      } catch (e) {
        if (!live) return;
        if ([401, 403, 404].includes((e as { status?: number }).status ?? 0)) {
          await callbacks.current.onDenied();
          return;
        }
        if ((e as Error).message !== serviceUnavailable) throw e;
        value = await store.cached<Snapshot>(session.owner, key);
        if (!live) return;
        setMessage(
          value
            ? "Offline · saved attendance register"
            : "No saved roster for this date. Connect and refresh.",
        );
      }
      if (live) setData(value);
    }
    read().catch((e) => {
      if (live) {
        setMessage("");
        setError(e.message);
      }
    });
    return () => {
      live = false;
    };
  }, [session, project, day, cycle]);
  function open(d: string, w: string) {
    setDay(d);
    setDate(d);
    select(w);
    refresh((c) => c + 1);
  }
  const selected = data?.workers.find((w) => w.code === worker);
  const row = local.find((r) => r.task === store.attendanceKey(day, worker));
  return (
    <View style={s.card}>
      <Input
        label="Attendance date (YYYY-MM-DD)"
        value={date}
        change={setDate}
      />
      <Btn
        onPress={() => {
          if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
            setError("Enter a date in YYYY-MM-DD format.");
            return;
          }
          open(date, date === day ? worker : "");
        }}
      >
        Refresh daily attendance
      </Btn>
      <Text style={s.label}>{message}</Text>
      {!!error && <Text style={s.notice}>{error}</Text>}
      {local.length > 0 && (
        <>
          <Text style={s.sub}>On this device</Text>
          {local.map((r) => {
            const d = JSON.parse(r.body) as AttendanceDraft;
            return (
              <Btn key={r.task} onPress={() => open(d.day, d.worker)}>
                {d.worker + " · " + d.day + " · " + r.state}
              </Btn>
            );
          })}
        </>
      )}
      {data && (
        <>
          <Text style={s.label}>Snapshot · {data.fetched}</Text>
          {data.summary.map((t) => (
            <Text key={t.crew} style={s.text}>
              {t.crew} · {t.planned} reserved · {t.present} present · {t.absent}{" "}
              absent
            </Text>
          ))}
          {data.workers.map((w) => (
            <Btn key={w.code} onPress={() => open(day, w.code)}>
              {w.code + " · " + w.name + " · " + w.crew}
            </Btn>
          ))}
          {!data.workers.length && (
            <Text style={s.text}>No active workers on this date.</Text>
          )}
          {(selected || row) && (
            <DayForm
              key={[day, worker, cycle].join("/")}
              {...props}
              data={data}
              worker={worker}
              row={row}
              fresh={fresh}
              reload={() => refresh((c) => c + 1)}
            />
          )}
        </>
      )}
    </View>
  );
}
function DayForm({
  project,
  session,
  save,
  onQueued,
  data,
  worker,
  row,
  fresh,
  reload,
}: Props & {
  data: Snapshot;
  worker: string;
  row?: store.Saved;
  fresh: boolean;
  reload: () => void;
}) {
  const person = data.workers.find((w) => w.code === worker),
    entry = data.entries.find((e) => e.worker === worker);
  const [draft, setDraft] = useState<AttendanceDraft>(() =>
    row
      ? JSON.parse(row.body)
      : {
          operation: Crypto.randomUUID(),
          worker,
          day: data.day,
          expectedRevision: entry?.revision ?? 0,
          workerRevision: person!.revision,
          status: entry?.status === "absent" ? "absent" : "present",
          minutes: entry?.minutes ?? 0,
          allocation:
            entry?.allocation && entry.status !== "void"
              ? {
                  reference: entry.allocation,
                  revision: entry.allocation_revision!,
                }
              : null,
          reason: "",
        },
  );
  const latest = useRef(draft),
    live = useRef(true),
    sending = useRef(false);
  const [msg, notice] = useState(
      row?.state === "draft" ? "Draft saved on device" : "",
    ),
    [busy, setBusy] = useState(false);
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);
  const staleDraft =
    row?.state === "draft" &&
    fresh &&
    (!person ||
      person.revision !== draft.workerRevision ||
      (entry?.revision ?? 0) !== draft.expectedRevision ||
      entry?.can_edit === false);
  const locked =
    row?.state === "queued" || row?.state === "conflict" || staleDraft;
  function update(patch: Partial<AttendanceDraft>) {
    if (locked || sending.current) return;
    const next = { ...latest.current, ...patch };
    latest.current = next;
    setDraft(next);
    notice("Saving draft…");
    save(next, false)
      .then(() => {
        if (live.current && latest.current === next)
          notice("Draft saved on device");
      })
      .catch((e) => {
        if (live.current) notice(e.message);
      });
  }
  async function queue() {
    if (sending.current || locked) return;
    const d = latest.current;
    if (
      !d.reason.trim() ||
      (d.status === "present" &&
        (!Number.isInteger(d.minutes) || d.minutes < 1 || d.minutes > 1440))
    ) {
      notice("Enter a note and 1 to 1440 worked minutes for a present worker.");
      return;
    }
    sending.current = true;
    setBusy(true);
    try {
      await save(d, true);
      if (live.current) onQueued();
    } catch (e) {
      if (live.current) {
        notice((e as Error).message);
        sending.current = false;
        setBusy(false);
      }
    }
  }
  const canEdit = !!person && (!entry || entry.can_edit);
  return (
    <View style={s.card}>
      <Text style={s.sub}>
        {worker} · {data.day}
      </Text>
      <Text style={s.text}>
        {entry
          ? "Register R" +
            entry.revision +
            " · " +
            entry.status +
            " · " +
            entry.minutes +
            " min · " +
            entry.reason
          : "No attendance recorded"}
      </Text>
      {locked ? (
        <>
          <Text style={s.notice}>
            {"Local " +
              row.state +
              " · " +
              draft.status +
              " · " +
              draft.minutes +
              " min · " +
              draft.reason}
          </Text>
          <Text style={s.label}>
            {staleDraft
              ? "The roster or daily entry changed since this draft was saved."
              : row.message}
          </Text>
          {row.state !== "queued" && fresh && (
            <Btn
              disabled={busy}
              onPress={async () => {
                setBusy(true);
                try {
                  await store.discardAttendanceEdit(
                    session.owner,
                    project,
                    data.day,
                    worker,
                    draft.operation,
                    row.state as "conflict" | "draft",
                  );
                  if (live.current) reload();
                } catch (e) {
                  if (live.current) {
                    notice((e as Error).message);
                    setBusy(false);
                  }
                }
              }}
            >
              {row.state === "conflict"
                ? "Keep server entry and discard local conflict"
                : "Keep server entry and discard stale draft"}
            </Btn>
          )}
        </>
      ) : canEdit ? (
        <>
          <Text style={s.label}>
            {"Recording " +
              draft.status +
              " against revision " +
              draft.expectedRevision}
          </Text>
          <Btn disabled={busy} onPress={() => update({ status: "present" })}>
            Mark present
          </Btn>
          <Btn
            disabled={busy}
            onPress={() => update({ status: "absent", minutes: 0 })}
          >
            Mark absent
          </Btn>
          {entry && entry.status !== "void" && (
            <Btn
              disabled={busy}
              onPress={() =>
                update({ status: "void", minutes: 0, allocation: null })
              }
            >
              Void daily entry
            </Btn>
          )}
          {draft.status === "present" && (
            <Input
              label="Worked minutes"
              value={draft.minutes ? String(draft.minutes) : ""}
              change={(v) => {
                if (/^\d{0,4}$/.test(v)) update({ minutes: Number(v) });
              }}
            />
          )}
          {draft.status !== "void" && (
            <>
              <Text style={s.label}>
                {"Reservation · " +
                  (draft.allocation?.reference ?? "Unassigned")}
              </Text>
              {data.bookings
                .filter((b) => b.crew === person.crew)
                .map((b) => (
                  <Btn
                    key={b.reference}
                    onPress={() =>
                      update({
                        allocation: {
                          reference: b.reference,
                          revision: b.revision,
                        },
                      })
                    }
                  >
                    {b.reference + " · " + b.activity}
                  </Btn>
                ))}
              {draft.allocation && (
                <Btn onPress={() => update({ allocation: null })}>
                  Clear reservation
                </Btn>
              )}
            </>
          )}
          <Input
            label="Attendance note"
            value={draft.reason}
            change={(reason) => update({ reason })}
          />
          <Btn disabled={busy} onPress={() => void queue()}>
            Queue attendance
          </Btn>
        </>
      ) : (
        <Text style={s.label}>
          A manager or the last recorder can correct this entry.
        </Text>
      )}
      {!!msg && <Text style={s.notice}>{msg}</Text>}
    </View>
  );
}
