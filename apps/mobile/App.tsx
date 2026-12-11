import React, { useEffect, useRef, useState } from "react";
import {
  View,
  Text,
  ScrollView,
  Pressable,
  Image,
  StatusBar,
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
const today = () => {
  const d = new Date();
  return [
    d.getFullYear(),
    String(d.getMonth() + 1).padStart(2, "0"),
    String(d.getDate()).padStart(2, "0"),
  ].join("-");
};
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
    ? (overview?.tasks.find((t) => t.id === row.task)?.name ?? row.task)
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
    [online, setOnline] = useState(false);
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
    draftSeq = useRef(0);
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
  async function clear(
    ss: Session,
    reason: "wipe" | "expired" | "mfa" = "wipe",
  ) {
    if (!valid(ss)) return;
    current.current = null;
    setWorking(true);
    setSession(null);
    setPendingMfa(null);
    setFactor("");
    setWs(null);
    setProject(null);
    setOverview(null);
    setDraft(null);
    setSaved([]);
    setLastSyncAt(null);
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
    await store.purge(owner);
    await SecureStore.deleteItemAsync("field-owner");
    await SecureStore.deleteItemAsync("field-paused-token");
    await SecureStore.deleteItemAsync("field-pending-cleanup");
  }
  async function select(ss: Session, p: Project) {
    if (!valid(ss)) return;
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
        await clear(ss);
        throw Error("Project access changed. Sign in again.");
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
      if (await handleFactorRequest(ss, e)) return;
      if (!w) throw e;
    }
    if (fresh && valid(ss)) {
      const authorized = new Map(fresh.projects.map((p) => [p.id, p.role]));
      const revoked =
        w?.projects.filter((previous) =>
          lostProjectAccess(previous.role, authorized.get(previous.id)),
        ) ?? [];
      try {
        for (const previous of revoked)
          await store.purge(ss.owner, previous.id);
      } catch {
        await clear(ss);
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
    if (syncing.current || !valid(ss)) return;
    syncing.current = true;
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
            await api("/v1/projects/" + row.project, ss);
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
            const result = await api<Overview>("/v1/projects/" + p.id, ss);
            if (valid(ss) && selected.current === p.id) {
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
          setLastSyncAt(new Date().toISOString().slice(11, 19) + " UTC");
      }
    } catch (e) {
      if (await handleFactorRequest(ss, e)) return;
      if ([403, 404].includes((e as { status: number }).status)) {
        await clear(ss);
        throw Error("Access changed. Sign in again.");
      }
      throw e;
    } finally {
      syncing.current = false;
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
        await clear(ss);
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
  async function edit(t: Task, corrects?: string) {
    if (!session || !project || !allowed("Capture")) return;
    await writes.current;
    const row = (await store.drafts(session.owner)).find(
      (x) => x.project === project.id && x.task === t.id,
    );
    if (!valid(session) || selected.current !== project.id) return;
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
    setDraft(
      row
        ? JSON.parse(row.body)
        : {
            corrects,
            operation: Crypto.randomUUID(),
            task_id: t.id,
            work_date: today(),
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
    const value = await captureFieldPhoto();
    if (value) update({ photo: value });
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
    if (
      !draft.photo ||
      !draft.notes.trim() ||
      !Number(draft.quantity) ||
      Number(draft.quantity) <= 0
    )
      throw Error("Enter a positive quantity, notes and a photograph.");
    await writes.current;
    await store.save(session.owner, project.id, draft);
    await store.transition(
      session.owner,
      project.id,
      draft.task_id,
      "draft",
      "queued",
    );
    setDraft(null);
    setPage("Today");
    setMessage("Saved to synchronization queue.");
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
  const tabs: Page[] = ["Today", "Tasks", "Capture", "Documents", "Account"];
  return (
    <SafeAreaView style={s.outer}>
      <StatusBar barStyle="light-content" />
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
        <ScrollView
          key={page}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={s.body}
        >
          <Text style={s.brand}>▰ Construction OS</Text>
          <Text style={s.title}>
            {session
              ? page
              : pendingMfa
                ? "Verify your sign-in"
                : recoverMode
                  ? "Reset password"
                  : register
                    ? "Create account"
                    : "Field sign in"}
          </Text>
          {!!message && (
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
              <Btn disabled={working || !origin} onPress={safely(auth)}>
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
                  <Btn
                    onPress={safely(async () => {
                      // Lock and mark cleanup before attempting the remote request, even offline.
                      let offlineRevoke = false;
                      const cleanup = clear(session);
                      try {
                        await api("/api/auth/sign-out", session, {});
                      } catch (error) {
                        if (
                          (error as { code?: string }).code !==
                          "NETWORK_UNAVAILABLE"
                        )
                          throw error;
                        offlineRevoke = true;
                      } finally {
                        await cleanup;
                      }
                      if (offlineRevoke)
                        setMessage(
                          "Signed out on this device and cleared local data.",
                        );
                    })}
                  >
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
                  <Text style={s.sub}>Assigned work</Text>
                  <Text style={s.big}>{overview?.tasks.length ?? 0}</Text>
                  <Btn onPress={() => setPage("Tasks")}>Open tasks</Btn>
                  {overview?.role === "manager" && (
                    <Btn onPress={() => setPage("Review inbox")}>
                      Open review inbox
                    </Btn>
                  )}
                  {allowed("Notifications") &&
                    (overview?.companyId ?? project?.companyId) && (
                      <Btn onPress={() => setPage("Notifications")}>
                        Open notifications
                      </Btn>
                    )}
                  {overview && allowed("Snag repairs") && (
                    <Btn onPress={() => setPage("Snag repairs")}>
                      Open snag repairs
                    </Btn>
                  )}
                  {overview && allowed("Work permits") && (
                    <Btn onPress={() => setPage("Work permits")}>
                      Open work permits
                    </Btn>
                  )}
                  {overview && allowed("Incidents") && (
                    <Btn onPress={() => setPage("Incidents")}>
                      Open incident reports
                    </Btn>
                  )}
                  {overview && allowed("Safety observations") && (
                    <Btn onPress={() => setPage("Safety observations")}>
                      Open safety observations
                    </Btn>
                  )}
                  {overview && allowed("Defects") && (
                    <Btn onPress={() => setPage("Defects")}>
                      Open field defects
                    </Btn>
                  )}
                  {overview && allowed("Inspections") && (
                    <Btn onPress={() => setPage("Inspections")}>
                      Open inspections
                    </Btn>
                  )}
                  {overview && allowed("Attendance") && (
                    <Btn onPress={() => setPage("Attendance")}>
                      Open attendance
                    </Btn>
                  )}
                  {overview && allowed("Measurements") && (
                    <Btn onPress={() => setPage("Measurements")}>
                      Open measurements
                    </Btn>
                  )}
                  {overview && allowed("Materials") && (
                    <Btn onPress={() => setPage("Materials")}>
                      Open materials
                    </Btn>
                  )}
                  {overview && allowed("Receiving") && (
                    <Btn onPress={() => setPage("Receiving")}>
                      Open receiving
                    </Btn>
                  )}
                  {overview && allowed("Batch history") && (
                    <Btn onPress={() => setPage("Batch history")}>
                      Open batch history
                    </Btn>
                  )}
                  <Text style={s.sub}>Synchronization</Text>
                  <Text style={s.label}>
                    {online
                      ? lastSyncAt
                        ? "Auto-sync active · Last sync " + lastSyncAt
                        : "Auto-sync active"
                      : "Auto-sync waiting for connection"}
                  </Text>
                  <Text style={s.label}>
                    {backgroundScheduled
                      ? "Background delivery scheduled"
                      : "Automatic delivery when the app is open"}
                  </Text>
                  {overview && allowed("Requisitions") && (
                    <Btn onPress={() => setPage("Requisitions")}>
                      Open requisitions
                    </Btn>
                  )}
                  {overview && allowed("Site execution") && (
                    <Btn onPress={() => setPage("Site execution")}>
                      Open issues & site instructions
                    </Btn>
                  )}
                  {visibleSaved.length === 0 && (
                    <Text style={s.text}>
                      No entries waiting on this device.
                    </Text>
                  )}
                  {visibleSaved.map((r) => (
                    <View key={r.project + r.task} style={s.card}>
                      <Text style={s.text}>
                        {draftLabel(r, overview)} · {r.state}
                      </Text>
                      <Text style={s.label}>{r.message}</Text>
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
                      {r.state === "conflict" &&
                        !r.task.startsWith(store.attendancePrefix) &&
                        !r.task.startsWith(store.defectPrefix) &&
                        !r.task.startsWith(store.safetyPrefix) &&
                        !r.task.startsWith(store.incidentPrefix) &&
                        !r.task.startsWith(store.snagPrefix) &&
                        !r.task.startsWith(store.inspectionPrefix) && (
                          <Btn
                            onPress={safely(async () => {
                              const d = JSON.parse(r.body) as store.Draft;
                              await store.transition(
                                session.owner,
                                r.project,
                                r.task,
                                "conflict",
                                "draft",
                              );
                              await store.saveOutbox(
                                session.owner,
                                r.project,
                                r.task,
                                {
                                  ...d,
                                  operation: Crypto.randomUUID(),
                                },
                              );
                              await reloadQueue(session);
                            })}
                          >
                            Reopen as draft
                          </Btn>
                        )}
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
                  <Text style={s.sub}>Report updates</Text>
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
              {page === "Site execution" &&
                project &&
                overview &&
                (online ? (
                  <SiteExecution
                    key={session.owner + project.id}
                    project={project.id}
                    session={session}
                    onDenied={() => void reconcileDenial(session, project?.id)}
                  />
                ) : (
                  <Text style={s.notice}>
                    Reconnect to manage site instructions and issues.
                  </Text>
                ))}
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
                        {Number(t.approved)} / {Number(t.planned)} {t.unit}{" "}
                        approved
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
                  <Input
                    label="Work date (YYYY-MM-DD)"
                    value={draft.work_date}
                    change={(work_date) => update({ work_date })}
                  />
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
                  <Input
                    multiline
                    label="Site notes"
                    value={draft.notes}
                    change={(notes) => update({ notes })}
                  />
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
                  <Btn onPress={safely(queue)}>Submit daily report</Btn>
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
                  borderTopColor: x === page ? "#89e1c2" : "transparent",
                },
              ]}
            >
              <Text
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.7}
                style={{
                  color: x === page ? "#89e1c2" : "#c0ccd0",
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
