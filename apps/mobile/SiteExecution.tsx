import React, { useEffect, useRef, useState } from "react";
import { Text, View } from "react-native";
import { randomUUID } from "expo-crypto";
import { api, type Session } from "./api";
import { Btn, Input, s } from "./field-ui";

type ExecutionMobileData = {
  role: string;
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
    weather: string;
    crew_count: number;
    summary: string;
  }[];
  locations: { id: string; name: string }[];
  packages: { id: string; name: string }[];
};

export default function SiteExecution({
  session,
  project,
  onDenied,
}: {
  session: Session;
  project: string;
  onDenied: () => void;
}) {
  const base = `/v1/projects/${project}/execution`;
  const [data, setData] = useState<ExecutionMobileData | null>(null);
  const [issueCode, setIssueCode] = useState("FLD-101");
  const [issueTitle, setIssueTitle] = useState("");
  const [issueDesc, setIssueDesc] = useState("");
  const [workSummary, setWorkSummary] = useState("");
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
      const res = await api<ExecutionMobileData>(base, session);
      if (current()) setData(res.data);
    } catch (e) {
      if (current()) {
        const status = (e as { status?: number }).status;
        setError((e as Error).message);
        if (status === 401 || status === 403 || status === 404) onDenied();
      }
    } finally {
      if (current()) setBusy(false);
    }
  }

  useEffect(() => {
    active.current = true;
    void load();
    return () => {
      active.current = false;
      ++epoch.current;
    };
  }, [project, session.token]);

  async function act(fn: () => Promise<void>) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await fn();
      await load();
    } catch (e) {
      const status = (e as { status?: number }).status;
      setError((e as Error).message);
      if (status === 401 || status === 403 || status === 404) onDenied();
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Text style={s.sub}>WBS, issues & site instructions</Text>
      <Btn disabled={busy} onPress={() => void load()}>
        Refresh site execution
      </Btn>
      {error ? <Text style={s.notice}>{error}</Text> : null}
      {notice ? <Text style={s.text}>{notice}</Text> : null}
      {busy && <Text style={s.text}>Loading execution records.</Text>}

      {data && !data.archived && data.locations[0] && data.packages[0] && (
        <View style={s.card}>
          <Text style={s.sub}>Raise field issue</Text>
          <Input label="Issue code" value={issueCode} change={setIssueCode} />
          <Input
            label="Issue title"
            value={issueTitle}
            change={setIssueTitle}
          />
          <Input
            label="Issue description"
            value={issueDesc}
            change={setIssueDesc}
            multiline
          />
          <Btn
            disabled={busy || !issueTitle.trim() || !issueDesc.trim()}
            onPress={() =>
              void act(async () => {
                await api(`${base}/issues`, session, {
                  operation: randomUUID(),
                  code: issueCode.trim(),
                  title: issueTitle.trim(),
                  description: issueDesc.trim(),
                  category: "site",
                  severity: "medium",
                  locationId: data.locations[0].id,
                  packageId: data.packages[0].id,
                  wbsNodeId: data.wbsNodes[0]?.id ?? null,
                  ownerId: null,
                  dueOn: null,
                });
                setIssueTitle("");
                setIssueDesc("");
                setNotice("Field issue submitted.");
              })
            }
          >
            Submit field issue
          </Btn>
        </View>
      )}

      {data && !data.archived && data.locations[0] && data.packages[0] && (
        <View style={s.card}>
          <Text style={s.sub}>Daily work log</Text>
          <Input
            label="Work log summary"
            value={workSummary}
            change={setWorkSummary}
            multiline
          />
          <Btn
            disabled={busy || !workSummary.trim()}
            onPress={() =>
              void act(async () => {
                await api(`${base}/work-logs`, session, {
                  operation: randomUUID(),
                  logDate: new Date().toISOString().slice(0, 10),
                  shift: "day",
                  locationId: data.locations[0].id,
                  packageId: data.packages[0].id,
                  wbsNodeId: null,
                  weather: "Clear",
                  crewCount: 6,
                  equipmentCount: 1,
                  summary: workSummary.trim(),
                  hindranceNotes: "",
                  reportId: null,
                });
                setWorkSummary("");
                setNotice("Work log recorded.");
              })
            }
          >
            Save daily work log
          </Btn>
        </View>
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

      <Text style={s.sub}>Issues ({data?.issues.length ?? 0})</Text>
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
  );
}
