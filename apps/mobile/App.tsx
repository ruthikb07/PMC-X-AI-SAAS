import React, { useEffect, useRef, useState } from "react";
import {
  View,
  Text,
  ScrollView,
  Pressable,
  Image,
  StatusBar,
  Alert,
  AppState,
  DeviceEventEmitter,
  Keyboard,
  KeyboardAvoidingView,
  Linking,
  BackHandler,
} from "react-native";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";
import * as SecureStore from "expo-secure-store";
import * as Crypto from "expo-crypto";
import { captureFieldPhoto } from "./field-photo";
import Inspections from "./Inspections";
import Defects from "./Defects";
import SafetyObservations from "./SafetyObservations";
import WorkPermits from "./WorkPermits";
import Incidents from "./Incidents";
import SnagRepairs from "./SnagRepairs";
import { assignedSnags } from "./snag-repair";
import type { SnagRegister } from "../../packages/contracts/snag-lists";
import { sendQueuedRow } from "./queued-delivery";
import { configureBackgroundDelivery } from "./background-delivery";
import NetInfo from "@react-native-community/netinfo";
import type {
  Workspace as SharedWorkspace,
  Overview,
  Project as SharedProject,
  Task,
} from "../../packages/contracts/views";
import * as store from "./store";
import { report as reportInput } from "../../packages/contracts/input";
import { useDocumentBack } from "./document-back";
import DeleteAccount from "./DeleteAccount";
import Drawings from "./Drawings";
import DocumentPreview from "./DocumentPreview";
import ContractorInbox from "./ContractorInbox";
import Warranties from "./Warranties";
import Certificates from "./Certificates";
import ReviewInbox from "./ReviewInbox";
import Notifications from "./Notifications";
import SiteExecution from "./SiteExecution";
import {
  origin,
  webOrigin,
  originError,
  api,
  authenticationFailure,
  observeAuthentication,
  serviceUnavailable,
  type Session,
} from "./api";
import { Btn, Input, s } from "./field-ui";
import Measurements from "./Measurements";
import FieldHelp from "./FieldHelp";
import Materials from "./Materials";
import Receiving from "./Receiving";
import BatchHistory from "./BatchHistory";
import Requisitions from "./Requisitions";
import Attendance from "./Attendance";
import {
  SUPPORTED_TRANSCRIPT_LANGUAGES,
  captureAndroidSpeech,
  requestSpeechModel,
  evaluateSpeechDraft,
  type TranscriptLanguage,
} from "./speech-dictation";
import {
  capabilities,
  hasCapability,
  type ProjectCapability,
  type ProjectRole,
} from "../../packages/contracts/roles";
type Project = Omit<SharedProject, "role"> & { role: ProjectRole };
type Workspace = Omit<SharedWorkspace, "projects"> & { projects: Project[] };
type Page =
  | "Today"
  | "Notifications"
  | "Site execution"
  | "Review inbox"
  | "Tasks"
  | "Capture"
  | "Documents"
  | "Warranties"
  | "Certificates"
  | "Account"
  | "Measurements"
  | "Materials"
  | "Requisitions"
  | "Attendance"
  | "Inspections"
  | "Defects"
  | "Safety observations"
  | "Work permits"
  | "Incidents"
  | "Snag repairs"
  | "Receiving"
  | "Batch history";
const fieldGroups: { title: string; tools: [Page, string][] }[] = [
  {
    title: "People and progress",
    tools: [
      ["Attendance", "Open attendance"],
      ["Measurements", "Open measurements"],
    ],
  },
  {
    title: "Quality and safety",
    tools: [
      ["Inspections", "Open inspections"],
      ["Defects", "Open field defects"],
      ["Snag repairs", "Open snag repairs"],
      ["Work permits", "Open work permits"],
      ["Safety observations", "Open safety observations"],
      ["Incidents", "Open incident reports"],
    ],
  },
  {
    title: "Materials and deliveries",
    tools: [
      ["Materials", "Open materials"],
      ["Requisitions", "Open requisitions"],
      ["Receiving", "Open receiving"],
      ["Batch history", "Open batch history"],
    ],
  },
];
const toolTerms: Partial<Record<Page, string>> = {
  Receiving: "log record delivery delivered goods received GRN stock",
  Requisitions: "ask more request order supplies",
  "Batch history": "lot trace stock delivery",
  Attendance: "who worked today people crew worker time shift labour labor",
  Measurements: "bill quantity measure progress",
  "Safety observations": "hazard danger risk",
  "Work permits": "permit clearance",
  Inspections: "check quality checklist",
  Incidents: "injury accident near miss",
  Defects: "defect damage problem",
  "Snag repairs": "punch fix repair",
  Materials: "supply items product specification",
};
const pageCapabilities: Partial<Record<Page, ProjectCapability>> = {
  Inspections: "quality",
  Defects: "quality",
  Incidents: "quality",
  "Snag repairs": "quality",
  "Work permits": "quality",
  "Safety observations": "quality",
  Receiving: "procurement",
  Requisitions: "procurement",
  Materials: "procurement",
  "Batch history": "procurement",
  Measurements: "commercial",
  Attendance: "field",
  "Site execution": "field",
  Warranties: "field",
  Certificates: "field",
};
export function mobilePageAllowed(role: ProjectRole | undefined, page: Page) {
  if (page === "Account" || page === "Today") return true;
  if (!role) return false;
  if (page === "Tasks") return hasCapability(role, "overview");
  if (page === "Documents") return hasCapability(role, "issuedDocuments");
  if (page === "Review inbox") return role === "manager";
  if (page === "Capture") return hasCapability(role, "field");
  if (page === "Notifications")
    return role !== "client_viewer" && hasCapability(role, "overview");
  const capability = pageCapabilities[page];
  return (
    !!capability &&
    (hasCapability(role, capability) || hasCapability(role, "field"))
  );
}
function lostProjectAccess(
  previous: ProjectRole,
  next: ProjectRole | undefined,
) {
  return (
    !next ||
    capabilities[previous]?.some(
      (capability) => !hasCapability(next, capability),
    )
  );
}

type IssuedRevision = {
  id: string;
  name: string;
  revision: number;
  page_count: number | null;
};
function IssuedDocuments({
  project,
  session,
}: {
  project: string;
  session: Session;
}) {
  const [rows, setRows] = useState<IssuedRevision[]>([]);
  const [opened, setOpened] = useState<IssuedRevision | null>(null);
  useDocumentBack(!!opened, () => setOpened(null));
  const [message, setMessage] = useState("Loading issued drawings�");
  const [attempt, refresh] = useState(0);
  const path = "/v1/projects/" + project + "/documents";
  useEffect(() => {
    const controller = new AbortController();
    setRows([]);
    setOpened(null);
    setMessage("Loading issued drawings�");
    api<IssuedRevision[]>(
      path + "?includePdf=true",
      session,
      undefined,
      controller.signal,
    )
      .then(({ data }) => {
        if (controller.signal.aborted) return;
        setRows(data);
        setMessage(data.length ? "" : "No issued drawings.");
      })
      .catch((error) => {
        if (!controller.signal.aborted) setMessage(error.message);
      });
    return () => controller.abort();
  }, [path, session, attempt]);
  return (
    <View>
      <Text style={s.sub}>Issued drawings</Text>
      {!!message && <Text style={s.text}>{message}</Text>}
      <Btn onPress={() => refresh((n) => n + 1)}>Refresh issued drawings</Btn>
      {rows.map((row) => (
        <Btn key={row.id + ":" + row.revision} onPress={() => setOpened(row)}>
          {row.name + " � Rev " + row.revision}
        </Btn>
      ))}
      {opened && (
        <DocumentPreview
          key={opened.id + ":" + opened.revision}
          path={origin + path + "/" + opened.id + "/" + opened.revision}
          token={session.token}
          name={opened.name}
          revision={opened.revision}
          pages={opened.page_count}
        />
      )}
    </View>
  );
}
// Derive the date at capture time. The last project snapshot may be days old offline.
export function reportDay(timeZone?: string, now = new Date()) {
  if (timeZone) {
    try {
      const parts = new Intl.DateTimeFormat("en-US", {
        timeZone,
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
      }).formatToParts(now);
      return ["year", "month", "day"]
        .map((part) => parts.find((v) => v.type === part)!.value)
        .join("-");
    } catch {
      // Unsupported zone on older devices. Ask for the site date explicitly.
      return "";
    }
  }
  // Legacy snapshots had no time zone. Leave this editable and show a reminder.
  return [
    now.getFullYear(),
    String(now.getMonth() + 1).padStart(2, "0"),
    String(now.getDate()).padStart(2, "0"),
  ].join("-");
}
function draftLabel(row: store.Saved, overview: Overview | null) {
  if (row.task.startsWith(store.incidentPrefix))
    return "Incident " + (JSON.parse(row.body).reference || "Untitled");
  if (row.task.startsWith(store.safetyPrefix))
    return "Hazard " + (JSON.parse(row.body).hazard || "Untitled");
  if (row.task.startsWith(store.defectPrefix))
    return "Defect " + (JSON.parse(row.body).title || "Untitled");
  if (row.task.startsWith(store.inspectionPrefix)) {
    const d = JSON.parse(
      row.body,
    ) as import("./inspection-draft").InspectionDraft;
    return "Inspection " + (d.area || d.checklist.code);
  }
  if (row.task.startsWith(store.attendancePrefix))
    return (
      "Attendance " +
      row.task.slice(store.attendancePrefix.length).replace(":", " · ")
    );
  const workflow = store.queuedWorkflow(row.task);
  return workflow.path === "/reports"
    ? (overview?.tasks.find((t) => t.id === row.task)?.name ?? "Daily report")
    : workflow.label;
}
export default function App() {
  return (
    <SafeAreaProvider>
      <FieldApp />
    </SafeAreaProvider>
  );
}
export function fieldBackDestination(
  keyboardOpen: boolean,
  page: Page,
  editing: boolean,
) {
  if (keyboardOpen) return "keyboard";
  if (page === "Capture" && editing) return "Tasks";
  return page === "Today" ? null : "Today";
}
function FieldApp() {
  const [session, setSession] = useState<Session | null>(null),
    current = useRef<Session | null>(null);
  const [ws, setWs] = useState<Workspace | null>(null),
    [project, setProject] = useState<Project | null>(null),
    [overview, setOverview] = useState<Overview | null>(null);
  const selected = useRef(""),
    [requestedPage, setPage] = useState<Page>("Today"),
    [message, setMessage] = useState(""),
    [online, setOnline] = useState(false),
    [serviceReachable, setServiceReachable] = useState(false);
  const syncAvailable = online && serviceReachable;
  const role = overview?.role ?? project?.role;
  const allowed = (target: Page) => mobilePageAllowed(role, target);
  const page = allowed(requestedPage) ? requestedPage : "Today";
  const [pendingMfa, setPendingMfa] = useState<Session | null>(null),
    [factor, setFactor] = useState("");
  const [email, setEmail] = useState(""),
    [password, setPassword] = useState(""),
    [name, setName] = useState(""),
    [register, setRegister] = useState(false),
    [recoverMode, setRecoverMode] = useState(false),
    [recoveryToken, setRecoveryToken] = useState(""),
    [newPassword, setNewPassword] = useState(""),
    [code, setCode] = useState("");
  const [draft, setDraft] = useState<store.Draft | null>(null),
    [saved, setSaved] = useState<store.Saved[]>([]),
    [working, setWorking] = useState(true),
    [lastSyncAt, setLastSyncAt] = useState<string | null>(null),
    [speechLang, setSpeechLang] = useState<TranscriptLanguage>("en"),
    [speechNote, setSpeechNote] = useState(""),
    [speechStatus, setSpeechStatus] = useState(
      "On-device voice/text draft ready; manual entry always works offline.",
    );
  const writes = useRef(Promise.resolve()),
    syncing = useRef(false),
    pendingSync = useRef<(() => Promise<void>) | null>(null),
    draftSeq = useRef(0);
  const [expanded, setExpanded] = useState("");
  const [voiceOpen, setVoiceOpen] = useState(false);
  const [reportErrors, setReportErrors] = useState<Record<string, string>>({});
  function reportError(key: string) {
    return reportErrors[key] ? (
      <Text
        accessibilityRole="alert"
        accessibilityLiveRegion="polite"
        style={s.notice}
      >
        {reportErrors[key]}
      </Text>
    ) : null;
  }
  const [toolQuery, setToolQuery] = useState("");
  const [siteStart, setSiteStart] = useState<
    "Diary" | "Issues" | "Instructions"
  >("Diary");
  function openSite(section: "Diary" | "Issues" | "Instructions") {
    setSiteStart(section);
    setPage("Site execution");
  }
  const [missingModel, setMissingModel] = useState(false);
  const [modelBusy, setModelBusy] = useState(false);
  useEffect(() => {
    if (!modelBusy) return;
    const listener = DeviceEventEmitter.addListener(
      "ConstructionSpeechModelProgress",
      (p: number) => setSpeechStatus("Downloading language pack: " + p + "%"),
    );
    return () => listener.remove();
  }, [modelBusy]);
  const [keyboardOpen, setKeyboardOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  useEffect(() => {
    const shown = Keyboard.addListener("keyboardDidShow", () =>
      setKeyboardOpen(true),
    );
    const hidden = Keyboard.addListener("keyboardDidHide", () =>
      setKeyboardOpen(false),
    );
    return () => {
      shown.remove();
      hidden.remove();
    };
  }, []);
  useEffect(() => {
    if (!session) return;
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      const dest = fieldBackDestination(Keyboard.isVisible(), page, !!draft);
      if (dest === "keyboard") {
        Keyboard.dismiss();
        return true;
      }
      if (!dest) return false;
      if (dest === "Tasks") {
        const ss = session;
        void writes.current
          .then(() => {
            if (valid(ss)) {
              setDraft(null);
              setPage("Tasks");
            }
          })
          .catch(() => setMessage("Could not save this draft. Try again."));
      } else setPage(dest);
      return true;
    });
    return () => sub.remove();
  }, [session, page, !!draft]);
  useEffect(() => {
    if (page !== "Account") setDeleting(false);
  }, [page]);
  const valid = (ss: Session) => ss.token === current.current?.token;
  const [backgroundScheduled, setBackgroundScheduled] = useState(false);
  useEffect(() => {
    if (!session || !ws) {
      setBackgroundScheduled(false);
      return;
    }
    let currentScreen = true;
    void configureBackgroundDelivery(true).then(
      (scheduled) => {
        if (currentScreen) setBackgroundScheduled(scheduled);
      },
      () => {
        if (currentScreen) setBackgroundScheduled(false);
      },
    );
    return () => {
      currentScreen = false;
    };
  }, [session, ws]);
  async function reloadQueue(ss: Session) {
    const rows = await store.drafts(ss.owner);
    if (valid(ss)) setSaved(rows);
  }
  // Offline autosaves do not trigger a network sync. Refresh after leaving an editor.
  useEffect(() => {
    if (page !== "Today" || !session) return;
    let active = true;
    void writes.current
      .then(async () => {
        if (active && valid(session)) await reloadQueue(session);
      })
      .catch(() => {
        if (active && valid(session))
          setMessage("Could not refresh saved work. Try again.");
      });
    return () => {
      active = false;
    };
  }, [page, session]);
  const checkingSignOut = useRef(false);
  async function requestSignOut(ss: Session) {
    if (checkingSignOut.current || !valid(ss)) return;
    checkingSignOut.current = true;
    try {
      // The Today list can be stale or filtered by the active project's role.
      const pending = writes.current;
      let warning = "";
      try {
        await pending;
        const rows = await store.drafts(ss.owner);
        if (rows.length || pending !== writes.current)
          warning =
            "Signing out deletes drafts and unsent entries for all your projects on this device. Keep working to review or send them first.";
      } catch {
        warning =
          "We couldn’t check your saved work. Signing out may delete drafts and unsent entries on this device.";
      }
      if (!valid(ss)) return;
      if (!warning) return await signOut(ss);
      Alert.alert(
        "Delete unsent work?",
        warning,
        [
          { text: "Keep working", style: "cancel" },
          {
            text: "Delete and sign out",
            style: "destructive",
            onPress: safely(() => signOut(ss)),
          },
        ],
        { cancelable: true },
      );
    } finally {
      checkingSignOut.current = false;
    }
  }
  async function signOut(ss: Session) {
    if (!valid(ss)) return;
    // Lock and mark cleanup before attempting the remote request, even offline.
    let offlineRevoke = false;
    const cleanup = clear(ss);
    try {
      await api("/api/auth/sign-out", ss, {});
    } catch (error) {
      if ((error as { code?: string }).code !== "NETWORK_UNAVAILABLE")
        throw error;
      offlineRevoke = true;
    } finally {
      await cleanup;
    }
    if (offlineRevoke)
      setMessage("Signed out on this device and cleared local data.");
  }
  async function clear(
    ss: Session,
    reason: "wipe" | "expired" | "mfa" | { projects: string[] } = "wipe",
  ) {
    if (!valid(ss)) return;
    current.current = null;
    setWorking(true);
    setSession(null);
    setToolQuery("");
    setExpanded("");
    setPendingMfa(null);
    setFactor("");
    setWs(null);
    setProject(null);
    setOverview(null);
    setDraft(null);
    setSaved([]);
    setLastSyncAt(null);
    setServiceReachable(false);
    setEmail("");
    setPassword("");
    setName("");
    setCode("");
    setMessage("");
    setRegister(false);
    setDeleting(false);
    setRecoverMode(false);
    setRecoveryToken("");
    setNewPassword("");
    setSpeechNote("");
    draftSeq.current++;
    selected.current = "";
    setPage("Today");
    try {
      if (typeof reason === "object") {
        // Keep the cleanup marker until the encrypted transaction succeeds.
        // A restart must finish this before reading any cached workspace.
        await SecureStore.setItemAsync(
          "field-pending-cleanup",
          JSON.stringify({ owner: ss.owner, projects: reason.projects }),
        );
        await writes.current.catch(() => {});
        await finishCleanup();
        setMessage(
          "Project access changed. Sign in again. Other projects’ unsent work is saved.",
        );
        return;
      }
      if (reason !== "wipe") {
        await SecureStore.setItemAsync("field-owner", ss.owner);
        await SecureStore.deleteItemAsync("field-session");
        await configureBackgroundDelivery(false).catch(() => false);
        await writes.current.catch(() => {});
        if (reason === "mfa") setPendingMfa(ss);
        setMessage(
          "Sign in again to resume synchronization. Your unsent work is saved.",
        );
        return;
      }
      await SecureStore.setItemAsync("field-pending-cleanup", ss.owner);
      await writes.current.catch(() => {});
      await finishCleanup();
      setMessage("Device data cleared.");
    } finally {
      setWorking(false);
    }
  }
  async function finishCleanup() {
    const owner = await SecureStore.getItemAsync("field-pending-cleanup");
    if (!owner) return;
    await SecureStore.deleteItemAsync("field-session");
    await configureBackgroundDelivery(false).catch(() => false);
    if (owner.startsWith("{")) {
      const pending: { owner: string; projects: string[] } = JSON.parse(owner);
      if (
        !pending.owner ||
        !Array.isArray(pending.projects) ||
        !pending.projects.length ||
        pending.projects.some((id) => !id)
      )
        throw Error("Unable to check saved project access.");
      for (const id of pending.projects)
        await store.purge(pending.owner, id, true);
      await SecureStore.setItemAsync("field-owner", pending.owner);
    } else {
      await store.purge(owner);
      await SecureStore.deleteItemAsync("field-owner");
    }
    await SecureStore.deleteItemAsync("field-paused-token");
    await SecureStore.deleteItemAsync("field-pending-cleanup");
  }
  async function select(ss: Session, p: Project) {
    if (!valid(ss)) return;
    if (selected.current !== p.id) {
      setToolQuery("");
      setExpanded("");
    }
    selected.current = p.id;
    setProject(p);
    setOverview(null);
    setDraft(null);
    const show = (v: Overview | null) => {
      if (valid(ss) && selected.current === p.id) setOverview(v);
    };
    const snapshot = await store.cached<Overview>(ss.owner, p.id);
    if (snapshot?.role === p.role) show(snapshot);
    try {
      const { data } = await api<Overview>("/v1/projects/" + p.id, ss);
      if (valid(ss)) {
        if (lostProjectAccess(p.role, data.role))
          await store.purge(ss.owner, p.id);
        if (!valid(ss)) return;
        await store.cache(ss.owner, p.id, data);
        show(data);
      }
    } catch (e) {
      if (await handleFactorRequest(ss, e)) return;
      if ([403, 404].includes((e as { status: number }).status)) {
        await clear(ss, { projects: [p.id] });
        throw Error(
          "Project access changed. Sign in again. Other projects’ unsent work is saved.",
        );
      }
      setMessage("Showing saved project data.");
    }
  }
  async function load(ss: Session) {
    if (
      ss.until <= Date.now() ||
      (await SecureStore.getItemAsync("field-paused-token")) === ss.token
    ) {
      await clear(ss, "expired");
      throw Error("Session expired. Sign in again.");
    }
    let w = await store.cached<Workspace>(ss.owner, "workspace");
    let fresh: Workspace | undefined;
    try {
      fresh = (await api<Workspace>("/v1/workspace", ss)).data;
    } catch (e) {
      if (valid(ss) && (e as Error).message === serviceUnavailable)
        setServiceReachable(false);
      if (await handleFactorRequest(ss, e)) return;
      if (!w) throw e;
    }
    if (fresh && valid(ss)) {
      setServiceReachable(true);
      const authorized = new Map(fresh.projects.map((p) => [p.id, p.role]));
      const revoked =
        w?.projects.filter((previous) =>
          lostProjectAccess(previous.role, authorized.get(previous.id)),
        ) ?? [];
      try {
        for (const previous of revoked)
          await store.purge(ss.owner, previous.id);
      } catch {
        await clear(ss, { projects: revoked.map((p) => p.id) });
        throw Error("Project access changed. Sign in again.");
      }
      w = fresh;
      if (valid(ss)) await store.cache(ss.owner, "workspace", fresh);
    }
    if (!valid(ss) || !w) return;
    setWs(w);
    await reloadQueue(ss);
    const p =
      w.projects.find((x) => x.id === selected.current) ?? w.projects[0];
    if (p) await select(ss, p);
    else {
      selected.current = "";
      setProject(null);
      setOverview(null);
      setDraft(null);
      setPage("Account");
    }
  }
  function safely(fn: () => Promise<void>) {
    return () => {
      setMessage("");
      fn().catch((e) => setMessage(e.message));
    };
  }
  useEffect(() => {
    if (!origin) {
      setMessage(originError);
      setWorking(false);
      return;
    }
    const unsubscribeAuth = observeAuthentication(handleFactorRequest);
    finishCleanup()
      .then(() => SecureStore.getItemAsync("field-session"))
      .then(async (raw) => {
        if (raw) {
          const ss = JSON.parse(raw) as Session;
          current.current = ss;
          await prepareOwner(ss);
          await load(ss);
          if (valid(ss)) setSession(ss);
        }
      })
      .catch((e) => setMessage(e.message))
      .finally(() => setWorking(false));
    const unsubscribeNet = NetInfo.addEventListener((state) =>
      setOnline(
        state.isConnected === true && state.isInternetReachable !== false,
      ),
    );
    return () => {
      unsubscribeAuth();
      unsubscribeNet();
    };
  }, []);
  async function sync(ss: Session) {
    if (!valid(ss)) return;
    if (syncing.current) {
      // Reconnect or a manual retry can arrive while an older request is still
      // unwinding. Coalesce clicks and re-read the outbox after it settles.
      pendingSync.current = () => sync(ss);
      return;
    }
    syncing.current = true;
    let checkingProject: string | undefined;
    try {
      await writes.current;
      let waitingForRetry = false;
      for (const row of await store.drafts(ss.owner)) {
        if (row.state !== "queued" || !valid(ss)) continue;
        try {
          const label = await sendQueuedRow(ss, row);
          if (!valid(ss)) return;
          const acknowledged = await store.delivered(ss.owner, row);
          if (acknowledged && valid(ss)) setMessage(label + " synchronized.");
        } catch (e) {
          if (!valid(ss)) return;
          if (await handleFactorRequest(ss, e)) return;
          const status = (e as { status: number }).status;
          if ([403, 404].includes(status)) {
            if (row.task.startsWith(store.snagPrefix)) {
              try {
                const { data } = await api<SnagRegister>(
                  "/v1/projects/" + row.project + "/snag-lists",
                  ss,
                );
                if (!valid(ss)) return;
                await cacheProjectSnapshot(
                  ss,
                  row.project,
                  row.project + ":snag-repairs",
                  assignedSnags(data),
                  false,
                );
                await store.markQueuedConflict(
                  ss.owner,
                  row,
                  "Assignment changed. Refresh snag repairs before continuing.",
                );
                continue;
              } catch (check) {
                if (await handleFactorRequest(ss, check)) return;
                if (
                  ![403, 404].includes((check as { status: number }).status)
                ) {
                  setMessage("Waiting to check snag assignment.");
                  waitingForRetry = true;
                  break;
                }
              }
            }
            // A denied write may reflect a changed assignment or a read-only role.
            // Only the authorized project overview can confirm loss of membership.
            checkingProject = row.project;
            await api("/v1/projects/" + row.project, ss);
            checkingProject = undefined;
            if (valid(ss))
              await store.markQueuedConflict(
                ss.owner,
                row,
                "Submission access changed. Review this entry.",
              );
            continue;
          }
          if (status === 400 || status === 409)
            await store.markQueuedConflict(ss.owner, row, (e as Error).message);
          else {
            setMessage("Waiting to retry synchronization.");
            waitingForRetry = true;
            break;
          }
        }
      }
      if (valid(ss)) {
        await reloadQueue(ss);
        if (selected.current) {
          const p = ws?.projects.find((x) => x.id === selected.current);
          if (p) {
            checkingProject = p.id;
            const result = await api<Overview>("/v1/projects/" + p.id, ss);
            checkingProject = undefined;
            if (valid(ss) && selected.current === p.id) {
              setServiceReachable(true);
              if (p.role !== result.data.role) {
                await load(ss);
                return;
              }
              await store.cache(ss.owner, p.id, result.data);
              setOverview(result.data);
              setMessage((previous) =>
                previous === serviceUnavailable ? "" : previous,
              );
            }
          }
        }
        if (valid(ss) && !waitingForRetry)
          setLastSyncAt(
            new Date().toLocaleTimeString(undefined, {
              hour: "numeric",
              minute: "2-digit",
            }),
          );
      }
    } catch (e) {
      if (valid(ss) && (e as Error).message === serviceUnavailable)
        setServiceReachable(false);
      if (await handleFactorRequest(ss, e)) return;
      if ([403, 404].includes((e as { status: number }).status)) {
        if (!checkingProject) throw e;
        await clear(ss, { projects: [checkingProject] });
        throw Error(
          "Project access changed. Sign in again. Other projects’ unsent work is saved.",
        );
      }
      throw e;
    } finally {
      syncing.current = false;
      const retry = pendingSync.current;
      pendingSync.current = null;
      if (retry) void retry().catch((e) => setMessage(e.message));
    }
  }
  useEffect(() => {
    if (!session || !ws) return;
    const tick = async () => {
      if (!valid(session) || AppState.currentState !== "active") return;
      if (
        Date.now() >= session.until ||
        (await SecureStore.getItemAsync("field-paused-token")) === session.token
      ) {
        void clear(session, "expired").catch((e) => setMessage(e.message));
        return;
      }
      if (online) void sync(session).catch((e) => setMessage(e.message));
    };
    const run = () => void tick().catch((e) => setMessage(e.message));
    run();
    const interval = setInterval(run, 30000);
    const sub = AppState.addEventListener("change", (v) => {
      if (v === "active") run();
    });
    return () => {
      clearInterval(interval);
      sub.remove();
    };
  }, [online, session, ws]);
  function cacheProjectSnapshot(
    ss: Session,
    project: string,
    key: string,
    data: unknown,
    onlySelected = true,
  ) {
    const write = writes.current
      .catch(() => {})
      .then(async () => {
        if (valid(ss) && (!onlySelected || selected.current === project))
          await store.cache(ss.owner, key, data);
      });
    writes.current = write;
    return write;
  }
  function saveWorkflowDraft(
    ss: Session,
    project: string,
    key: string,
    draft: store.WorkflowDraft,
    queue: boolean,
  ) {
    const write = writes.current
      .catch(() => {})
      .then(async () => {
        if (!valid(ss) || selected.current !== project || !allowed(page))
          throw Error("Session or project access changed.");
        await store.saveOutbox(ss.owner, project, key, draft);
        if (queue)
          await store.transition(ss.owner, project, key, "draft", "queued");
      });
    writes.current = write;
    return write;
  }
  async function editSiteEntries(
    ss: Session,
    id: string,
    edit: () => Promise<void>,
    deliver = false,
  ) {
    const write = writes.current
      .catch(() => {})
      .then(async () => {
        if (
          !valid(ss) ||
          selected.current !== id ||
          !allowed("Site execution") ||
          !overview ||
          overview.archived
        )
          throw Error("Project access changed.");
        await edit();
      });
    writes.current = write;
    await write;
    // The local commit has succeeded. A subsequent refresh failure must
    // not invite a duplicate submit of the same entry.
    if (!valid(ss)) return;
    await reloadQueue(ss)
      .then(() => {
        if (deliver && online && valid(ss))
          void sync(ss).catch((e) => setMessage(e.message));
      })
      .catch((e) => setMessage(e.message));
  }
  async function finishQueued(ss: Session) {
    setPage("Today");
    await reloadQueue(ss);
    if (online) await sync(ss);
  }
  async function handleFactorRequest(ss: Session, error: unknown) {
    const reason = authenticationFailure(error);
    if (!reason) return false;
    if (valid(ss)) await clear(ss, reason);
    return true;
  }
  async function reconcileDenial(ss: Session, projectId?: string) {
    if (!valid(ss)) return;
    try {
      const { data } = await api<Workspace>("/v1/workspace", ss);
      if (!valid(ss)) return;
      if (projectId && !data.projects.some((p) => p.id === projectId)) {
        await clear(ss, { projects: [projectId] });
        return;
      }
      await load(ss);
      if (valid(ss)) setMessage("Access to this resource was denied.");
    } catch (error) {
      if (!(await handleFactorRequest(ss, error)) && valid(ss))
        setMessage((error as Error).message);
    }
  }
  async function prepareOwner(ss: Session) {
    const owner = await SecureStore.getItemAsync("field-owner");
    const previousOwners = owner
      ? owner === ss.owner
        ? []
        : [owner]
      : await store.otherOwners(ss.owner);
    for (const previous of previousOwners) {
      await SecureStore.setItemAsync("field-pending-cleanup", previous);
      await finishCleanup();
    }
    await SecureStore.setItemAsync("field-owner", ss.owner);
  }
  async function finishSignIn(ss: Session) {
    await prepareOwner(ss);
    await SecureStore.deleteItemAsync("field-paused-token");
    await SecureStore.setItemAsync("field-session", JSON.stringify(ss));
    setRegister(false);
    setPendingMfa(null);
    setFactor("");
    setPassword("");
    current.current = ss;
    await load(ss);
    if (valid(ss)) setSession(ss);
  }
  async function verifySignIn() {
    if (!pendingMfa) return;
    setWorking(true);
    try {
      await api("/v1/security/mfa/challenge", pendingMfa, { code: factor });
      await finishSignIn(pendingMfa);
    } catch (error) {
      if (authenticationFailure(error) === "expired") setPendingMfa(null);
      throw error;
    } finally {
      setWorking(false);
    }
  }
  async function auth() {
    setWorking(true);
    try {
      await finishCleanup();
      const result = await api<{ user: { id: string } }>(
        "/api/auth/" + (register ? "sign-up/email" : "sign-in/email"),
        null,
        register ? { email, password, name } : { email, password },
      );
      if (!result.token) throw Error("No native session returned.");
      const ss = {
        owner: result.data.user.id,
        token: result.token,
        until: Date.now() + 86400000,
      };
      const { data } = await api<{ challengeRequired: boolean }>(
        "/v1/security/session",
        ss,
      );
      if (data.challengeRequired) {
        await prepareOwner(ss);
        setPendingMfa(ss);
      } else await finishSignIn(ss);
    } finally {
      setWorking(false);
    }
  }
  async function requestRecovery() {
    setWorking(true);
    try {
      const res = await api<{ accepted: boolean; message: string }>(
        "/v1/security/recovery/request",
        null,
        { email: email.trim() },
      );
      setMessage(res.data.message);
    } finally {
      setWorking(false);
    }
  }
  async function confirmRecovery() {
    setWorking(true);
    try {
      const res = await api<{ recovered: boolean; revokedSessions: number }>(
        "/v1/security/recovery/confirm",
        null,
        { token: recoveryToken.trim(), newPassword },
      );
      setRecoveryToken("");
      setNewPassword("");
      setRecoverMode(false);
      setMessage(
        `Password updated (${res.data.revokedSessions} session(s) revoked). Sign in with your new password.`,
      );
    } finally {
      setWorking(false);
    }
  }
  async function edit(t: Task, corrects?: string, expected?: store.Saved) {
    if (!session || !project || !allowed("Capture")) return;
    await writes.current;
    const row = (await store.drafts(session.owner)).find(
      (x) => x.project === project.id && x.task === t.id,
    );
    if (!valid(session) || selected.current !== project.id) return;
    if (expected && (row?.state !== "draft" || row.body !== expected.body)) {
      await reloadQueue(session);
      setMessage("This entry changed. Check Today and try again.");
      return;
    }
    if (row && row.state !== "draft") {
      setMessage(
        "This report is " + row.state + ". See synchronization status.",
      );
      return;
    }
    if (row && corrects) {
      setMessage(
        "Finish the existing draft for this task before starting a correction.",
      );
      return;
    }
    draftSeq.current++;
    setVoiceOpen(false);
    setSpeechNote("");
    setMissingModel(false);
    setSpeechStatus(
      "On-device voice/text draft ready; manual entry always works offline.",
    );
    setReportErrors({});
    setDraft(
      row
        ? JSON.parse(row.body)
        : {
            corrects,
            operation: Crypto.randomUUID(),
            task_id: t.id,
            work_date: reportDay(overview?.reportingTimezone),
            quantity: "",
            notes: "",
            photo: "",
          },
    );
    setPage("Capture");
  }
  function update(patch: Partial<store.Draft>) {
    if (
      !session ||
      !project ||
      !draft ||
      !allowed("Capture") ||
      !valid(session) ||
      selected.current !== project.id
    )
      return;
    draftSeq.current++;
    setReportErrors((previous) => {
      const next = { ...previous };
      for (const key of Object.keys(patch)) delete next[key];
      return next;
    });
    const next = { ...draft, ...patch };
    setDraft(next);
    writes.current = writes.current
      .catch(() => {})
      .then(() => store.save(session.owner, project.id, next));
    void writes.current.catch((e) =>
      setMessage("Draft could not be saved: " + e.message),
    );
  }
  function applyTranscriptText(transcript: string, seqAtStart?: number) {
    if (
      !session ||
      !project ||
      !draft ||
      !allowed("Capture") ||
      !valid(session) ||
      selected.current !== project.id
    )
      return;
    if (seqAtStart !== undefined && draftSeq.current !== seqAtStart) {
      setSpeechStatus(
        "Draft changed while dictation ran; kept your manual edits intact.",
      );
      return;
    }
    const clean = transcript.trim();
    if (!clean) {
      setSpeechStatus("Enter or dictate a site note to analyze.");
      return;
    }
    const activeTask = overview?.tasks.find((t) => t.id === draft.task_id);
    const analyzed = evaluateSpeechDraft(clean, activeTask?.unit);
    setSpeechNote(clean);
    setSpeechStatus(analyzed.statusMessage);
    const nextNotes = draft.notes.trim()
      ? draft.notes.trim() + " · " + clean
      : clean;
    if (analyzed.suggestedQuantity) {
      update({ quantity: analyzed.suggestedQuantity, notes: nextNotes });
    } else {
      update({ notes: nextNotes });
    }
  }
  async function dictateWorkNote() {
    if (!draft) return;
    const seq = draftSeq.current;
    setMissingModel(false);
    setSpeechStatus("Listening with on-device speech recognition…");
    const outcome = await captureAndroidSpeech(speechLang);
    if (outcome.status === "ok") {
      applyTranscriptText(outcome.transcript, seq);
      return;
    }
    if (outcome.status === "permission_denied") {
      setSpeechStatus(
        "Microphone permission denied; existing draft kept and manual entry remains available.",
      );
      return;
    }
    if (outcome.status === "unavailable") {
      if (outcome.reason === "model_missing") {
        setMissingModel(true);
        setSpeechStatus(
          "Offline language pack unavailable. Download it when connected or keep typing.",
        );
        return;
      }
      setSpeechStatus(
        "Speech recognition unavailable on this device (" +
          outcome.reason +
          "); type a quick transcript note or enter quantity manually.",
      );
      return;
    }
    setSpeechStatus("Dictation cancelled; existing draft unchanged.");
  }
  const SPEECH_LANG_ORDER: TranscriptLanguage[] = [
    "en",
    "hi",
    "ta",
    "mr",
    "es",
  ];
  async function photo() {
    const sequence = draftSeq.current;
    const value = await captureFieldPhoto();
    if (value && sequence === draftSeq.current) update({ photo: value });
  }
  async function queue() {
    if (
      !session ||
      !draft ||
      !project ||
      !allowed("Capture") ||
      !valid(session)
    )
      return;
    if (selected.current !== project.id) return;
    const parsed = reportInput.safeParse(draft);
    if (!parsed.success) {
      const errors: Record<string, string> = {};
      for (const issue of parsed.error.issues) {
        switch (issue.path[0]) {
          case "work_date":
            errors.work_date =
              "Enter a real date in YYYY-MM-DD format, for example 2026-03-15.";
            break;
          case "quantity":
            errors.quantity =
              "Enter a quantity above zero, with up to 12 digits and 3 decimal places. Use 2.25, for example.";
            break;
          case "notes":
            errors.notes = draft.notes.trim()
              ? "Shorten the site notes to 2,000 characters or fewer."
              : "Add a short note about the work.";
            break;
          case "photo":
            errors.photo = draft.photo
              ? "Retake the photograph. This image cannot be sent."
              : "Take a photograph of the work.";
            break;
          default:
            errors.report =
              "This report has an invalid reference. Check the assignment with your manager.";
        }
      }
      setReportErrors(errors);
      return;
    }
    const sequence = draftSeq.current;
    await writes.current;
    if (!valid(session) || selected.current !== project.id) return;
    if (sequence !== draftSeq.current)
      throw Error("Your report changed. Check your edits and submit again.");
    // Every edit, including the photo, already saves the draft. Submit only that exact row.
    const submit = store.queueReport(session.owner, project.id, draft);
    // Other operations wait for completion, but a rejected CAS must not
    // permanently block the editor, sign-out checks or unrelated deliveries.
    writes.current = submit.catch(() => {});
    try {
      await submit;
    } catch (error) {
      if (valid(session)) await reloadQueue(session);
      throw error;
    }
    if (!valid(session) || selected.current !== project.id) return;
    setDraft(null);
    setPage("Today");
    setMessage("Saved on this phone. Waiting to send.");
    await reloadQueue(session);
    if (online) await sync(session);
  }
  const visibleSaved = saved.filter(
    (row) =>
      role !== "client_viewer" &&
      ws?.projects.some(
        (p) => p.id === row.project && p.role !== "client_viewer",
      ),
  );
  function savedAction(row: store.Saved) {
    if (!session || row.state === "queued") return null;
    const site = ws?.projects.find((p) => p.id === row.project);
    if (!site || site.role === "client_viewer") return null;
    if (site.id !== project?.id) {
      return (
        <Btn
          onPress={safely(async () => {
            await select(session, site);
            if (valid(session) && selected.current === site.id)
              await reloadQueue(session);
          })}
        >
          {"Switch to " + site.name}
        </Btn>
      );
    }
    if (!overview || overview.archived) return null;
    const specialist = [
      [store.receiptKey, "Receiving", "Continue receipt"],
      [store.requisitionKey, "Requisitions", "Continue requisition"],
      [store.measurementKey, "Measurements", "Continue measurement"],
    ] as const;
    const tool = specialist.find(([key]) => key === row.task);
    if (tool) {
      const [, destination, label] = tool;
      if (!allowed(destination)) return null;
      if (row.state === "draft")
        return (
          <Btn tone="info" onPress={() => setPage(destination)}>
            {label}
          </Btn>
        );
    } else {
      if (
        store.queuedWorkflow(row.task).path !== "/reports" ||
        overview.role !== "engineer" ||
        !allowed("Capture")
      )
        return null;
      const task = overview.tasks.find((t) => t.id === row.task);
      if (!task) return null;
      if (row.state === "draft")
        return (
          <Btn tone="info" onPress={safely(() => edit(task, undefined, row))}>
            Continue report
          </Btn>
        );
    }
    if (row.state === "conflict") {
      return (
        <Btn
          onPress={safely(async () => {
            await writes.current;
            if (!valid(session) || selected.current !== site.id) return;
            try {
              await store.reopenConflict(session.owner, site.id, row);
            } finally {
              if (valid(session)) await reloadQueue(session);
            }
          })}
        >
          Reopen as draft
        </Btn>
      );
    }
    return null;
  }
  const toolFilter = toolQuery.trim().toLowerCase();
  const toolWords = toolFilter.match(/[\p{L}\p{N}]+/gu) ?? [];
  const keywords = toolWords.filter(
    (word) =>
      !/^(a|an|the|do|i|how|can|where|want|to|for|on|my|is|please|need)$/.test(
        word,
      ),
  );
  const toolGroups =
    page === "Today" && overview
      ? fieldGroups
          .map((group) => ({
            ...group,
            tools: group.tools.filter(([target]) => allowed(target)),
          }))
          .filter((group) => group.tools.length)
      : [];
  const results = toolGroups.flatMap((group) =>
    group.tools.filter(([target, label]) =>
      (keywords.length
        ? keywords
        : toolWords.length
          ? toolWords
          : [toolFilter]
      ).every((term) =>
        (group.title + " " + label + " " + (toolTerms[target] ?? ""))
          .toLowerCase()
          .includes(term),
      ),
    ),
  );
  // Keep unsent entries and conflict actions first. Otherwise show work
  // before the empty queue, and keep the same card when a send finishes.
  const siteTools = !!toolGroups.length && (
    <View key="site-tools" style={s.card}>
      <Text style={s.sub}>Site tools</Text>
      {!toolFilter && (
        <Text style={s.label}>
          Try “who worked today” or “report an accident”.
        </Text>
      )}
      <Input label="Find a tool" value={toolQuery} change={setToolQuery} />
      {toolFilter ? (
        <>
          {!results.length && (
            <Text accessibilityLiveRegion="polite" style={s.notice}>
              No matching tool. Try a shorter word or clear your search.
            </Text>
          )}
          {results.map(([target, label]) => (
            <Btn key={target} tone="info" onPress={() => setPage(target)}>
              {label}
            </Btn>
          ))}
          <Btn
            onPress={() => {
              setToolQuery("");
              setExpanded("");
            }}
          >
            Clear search
          </Btn>
        </>
      ) : (
        toolGroups.map(({ title, tools }) => (
          <View key={title} style={{ gap: 7 }}>
            <Btn
              expanded={expanded === title}
              tone={expanded === title ? "info" : "glass"}
              onPress={() => setExpanded(expanded === title ? "" : title)}
            >
              {title}
            </Btn>
            {expanded === title ? (
              <View
                style={{
                  flexDirection: "row",
                  flexWrap: "wrap",
                  gap: 8,
                }}
              >
                {tools.map(([target, label]) => (
                  <View key={target} style={{ flexGrow: 1, flexBasis: "46%" }}>
                    <Btn onPress={() => setPage(target)}>{label}</Btn>
                  </View>
                ))}
              </View>
            ) : (
              <Text style={s.label}>
                {tools.map(([target]) => target).join(" · ")}
              </Text>
            )}
          </View>
        ))
      )}
    </View>
  );
  const conflicts = visibleSaved.filter(
    (row) => row.state === "conflict",
  ).length;
  const tabIcons = {
    Today: "▦",
    Tasks: "☷",
    Capture: "⊙",
    Documents: "▤",
    Account: "•••",
  };
  const tabs = ["Today", "Tasks", "Capture", "Documents", "Account"] as const;
  return (
    <SafeAreaView style={s.outer}>
      <StatusBar barStyle="light-content" />
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
        <ScrollView
          key={page}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={s.body}
        >
          <View style={s.masthead}>
            <Text style={s.brand}>Construction OS</Text>
            {session && project && overview && role && (
              <FieldHelp
                key={session.owner + ":" + project.id + ":" + role + ":" + page}
                session={
                  role === "manager" || role === "engineer"
                    ? session
                    : undefined
                }
                page={page}
                project={project.id}
                role={role}
                online={syncAvailable}
                archived={!!overview.archived}
              />
            )}
            {session && (
              <Text style={[s.sync, !syncAvailable && s.offline]}>
                {syncAvailable ? "Online" : "Offline"} ·{" "}
                {visibleSaved.filter((row) => row.state === "queued").length}{" "}
                queued
              </Text>
            )}
          </View>
          <Text
            accessibilityRole="header"
            style={
              session && page === "Site execution"
                ? [s.sub, { fontSize: 24 }]
                : s.title
            }
          >
            {session
              ? page === "Site execution"
                ? "Site diary and issues"
                : page
              : pendingMfa
                ? "Verify your sign-in"
                : recoverMode
                  ? "Reset password"
                  : register
                    ? "Create account"
                    : "Field sign in"}
          </Text>
          {!!message &&
            !(
              page === "Site execution" &&
              session &&
              !syncAvailable &&
              message === serviceUnavailable
            ) && (
              <Text accessibilityLiveRegion="polite" style={s.notice}>
                {message}
              </Text>
            )}
          {!session && pendingMfa ? (
            <>
              <Input
                label="Authenticator or backup code"
                value={factor}
                change={setFactor}
                secret
              />
              <Btn disabled={working} onPress={safely(verifySignIn)}>
                Verify sign-in
              </Btn>
              <Btn
                disabled={working}
                onPress={safely(async () => {
                  try {
                    await api("/api/auth/sign-out", pendingMfa, {});
                  } finally {
                    setPendingMfa(null);
                    setFactor("");
                  }
                })}
              >
                Cancel sign-in
              </Btn>
            </>
          ) : !session && recoverMode ? (
            <>
              <Input label="Email" value={email} change={setEmail} />
              <Btn
                disabled={working || !email.trim()}
                onPress={safely(requestRecovery)}
              >
                Send recovery token
              </Btn>
              <Input
                label="Recovery token"
                value={recoveryToken}
                change={setRecoveryToken}
              />
              <Input
                label="New password"
                value={newPassword}
                change={setNewPassword}
                secret
              />
              <Btn
                disabled={
                  working || !recoveryToken.trim() || newPassword.length < 12
                }
                onPress={safely(confirmRecovery)}
              >
                Confirm password reset
              </Btn>
              <Btn
                disabled={working}
                onPress={() => {
                  setRecoverMode(false);
                  setMessage("");
                }}
              >
                Back to sign in
              </Btn>
            </>
          ) : !session ? (
            <>
              {register && (
                <Input label="Full name" value={name} change={setName} />
              )}
              <Input label="Email" value={email} change={setEmail} />
              <Input
                label="Password"
                value={password}
                change={setPassword}
                secret
              />
              <Btn
                tone="primary"
                disabled={working || !origin}
                onPress={safely(auth)}
              >
                {register ? "Create account" : "Sign in"}
              </Btn>
              <Btn onPress={() => setRegister(!register)}>
                {register ? "Use existing account" : "Register account"}
              </Btn>
              {!register && (
                <Btn
                  disabled={working}
                  onPress={() => {
                    setRecoverMode(true);
                    setMessage("");
                  }}
                >
                  Forgot password
                </Btn>
              )}
            </>
          ) : (
            <>
              <Text style={s.label}>
                {project?.name ?? "Select a project"}
                {online ? "" : " · Offline"}
              </Text>
              {page === "Account" && (
                <>
                  <Text style={s.text}>{ws?.user.email}</Text>
                  <ContractorInbox
                    key={session.owner}
                    session={session}
                    online={online}
                  />
                  {ws?.projects.length === 0 && (
                    <Text style={s.text}>
                      To start your own project, sign in to the web app with
                      this email and create a project. Then refresh your
                      projects here.
                    </Text>
                  )}
                  {ws?.projects.map((p) => (
                    <Btn
                      key={p.id}
                      onPress={safely(async () => {
                        await select(session, p);
                        setPage("Today");
                      })}
                    >
                      {p.company + " / " + p.name}
                    </Btn>
                  ))}
                  <Btn
                    disabled={!online || working}
                    onPress={safely(() => load(session))}
                  >
                    Refresh projects
                  </Btn>
                  <Text style={s.text}>
                    Joining someone else’s project? Ask its manager to create an
                    invitation for the email shown above.
                  </Text>
                  <Input
                    label="Invitation code"
                    value={code}
                    change={setCode}
                  />
                  <Btn
                    disabled={!online || working || !code.trim()}
                    onPress={safely(async () => {
                      await api("/v1/join", session, { code: code.trim() });
                      setCode("");
                      await load(session);
                    })}
                  >
                    Join project
                  </Btn>
                  <Btn
                    onPress={safely(async () => {
                      await Linking.openURL(webOrigin + "/privacy");
                    })}
                  >
                    Privacy policy
                  </Btn>
                  <Btn onPress={() => setDeleting(true)}>Delete account</Btn>
                  {deleting && ws && (
                    <DeleteAccount
                      email={ws.user.email}
                      owner={session.owner}
                      onCancel={() => setDeleting(false)}
                      onDeleted={async () => {
                        await clear(session);
                        setMessage("Account deleted and local data cleared.");
                      }}
                    />
                  )}
                  <Btn onPress={safely(() => requestSignOut(session))}>
                    Sign out and clear device data
                  </Btn>
                </>
              )}
              {page === "Today" && (
                <>
                  {overview?.archived && (
                    <Text style={s.notice}>
                      Archived project · Read-only (
                      {overview.archiveReason ?? "Locked"})
                    </Text>
                  )}
                  {!!conflicts && (
                    <Text accessibilityLiveRegion="polite" style={s.notice}>
                      {conflicts === 1
                        ? "1 entry needs"
                        : String(conflicts) + " entries need"}{" "}
                      your attention. Review the sync list below.
                    </Text>
                  )}
                  <View style={s.card}>
                    <View
                      style={{
                        flexDirection: "row",
                        justifyContent: "space-between",
                        alignItems: "center",
                      }}
                    >
                      <Text style={s.sub}>Assigned work</Text>
                      <Text style={[s.big, { fontSize: 23, color: "#9BDFFA" }]}>
                        {overview?.tasks.length ?? "—"}
                      </Text>
                    </View>
                    {overview?.tasks.length === 0 && (
                      <Text style={s.label}>No tasks assigned yet.</Text>
                    )}
                    {overview?.tasks[0] && (
                      <View>
                        <Text style={s.text}>{overview.tasks[0].name}</Text>
                        {overview.tasks[0].location && (
                          <Text style={s.label}>
                            {overview.tasks[0].package} ·{" "}
                            {overview.tasks[0].location}
                          </Text>
                        )}
                      </View>
                    )}
                    <Btn tone="primary" onPress={() => setPage("Tasks")}>
                      Open tasks
                    </Btn>
                  </View>
                  {overview?.role === "manager" && (
                    <Btn tone="violet" onPress={() => setPage("Review inbox")}>
                      Open review inbox
                    </Btn>
                  )}
                  {overview && allowed("Site execution") && (
                    <View style={{ gap: 8 }}>
                      {!overview.archived && (
                        <View
                          style={{
                            flexDirection: "row",
                            flexWrap: "wrap",
                            gap: 8,
                          }}
                        >
                          <View style={{ flexBasis: "46%", flexGrow: 1 }}>
                            <Btn tone="info" onPress={() => openSite("Diary")}>
                              Record site conditions
                            </Btn>
                          </View>
                          <View style={{ flexBasis: "46%", flexGrow: 1 }}>
                            <Btn
                              tone="violet"
                              onPress={() => openSite("Issues")}
                            >
                              Report an issue
                            </Btn>
                          </View>
                        </View>
                      )}
                      <Btn onPress={() => openSite("Instructions")}>
                        Open issues &amp; site instructions
                      </Btn>
                    </View>
                  )}
                  {allowed("Notifications") &&
                    (overview?.companyId ?? project?.companyId) && (
                      <Btn onPress={() => setPage("Notifications")}>
                        Open notifications
                      </Btn>
                    )}
                  {visibleSaved.length === 0 && siteTools}
                  <Text style={s.sub}>Synchronization</Text>
                  <Text style={s.label}>
                    {syncAvailable
                      ? lastSyncAt
                        ? "Auto-sync active · Last checked at " + lastSyncAt
                        : "Auto-sync active"
                      : "Waiting for a connection"}
                  </Text>
                  <Text style={s.label}>
                    {backgroundScheduled
                      ? "Background delivery scheduled"
                      : "Automatic delivery when the app is open"}
                  </Text>
                  {visibleSaved.length === 0 && (
                    <Text style={s.text}>
                      No entries waiting on this device.
                    </Text>
                  )}
                  {visibleSaved.map((r) => (
                    <View key={r.project + r.task} style={s.card}>
                      <Text style={s.text}>
                        {draftLabel(
                          r,
                          r.project === project?.id ? overview : null,
                        )}{" "}
                        · {r.state}
                      </Text>
                      <Text style={s.label}>
                        {ws?.projects.find((p) => p.id === r.project)?.name}
                      </Text>
                      <Text style={s.label}>
                        {r.message ||
                          (r.state === "draft"
                            ? "Saved on this phone. Open it to finish."
                            : r.state === "queued"
                              ? "Waiting to send when connected."
                              : "Needs correction before sending.")}
                      </Text>
                      {r.state === "conflict" &&
                        r.task.startsWith(store.attendancePrefix) &&
                        r.project === project?.id && (
                          <Btn onPress={() => setPage("Attendance")}>
                            Review attendance conflict
                          </Btn>
                        )}
                      {r.state === "conflict" &&
                        r.task.startsWith(store.inspectionPrefix) &&
                        r.project === project?.id && (
                          <Btn onPress={() => setPage("Inspections")}>
                            Review inspection conflict
                          </Btn>
                        )}
                      {(r.state === "conflict" || r.state === "draft") &&
                        r.task.startsWith(store.sitePrefix) &&
                        r.project === project?.id &&
                        allowed("Site execution") && (
                          <Btn
                            onPress={() =>
                              openSite(
                                r.task.startsWith("site:issues:")
                                  ? "Issues"
                                  : "Diary",
                              )
                            }
                          >
                            {r.state === "draft"
                              ? "Open saved drafts"
                              : "Review site entry"}
                          </Btn>
                        )}
                      {savedAction(r)}
                      {r.state === "conflict" &&
                        r.task.startsWith(store.snagPrefix) &&
                        r.project === project?.id && (
                          <Btn onPress={() => setPage("Snag repairs")}>
                            Review snag conflict
                          </Btn>
                        )}
                      {r.state === "conflict" &&
                        r.task.startsWith(store.incidentPrefix) &&
                        r.project === project?.id && (
                          <Btn onPress={() => setPage("Incidents")}>
                            Review incident conflict
                          </Btn>
                        )}
                      {r.state === "conflict" &&
                        r.task.startsWith(store.safetyPrefix) &&
                        r.project === project?.id && (
                          <Btn onPress={() => setPage("Safety observations")}>
                            Review safety conflict
                          </Btn>
                        )}
                      {r.state === "conflict" &&
                        r.task.startsWith(store.defectPrefix) &&
                        r.project === project?.id && (
                          <Btn onPress={() => setPage("Defects")}>
                            Review defect conflict
                          </Btn>
                        )}
                    </View>
                  ))}
                  <Btn onPress={safely(() => sync(session))}>
                    Retry synchronization
                  </Btn>
                  {visibleSaved.length > 0 && siteTools}
                  {!!role &&
                    hasCapability(role, "field") &&
                    !!overview?.reports.length && (
                      <Text style={s.sub}>Report updates</Text>
                    )}
                  {overview?.reports.map((r) => (
                    <View key={r.id}>
                      <Text style={s.text}>
                        {r.task} · {r.status} {r.reason}
                      </Text>
                      {overview.role === "engineer" &&
                        ["approved", "returned"].includes(r.status) && (
                          <Btn
                            onPress={safely(async () => {
                              const t = overview.tasks.find(
                                (x) => x.id === r.task_id,
                              );
                              if (t) await edit(t, r.id);
                            })}
                          >
                            Draft correction
                          </Btn>
                        )}
                    </View>
                  ))}
                </>
              )}
              {page === "Materials" && project && overview && (
                <Materials
                  key={session.owner + project.id}
                  session={session}
                  project={project.id}
                />
              )}
              {page === "Batch history" && project && overview && (
                <BatchHistory
                  key={session.owner + project.id}
                  session={session}
                  project={project.id}
                  onDenied={() => reconcileDenial(session, project?.id)}
                />
              )}
              {page === "Inspections" && project && overview && (
                <Inspections
                  key={session.owner + project.id}
                  project={project.id}
                  session={session}
                  save={(d, queue) =>
                    saveWorkflowDraft(
                      session,
                      project.id,
                      store.inspectionPrefix + d.operation,
                      d,
                      queue,
                    )
                  }
                  cache={(key, data) =>
                    cacheProjectSnapshot(session, project.id, key, data)
                  }
                  onQueued={safely(() => finishQueued(session))}
                  onDenied={() => reconcileDenial(session, project?.id)}
                />
              )}
              {page === "Snag repairs" && project && overview && (
                <SnagRepairs
                  key={session.owner + project.id}
                  project={project.id}
                  session={session}
                  save={(d, queue) =>
                    saveWorkflowDraft(
                      session,
                      project.id,
                      store.snagPrefix + d.item,
                      d,
                      queue,
                    )
                  }
                  cache={(key, data) =>
                    cacheProjectSnapshot(session, project.id, key, data)
                  }
                  onDenied={() => reconcileDenial(session, project?.id)}
                  onQueued={safely(() => finishQueued(session))}
                />
              )}
              {page === "Site execution" && project && overview && (
                <SiteExecution
                  initialSection={siteStart}
                  key={session.owner + project.id}
                  project={project.id}
                  session={session}
                  online={syncAvailable}
                  offlineData={overview}
                  conflicts={visibleSaved.filter(
                    (r) =>
                      r.project === project.id &&
                      r.state === "conflict" &&
                      r.task.startsWith(store.sitePrefix),
                  )}
                  drafts={visibleSaved.filter(
                    (row) =>
                      row.project === project.id &&
                      row.state === "draft" &&
                      row.task.startsWith(store.sitePrefix),
                  )}
                  saveDraft={(path, body, replaces) =>
                    editSiteEntries(session, project.id, () =>
                      store.writeSiteEntry(
                        session.owner,
                        project.id,
                        path,
                        body,
                        "draft",
                        replaces,
                      ),
                    )
                  }
                  deleteDraft={(row) =>
                    editSiteEntries(session, project.id, () =>
                      store.deleteSiteEntry(session.owner, project.id, row),
                    )
                  }
                  enqueue={(path, body, replaces) =>
                    editSiteEntries(
                      session,
                      project.id,
                      () =>
                        store.writeSiteEntry(
                          session.owner,
                          project.id,
                          path,
                          body,
                          "queued",
                          replaces,
                        ),
                      true,
                    )
                  }
                  onDenied={() => void reconcileDenial(session, project?.id)}
                />
              )}
              {page === "Notifications" &&
                (overview?.companyId ?? project?.companyId) &&
                (online ? (
                  <Notifications
                    key={
                      session.owner +
                      (overview?.companyId ?? project?.companyId ?? "")
                    }
                    companyId={(overview?.companyId ?? project?.companyId)!}
                    session={session}
                    onDenied={() => void reconcileDenial(session, project?.id)}
                  />
                ) : (
                  <Text style={s.notice}>Reconnect to view notifications.</Text>
                ))}
              {page === "Review inbox" &&
                project &&
                overview?.role === "manager" &&
                (online ? (
                  <ReviewInbox
                    key={session.owner + project.id}
                    project={project.id}
                    session={session}
                    onDenied={() => void reconcileDenial(session, project?.id)}
                  />
                ) : (
                  <Text style={s.notice}>
                    Reconnect to view private review assignments.
                  </Text>
                ))}
              {page === "Work permits" && project && overview && (
                <WorkPermits
                  key={session.owner + project.id}
                  project={project.id}
                  session={session}
                  onConnected={() => {
                    if (valid(session) && selected.current === project.id)
                      setMessage((previous) =>
                        previous === serviceUnavailable ? "" : previous,
                      );
                  }}
                  onDenied={() => reconcileDenial(session, project?.id)}
                />
              )}
              {page === "Incidents" && project && overview && (
                <Incidents
                  key={session.owner + project.id}
                  project={project.id}
                  session={session}
                  save={(d, queue) =>
                    saveWorkflowDraft(
                      session,
                      project.id,
                      store.incidentPrefix + d.operation,
                      d,
                      queue,
                    )
                  }
                  cache={(key, data) =>
                    cacheProjectSnapshot(session, project.id, key, data)
                  }
                  onDenied={() => reconcileDenial(session, project?.id)}
                  onQueued={safely(() => finishQueued(session))}
                />
              )}
              {page === "Safety observations" && project && overview && (
                <SafetyObservations
                  key={session.owner + project.id}
                  project={project.id}
                  session={session}
                  save={(d, queue) =>
                    saveWorkflowDraft(
                      session,
                      project.id,
                      store.safetyPrefix + d.operation,
                      d,
                      queue,
                    )
                  }
                  cache={(key, data) =>
                    cacheProjectSnapshot(session, project.id, key, data)
                  }
                  onDenied={() => reconcileDenial(session, project?.id)}
                  onQueued={safely(() => finishQueued(session))}
                />
              )}
              {page === "Defects" && project && overview && (
                <Defects
                  key={session.owner + project.id}
                  project={project.id}
                  session={session}
                  save={(d, queue) =>
                    saveWorkflowDraft(
                      session,
                      project.id,
                      store.defectPrefix + d.operation,
                      d,
                      queue,
                    )
                  }
                  cache={(key, data) =>
                    cacheProjectSnapshot(session, project.id, key, data)
                  }
                  onQueued={safely(() => finishQueued(session))}
                  onDenied={() => reconcileDenial(session, project?.id)}
                />
              )}
              {page === "Attendance" && project && overview && (
                <Attendance
                  key={session.owner + project.id}
                  session={session}
                  project={project.id}
                  save={(draft, queue) =>
                    saveWorkflowDraft(
                      session,
                      project.id,
                      store.attendanceKey(draft.day, draft.worker),
                      draft,
                      queue,
                    )
                  }
                  cache={(key, data) =>
                    cacheProjectSnapshot(session, project.id, key, data)
                  }
                  onQueued={safely(() => finishQueued(session))}
                  onDenied={() => reconcileDenial(session, project?.id)}
                />
              )}
              {page === "Receiving" && project && overview && (
                <Receiving
                  key={session.owner + project.id}
                  project={project.id}
                  session={session}
                  save={(draft, queue) =>
                    saveWorkflowDraft(
                      session,
                      project.id,
                      store.receiptKey,
                      draft,
                      queue,
                    )
                  }
                  onQueued={safely(() => finishQueued(session))}
                  onDenied={() => reconcileDenial(session, project?.id)}
                />
              )}
              {page === "Requisitions" && project && overview && (
                <Requisitions
                  key={session.owner + project.id}
                  project={project.id}
                  session={session}
                  manager={overview.role === "manager"}
                  save={(draft, queue) =>
                    saveWorkflowDraft(
                      session,
                      project.id,
                      store.requisitionKey,
                      draft,
                      queue,
                    )
                  }
                  onQueued={safely(() => finishQueued(session))}
                  onDenied={() => reconcileDenial(session, project?.id)}
                />
              )}
              {page === "Measurements" && project && overview && (
                <Measurements
                  key={session.owner + project.id}
                  project={project.id}
                  session={session}
                  overview={overview}
                  save={(draft, queue) =>
                    saveWorkflowDraft(
                      session,
                      project.id,
                      store.measurementKey,
                      draft,
                      queue,
                    )
                  }
                  onQueued={safely(() => finishQueued(session))}
                  onDenied={() => reconcileDenial(session, project?.id)}
                />
              )}
              {(page === "Tasks" || (page === "Capture" && !draft)) && (
                <>
                  {!overview?.tasks.length && (
                    <Text style={s.text}>
                      No assigned tasks. Join a project in Account.
                    </Text>
                  )}
                  {overview?.tasks.map((t) => (
                    <View key={t.id} style={s.card}>
                      <Text style={s.label}>
                        {t.location} · {t.package}
                      </Text>
                      <Text style={s.sub}>{t.name}</Text>
                      <Text style={s.text}>
                        {t.approved} / {t.planned} {t.unit} approved
                      </Text>
                      {overview.role === "engineer" && !overview.archived && (
                        <Btn onPress={safely(() => edit(t))}>
                          Record progress
                        </Btn>
                      )}
                    </View>
                  ))}
                </>
              )}
              {page === "Capture" && draft && (
                <>
                  {draft.corrects && (
                    <Text style={s.notice}>
                      Correction · Enter the full revised quantity for this
                      report.
                    </Text>
                  )}
                  <Text style={s.sub}>
                    {overview?.tasks.find((t) => t.id === draft.task_id)?.name}
                  </Text>
                  <Btn
                    expanded={voiceOpen}
                    onPress={() => setVoiceOpen(!voiceOpen)}
                  >
                    {voiceOpen
                      ? "Hide voice tools"
                      : "Use voice or a quick note"}
                  </Btn>
                  {voiceOpen && (
                    <View style={[s.card, { padding: 10, gap: 6 }]}>
                      <Text style={s.label}>
                        Voice or quick note draft (offline OK)
                      </Text>
                      <View style={{ flexDirection: "row", gap: 8 }}>
                        <View style={{ flex: 1 }}>
                          <Btn
                            onPress={() => {
                              const nextIdx =
                                (SPEECH_LANG_ORDER.indexOf(speechLang) + 1) %
                                SPEECH_LANG_ORDER.length;
                              setSpeechLang(SPEECH_LANG_ORDER[nextIdx]);
                            }}
                          >
                            {"Speech language: " +
                              SUPPORTED_TRANSCRIPT_LANGUAGES[speechLang].label}
                          </Btn>
                        </View>
                        <View style={{ flex: 1 }}>
                          <Btn onPress={safely(dictateWorkNote)}>
                            Dictate work note
                          </Btn>
                        </View>
                      </View>
                      {missingModel && (
                        <Btn
                          disabled={modelBusy || !online}
                          onPress={safely(async () => {
                            setModelBusy(true);
                            try {
                              setSpeechStatus(
                                await requestSpeechModel(speechLang),
                              );
                            } finally {
                              setModelBusy(false);
                            }
                          })}
                        >
                          Download offline language pack
                        </Btn>
                      )}
                      <Input
                        label="Transcript or quick note"
                        value={speechNote}
                        change={setSpeechNote}
                      />
                      <Btn onPress={() => applyTranscriptText(speechNote)}>
                        Analyze transcript draft
                      </Btn>
                      {speechStatus !==
                        "On-device voice/text draft ready; manual entry always works offline." && (
                        <Text style={s.text}>{speechStatus}</Text>
                      )}
                    </View>
                  )}
                  {!overview?.reportingTimezone && (
                    <Text style={s.label}>
                      Check the date at your site. This device has no saved
                      project time zone.
                    </Text>
                  )}
                  <Input
                    label="Work date (YYYY-MM-DD)"
                    value={draft.work_date}
                    change={(work_date) => update({ work_date })}
                  />
                  {reportError("work_date")}
                  <Input
                    label={
                      "Quantity (" +
                      (overview?.tasks.find((t) => t.id === draft.task_id)
                        ?.unit ?? "") +
                      ")"
                    }
                    value={draft.quantity}
                    change={(quantity) => update({ quantity })}
                  />
                  {reportError("quantity")}
                  <Input
                    multiline
                    label="Site notes"
                    value={draft.notes}
                    change={(notes) => update({ notes })}
                  />
                  {reportError("notes")}
                  <Btn onPress={safely(photo)}>
                    {draft.photo ? "Retake photograph" : "Capture photograph"}
                  </Btn>
                  {!!draft.photo && (
                    <Image
                      accessibilityLabel="Draft site photograph"
                      style={s.photo}
                      source={{ uri: "data:image/jpeg;base64," + draft.photo }}
                    />
                  )}
                  {reportError("photo")}
                  {reportError("report")}
                  {Object.keys(reportErrors).length > 0 && (
                    <Text style={s.notice}>
                      Check the highlighted fields. This report has not been
                      sent.
                    </Text>
                  )}
                  <Btn tone="primary" onPress={safely(queue)}>
                    Submit daily report
                  </Btn>
                </>
              )}
              {page === "Certificates" && project && overview && (
                <Certificates
                  key={session.owner + project.id}
                  project={project.id}
                  session={session}
                  onDenied={() => reconcileDenial(session, project?.id)}
                />
              )}
              {page === "Warranties" && project && overview && (
                <Warranties
                  key={session.owner + project.id}
                  session={session}
                  project={project.id}
                  onDenied={() => reconcileDenial(session, project?.id)}
                />
              )}
              {page === "Documents" && (
                <>
                  {project && overview && allowed("Certificates") && (
                    <Btn onPress={() => setPage("Certificates")}>
                      Open handover certificates
                    </Btn>
                  )}
                  {project && overview && allowed("Warranties") && (
                    <Btn onPress={() => setPage("Warranties")}>
                      Open handover warranties
                    </Btn>
                  )}
                  {project &&
                    (role && hasCapability(role, "field") ? (
                      <Drawings
                        manager={overview?.role === "manager"}
                        key={project.id}
                        origin={origin}
                        project={project.id}
                        token={session.token}
                      />
                    ) : online ? (
                      <IssuedDocuments
                        key={session.owner + project.id}
                        project={project.id}
                        session={session}
                      />
                    ) : (
                      <Text style={s.notice}>
                        Reconnect to view issued drawings.
                      </Text>
                    ))}
                  <Text style={s.sub}>Report photographs</Text>
                  {!overview?.reports.length && (
                    <Text style={s.text}>No submitted photographs.</Text>
                  )}
                  {overview?.reports.map((r) => (
                    <View style={s.card} key={r.id}>
                      <Text style={s.sub}>{r.task}</Text>
                      <Text style={s.label}>
                        {r.work_date} · {r.status}
                      </Text>
                      <Image
                        accessibilityLabel={r.notes}
                        style={s.photo}
                        source={{
                          uri:
                            origin +
                            "/v1/projects/" +
                            project?.id +
                            "/reports/" +
                            r.id +
                            "/photo",
                          headers: { Authorization: "Bearer " + session.token },
                          cache: "reload",
                        }}
                      />
                    </View>
                  ))}
                </>
              )}
            </>
          )}
        </ScrollView>
      </KeyboardAvoidingView>
      {session && !keyboardOpen && (
        <View style={s.nav}>
          {tabs.filter(allowed).map((x) => (
            <Pressable
              key={x}
              accessibilityRole="tab"
              accessibilityLabel={x}
              accessibilityState={{ selected: x === page }}
              onPress={() => setPage(x)}
              style={[
                s.tab,
                {
                  borderTopWidth: 2,
                  borderTopColor: x === page ? "#a6caff" : "transparent",
                },
              ]}
            >
              <Text
                accessible={false}
                style={{
                  fontSize: 17,
                  color: x === page ? "#a6caff" : "#94A3B8",
                }}
              >
                {tabIcons[x]}
              </Text>
              <Text
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.7}
                style={{
                  color: x === page ? "#a6caff" : "#c0ccd0",
                  fontWeight: "600",
                }}
              >
                {x}
              </Text>
            </Pressable>
          ))}
        </View>
      )}
    </SafeAreaView>
  );
}
