import React, { useEffect, useRef, useState } from "react";
import { Text, View } from "react-native";
import { randomUUID } from "expo-crypto";
import { api, type Session } from "./api";
import type { Saved, SiteEntry, SitePath } from "./store";
import { Btn, Input, s } from "./field-ui";

type ExecutionMobileData = {
  role: string;
  projectDate: string;
  archived?: boolean;
  wbsNodes: { id: string; code: string; title: string }[];
  tasks: { id: string; name: string; board_column: string }[];
  issues: {
    id: string;
    code: string;
    title: string;
    description: string;
    status: string;
    severity: string;
  }[];
  siteInstructions: {
    id: string;
    code: string;
    title: string;
    body: string;
    status: string;
  }[];
  workLogs: {
    id: string;
    log_date: string;
    shift: string;
    location_name: string;
    package_name: string;
    equipment_count: number;
    weather: string;
    crew_count: number;
    summary: string;
  }[];
  locations: { id: string; name: string }[];
  packages: { id: string; name: string }[];
};

function SiteChoice({
  title,
  items,
  selected,
  change,
  disabled,
}: {
  title: string;
  items: { id: string; name: string }[];
  selected: string;
  change: (id: string) => void;
  disabled: boolean;
}) {
  return (
    <View>
      <Text style={s.label}>{title}</Text>
      <View style={{ flexDirection: "row", gap: 8, flexWrap: "wrap" }}>
        {items.map((item) => (
          <Btn
            key={item.id}
            disabled={disabled}
            selected={selected === item.id}
            tone={selected === item.id ? "approve" : "glass"}
            onPress={() => change(item.id)}
          >
            {selected === item.id ? "✓ " + item.name : item.name}
          </Btn>
        ))}
      </View>
    </View>
  );
}
function countValid(value: string, limit: number) {
  return /^\d{1,5}$/.test(value) && Number(value) <= limit;
}
function validLogDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith("0000"))
    return false;
  const parsed = new Date(value + "T00:00:00Z");
  return (
    Number.isFinite(parsed.getTime()) &&
    parsed.toISOString().slice(0, 10) === value
  );
}

type CachedSite = Pick<
  ExecutionMobileData,
  "locations" | "packages" | "archived"
> & { projectDate?: string };
function unavailable(error: unknown) {
  const e = error as { code?: string; status?: number };
  return (
    e.code === "NETWORK_UNAVAILABLE" ||
    (e.status ?? 0) >= 500 ||
    e.status === 200 ||
    e.status === 201
  );
}
export default function SiteExecution({
  session,
  project,
  onDenied,
  online = true,
  offlineData,
  enqueue,
  conflicts = [],
  drafts = [],
  saveDraft,
  deleteDraft,
  initialSection = "Diary",
}: {
  initialSection?: "Diary" | "Issues" | "Instructions";
  online?: boolean;
  offlineData?: CachedSite;
  conflicts?: Saved[];
  drafts?: Saved[];
  saveDraft?: (
    path: SitePath,
    body: SiteEntry,
    replaces?: Saved,
  ) => Promise<void>;
  deleteDraft?: (row: Saved) => Promise<void>;
  enqueue?: (
    path: SitePath,
    body: Record<string, unknown> & { operation: string },
    replaces?: Saved,
  ) => Promise<void>;
  session: Session;
  project: string;
  onDenied: () => void;
}) {
  const base = `/v1/projects/${project}/execution`;
  const [data, setData] = useState<ExecutionMobileData | null>(null);
  const [issueCode, setIssueCode] = useState("");
  const [issueTitle, setIssueTitle] = useState("");
  const [issueDesc, setIssueDesc] = useState("");
  const [workSummary, setWorkSummary] = useState("");
  const [section, setSection] = useState(initialSection);
  const [diaryLocation, selectDiaryLocation] = useState("");
  const [diaryPackage, selectDiaryPackage] = useState("");
  const [issueLocation, selectIssueLocation] = useState("");
  const [issuePackage, selectIssuePackage] = useState("");
  const issue = section === "Issues";
  const locationId =
    (issue ? issueLocation : diaryLocation) ||
    (data?.locations.length === 1 ? data.locations[0].id : "");
  const packageId =
    (issue ? issuePackage : diaryPackage) ||
    (data?.packages.length === 1 ? data.packages[0].id : "");
  const [shift, setShift] = useState("");
  const [date, setDate] = useState<string | null>(null);
  const [crew, setCrew] = useState("");
  const [equipment, setEquipment] = useState("");
  const [weather, setWeather] = useState("");
  const attempts = useRef<Record<string, { key: string; operation: string }>>(
    {},
  );
  const [editing, setEditing] = useState<Saved | undefined>(undefined);
  const [cached, setCached] = useState(!online);
  const [deleting, setDeleting] = useState("");
  function review(row: Saved) {
    const body = JSON.parse(row.body);
    setDeleting("");
    if (row.task.startsWith("site:issues:")) {
      setSection("Issues");
      selectIssueLocation(body.locationId);
      selectIssuePackage(body.packageId);
      setIssueCode(body.code);
      setIssueTitle(body.title);
      setIssueDesc(body.description);
    } else {
      setSection("Diary");
      selectDiaryLocation(body.locationId);
      selectDiaryPackage(body.packageId);
      setDate(body.logDate);
      setShift(body.shift);
      setWeather(body.weather);
      setCrew(String(body.crewCount));
      setEquipment(String(body.equipmentCount));
      setWorkSummary(body.summary);
    }
    setEditing(row);
    setNotice(
      row.state === "draft"
        ? "You are editing a saved draft. Save again to keep changes on this phone."
        : "Review the details below and correct the entry. Your old copy stays here until you queue the correction.",
    );
  }
  async function submit(path: SitePath, values: Record<string, unknown>) {
    const key = JSON.stringify(values);
    if (attempts.current[path]?.key !== key)
      attempts.current[path] = { key, operation: randomUUID() };
    const body = { ...values, operation: attempts.current[path].operation };
    let queued = !online || !!editing;
    if (!queued) {
      try {
        await api(base + "/" + path, session, body);
      } catch (error) {
        if (!enqueue || !unavailable(error)) throw error;
        queued = true;
      }
    }
    if (queued) {
      if (!enqueue) throw Error("Reconnect to save this entry.");
      await enqueue(path, body, editing);
      setEditing(undefined);
    }
    delete attempts.current[path];
    return queued;
  }
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const epoch = useRef(0);
  const active = useRef(true);

  async function load() {
    const id = ++epoch.current;
    const current = () => active.current && id === epoch.current;
    setBusy(true);
    setError("");
    try {
      let site: ExecutionMobileData | undefined;
      if (online) {
        try {
          site = (await api<ExecutionMobileData>(base, session)).data;
        } catch (error) {
          if (!offlineData || !unavailable(error)) throw error;
        }
      }
      if (!current()) return;
      setCached(!site);
      if (!site && offlineData)
        site = {
          ...offlineData,
          projectDate: offlineData.projectDate ?? "",
          tasks: [],
          wbsNodes: [],
          role: "",
          workLogs: [],
          siteInstructions: [],
          issues: [],
        };
      if (!site)
        throw Error("Open this project online before recording work offline.");
      setData(site);
    } catch (e) {
      if (current()) {
        const status = (e as { status?: number }).status;
        setError((e as Error).message);
        if (status === 401 || status === 403 || status === 404) onDenied();
      }
    } finally {
      if (current() && !submitting.current) setBusy(false);
    }
  }

  useEffect(() => {
    active.current = true;
    void load();
    return () => {
      active.current = false;
      ++epoch.current;
    };
  }, [project, session.token, online]);

  const submitting = useRef(false);
  async function act(fn: () => Promise<void>, refresh = true) {
    if (submitting.current || busy) return;
    submitting.current = true;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await fn();
      if (refresh) await load();
    } catch (e) {
      const status = (e as { status?: number }).status;
      setError((e as Error).message);
      if (status === 401 || status === 403 || status === 404) onDenied();
    } finally {
      submitting.current = false;
      if (active.current) setBusy(false);
    }
  }

  const siteReady = Boolean(
    data?.locations.some((l) => l.id === locationId) &&
    data.packages.some((p) => p.id === packageId),
  );
  const logDate = date ?? data?.projectDate ?? "";
  // An open diary belongs to the project day on which entry started.
  // A reconnect or refresh after midnight must not move work to another day.
  function diaryInput(change: (value: string) => void) {
    return (value: string) => {
      if (date === null && logDate) setDate(logDate);
      change(value);
    };
  }
  const diaryHint = !siteReady
    ? "Choose your location and work package."
    : !validLogDate(logDate)
      ? "Enter a real date in YYYY-MM-DD format."
      : !shift
        ? "Choose a shift."
        : !weather.trim()
          ? "Enter the weather."
          : weather.trim().length > 80
            ? "Shorten the weather to 80 characters."
            : !countValid(crew, 50000)
              ? "Enter the crew count from 0 to 50,000."
              : !countValid(equipment, 10000)
                ? "Enter the equipment count from 0 to 10,000."
                : !workSummary.trim()
                  ? "Describe what happened on site."
                  : workSummary.trim().length > 2000
                    ? "Shorten the work summary to 2,000 characters."
                    : "";
  const issueHint = !siteReady
    ? "Choose a location and work package."
    : !issueCode.trim()
      ? "Enter a unique issue code."
      : issueCode.trim().length > 40
        ? "Shorten the issue code to 40 characters."
        : !issueTitle.trim()
          ? "Give this issue a title."
          : issueTitle.trim().length > 180
            ? "Shorten the issue title to 180 characters."
            : !issueDesc.trim()
              ? "Describe what needs attention."
              : issueDesc.trim().length > 2000
                ? "Shorten the description to 2,000 characters."
                : "";
  const dirtyDiary = !!(
    date !== null ||
    workSummary ||
    shift ||
    weather ||
    equipment ||
    crew ||
    diaryLocation ||
    diaryPackage
  );
  const dirtyIssue = !!(
    issueTitle ||
    issueCode ||
    issueDesc ||
    issueLocation ||
    issuePackage
  );
  const dirty = issue ? dirtyIssue : dirtyDiary;
  function resetEntry() {
    setEditing(undefined);
    if (issue) {
      setIssueCode("");
      setIssueTitle("");
      setIssueDesc("");
      selectIssueLocation("");
      selectIssuePackage("");
    } else {
      setDate(null);
      setShift("");
      setWeather("");
      setCrew("");
      setEquipment("");
      setWorkSummary("");
      selectDiaryLocation("");
      selectDiaryPackage("");
    }
  }
  async function keepDraft() {
    if (!saveDraft || editing?.state === "conflict") return;
    const common = { operation: randomUUID(), locationId, packageId };
    await saveDraft(
      issue ? "issues" : "work-logs",
      issue
        ? {
            ...common,
            code: issueCode,
            title: issueTitle,
            description: issueDesc,
          }
        : {
            ...common,
            logDate,
            shift,
            weather,
            crewCount: crew,
            equipmentCount: equipment,
            summary: workSummary,
          },
      editing,
    );
    resetEntry();
    setNotice("Draft saved. Finish it here or from Today.");
  }
  const draftButton = saveDraft && editing?.state !== "conflict" && (
    <Btn disabled={busy || !dirty} onPress={() => void act(keepDraft, false)}>
      Save for later
    </Btn>
  );
  return (
    <>
      {!editing && (
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
          {(["Diary", "Issues", "Instructions"] as const).map((name) => (
            <View key={name} style={{ flexGrow: 1 }}>
              <Btn
                selected={name === section}
                tone={name === section ? "info" : "glass"}
                disabled={busy}
                onPress={() => {
                  setSection(name);
                  setDeleting("");
                  setNotice("");
                }}
              >
                {name}
              </Btn>
            </View>
          ))}
        </View>
      )}
      {cached && (
        <Text style={s.notice}>
          {section === "Instructions"
            ? "Reconnect to read or acknowledge instructions."
            : "You can save drafts and queue entries offline."}
        </Text>
      )}
      {!editing &&
        data &&
        !data.archived &&
        section !== "Instructions" &&
        drafts
          .filter(
            (row) =>
              row.project === project &&
              row.state === "draft" &&
              row.task.startsWith(issue ? "site:issues:" : "site:work-logs:"),
          )
          .map((row) => {
            const body = JSON.parse(row.body);
            return (
              <View style={s.card} key={row.task}>
                <Text style={s.label}>Only on this phone</Text>
                <Text style={s.text} numberOfLines={2}>
                  {issue
                    ? body.title ||
                      body.code ||
                      body.description ||
                      "Unfinished issue"
                    : [body.logDate, body.summary || body.weather]
                        .filter(Boolean)
                        .join(" · ") || "Unfinished diary"}
                </Text>
                {deleting === row.task && deleteDraft ? (
                  <>
                    <Text style={s.notice}>
                      Delete this unfinished draft from this phone?
                    </Text>
                    <Btn disabled={busy} onPress={() => setDeleting("")}>
                      Keep draft
                    </Btn>
                    <Btn
                      disabled={busy}
                      onPress={() =>
                        void act(async () => {
                          await deleteDraft(row);
                          setDeleting("");
                          setNotice("Draft deleted.");
                        }, false)
                      }
                    >
                      Confirm delete
                    </Btn>
                  </>
                ) : (
                  <>
                    {dirty && (
                      <Text style={s.label}>
                        Save your current entry first.
                      </Text>
                    )}
                    <View
                      style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}
                    >
                      <View style={{ flexGrow: 2 }}>
                        <Btn
                          tone="info"
                          disabled={busy || dirty}
                          onPress={() => review(row)}
                        >
                          {issue ? "Continue issue" : "Continue diary"}
                        </Btn>
                      </View>
                      {deleteDraft && (
                        <View style={{ flexGrow: 1 }}>
                          <Btn
                            disabled={busy}
                            onPress={() => setDeleting(row.task)}
                          >
                            Delete draft
                          </Btn>
                        </View>
                      )}
                    </View>
                  </>
                )}
              </View>
            );
          })}
      {!editing &&
        conflicts.map((row) => (
          <View style={s.card} key={row.task}>
            <Text style={s.notice}>{row.message}</Text>
            <Text style={s.text}>
              {JSON.parse(row.body).title ?? JSON.parse(row.body).summary}
            </Text>
            <Btn
              disabled={
                busy ||
                (row.task.startsWith("site:issues:") ? dirtyIssue : dirtyDiary)
              }
              onPress={() => review(row)}
            >
              Review and correct
            </Btn>
          </View>
        ))}
      {online && (
        <Btn disabled={busy} onPress={() => void load()}>
          Refresh site records
        </Btn>
      )}
      {error ? <Text style={s.notice}>{error}</Text> : null}
      {notice ? (
        <Text accessibilityLiveRegion="polite" style={s.text}>
          {notice}
        </Text>
      ) : null}
      {busy && <Text style={s.text}>Loading site records.</Text>}

      {data?.archived && (
        <Text style={s.notice}>Archived project · Read only</Text>
      )}
      {section !== "Instructions" &&
        data &&
        !data.archived &&
        (!data.locations.length || !data.packages.length) && (
          <Text style={s.notice}>
            Ask a manager to add a location and work package before recording
            work.
          </Text>
        )}
      {section !== "Instructions" &&
        data &&
        !data.archived &&
        data.locations.length > 0 &&
        data.packages.length > 0 && (
          <>
            <View style={s.card}>
              <Text style={s.sub}>Where are you working?</Text>

              <SiteChoice
                title="Site location"
                items={data.locations}
                selected={locationId}
                change={
                  issue ? selectIssueLocation : diaryInput(selectDiaryLocation)
                }
                disabled={busy}
              />
              <SiteChoice
                title="Work package"
                items={data.packages}
                selected={packageId}
                change={
                  issue ? selectIssuePackage : diaryInput(selectDiaryPackage)
                }
                disabled={busy}
              />
            </View>
            {!issue && (
              <View style={s.card}>
                <Text style={s.sub}>Daily work log</Text>
                <Input
                  editable={!busy}
                  label="Log date (YYYY-MM-DD)"
                  value={logDate}
                  change={setDate}
                />
                <SiteChoice
                  title="Shift"
                  items={[
                    { id: "day", name: "Day" },
                    { id: "night", name: "Night" },
                    { id: "extended", name: "Extended" },
                  ]}
                  selected={shift}
                  change={diaryInput(setShift)}
                  disabled={busy}
                />
                <Input
                  editable={!busy}
                  label="Weather"
                  value={weather}
                  change={diaryInput(setWeather)}
                />
                <View style={{ flexDirection: "row", gap: 12 }}>
                  <View style={{ flex: 1 }}>
                    <Input
                      editable={!busy}
                      label="Crew count"
                      value={crew}
                      change={diaryInput(setCrew)}
                      numeric
                    />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Input
                      editable={!busy}
                      label="Equipment count"
                      value={equipment}
                      change={diaryInput(setEquipment)}
                      numeric
                    />
                  </View>
                </View>
                <Input
                  editable={!busy}
                  label="Work log summary"
                  value={workSummary}
                  change={diaryInput(setWorkSummary)}
                  multiline
                />
                <Text style={s.label}>
                  {diaryHint || "Check the date and location before saving."}
                </Text>
                <Btn
                  disabled={
                    busy ||
                    !!diaryHint ||
                    !!editing?.task.startsWith("site:issues:")
                  }
                  tone="primary"
                  onPress={() =>
                    void act(async () => {
                      const queued = await submit("work-logs", {
                        logDate,
                        shift,
                        locationId,
                        packageId,
                        wbsNodeId: null,
                        weather: weather.trim(),
                        crewCount: Number(crew),
                        equipmentCount: Number(equipment),
                        summary: workSummary.trim(),
                        hindranceNotes: "",
                        reportId: null,
                      });
                      resetEntry();
                      setNotice(
                        queued
                          ? "Saved on this phone. Check Today for sync status."
                          : "Work log recorded.",
                      );
                    })
                  }
                >
                  {cached || editing
                    ? "Queue daily work log"
                    : "Save daily work log"}
                </Btn>
                {draftButton}
              </View>
            )}
          </>
        )}
      {issue &&
        data &&
        !data.archived &&
        data.locations.length > 0 &&
        data.packages.length > 0 && (
          <View style={s.card}>
            <Text style={s.sub}>Raise field issue</Text>
            <Input
              editable={!busy}
              label="Issue code"
              value={issueCode}
              change={setIssueCode}
            />
            <Input
              editable={!busy}
              label="Issue title"
              value={issueTitle}
              change={setIssueTitle}
            />
            <Input
              editable={!busy}
              label="Issue description"
              value={issueDesc}
              change={setIssueDesc}
              multiline
            />
            <Text style={s.label}>
              {issueHint || "Check the details before submitting."}
            </Text>
            <Btn
              tone="primary"
              disabled={
                busy ||
                !!issueHint ||
                !!editing?.task.startsWith("site:work-logs:")
              }
              onPress={() =>
                void act(async () => {
                  const queued = await submit("issues", {
                    code: issueCode.trim(),
                    title: issueTitle.trim(),
                    description: issueDesc.trim(),
                    category: "site",
                    severity: "medium",
                    locationId,
                    packageId,
                    wbsNodeId: null,
                    ownerId: null,
                    dueOn: null,
                  });
                  resetEntry();
                  setNotice(
                    queued
                      ? "Saved on this phone. Check Today for sync status."
                      : "Field issue submitted.",
                  );
                })
              }
            >
              {cached || editing ? "Queue field issue" : "Submit field issue"}
            </Btn>
            {draftButton}
          </View>
        )}

      {!cached && section === "Instructions" && (
        <>
          {data?.siteInstructions.length === 0 && (
            <Text style={s.text}>No site instructions yet.</Text>
          )}
          <Text style={s.sub}>
            Site instructions ({data?.siteInstructions.length ?? 0})
          </Text>
          {data?.siteInstructions.map((si) => (
            <View key={si.id} style={s.card}>
              <Text style={s.label}>
                {si.code} · {si.status}
              </Text>
              <Text style={s.sub}>{si.title}</Text>
              <Text style={s.text}>{si.body}</Text>
              {!data.archived && si.status === "issued" && (
                <Btn
                  disabled={busy}
                  onPress={() =>
                    void act(async () => {
                      await api(
                        `${base}/site-instructions/${si.id}/events`,
                        session,
                        {
                          operation: randomUUID(),
                          action: "acknowledged",
                          responseNote: "Acknowledged on site device",
                        },
                      );
                      setNotice(`${si.code} acknowledged.`);
                    })
                  }
                >
                  Acknowledge site instruction
                </Btn>
              )}
            </View>
          ))}
        </>
      )}
      {!cached && section === "Diary" && (
        <>
          <Text style={s.sub}>Recent work logs</Text>
          {data?.workLogs.length === 0 && (
            <Text style={s.text}>No work logged yet.</Text>
          )}
          {data?.workLogs.slice(0, 5).map((log) => (
            <View style={s.card} key={log.id}>
              <Text style={s.label}>
                {log.log_date} · {log.shift} · {log.location_name} ·{" "}
                {log.package_name}
              </Text>
              <Text style={s.text}>{log.summary}</Text>
              <Text style={s.text}>
                {log.weather} · Crew {log.crew_count} · Equipment{" "}
                {log.equipment_count}
              </Text>
            </View>
          ))}
        </>
      )}
      {!cached && issue && (
        <>
          <Text style={s.sub}>Issues ({data?.issues.length ?? 0})</Text>
          {data?.issues.length === 0 && (
            <Text style={s.text}>No issues reported yet.</Text>
          )}
          {data?.issues.map((i) => (
            <View key={i.id} style={s.card}>
              <Text style={s.label}>
                {i.code} · {i.severity} · {i.status}
              </Text>
              <Text style={s.sub}>{i.title}</Text>
              <Text style={s.text}>{i.description}</Text>
            </View>
          ))}
        </>
      )}
    </>
  );
}
