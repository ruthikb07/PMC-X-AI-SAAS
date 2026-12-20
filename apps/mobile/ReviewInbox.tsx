import React, { useEffect, useRef, useState } from "react";
import { Text, View } from "react-native";
import { randomUUID } from "expo-crypto";
import { api, origin, type Session } from "./api";
import { Btn, Input, s } from "./field-ui";
import DocumentPreview from "./DocumentPreview";
import {
  noticeTitles,
  reviewStatus,
  type DocumentCandidate,
  type InboxPage,
  type Notice,
} from "../../packages/contracts/document-inbox";

type Decision = "approve" | "revise" | "reject";
export default function ReviewInbox({
  session,
  project,
  onDenied,
}: {
  session: Session;
  project: string;
  onDenied: () => void;
}) {
  const root = "/v1/projects/" + project,
    inbox = root + "/workflow-inbox",
    docs = root + "/document-approvals";
  const [rows, setRows] = useState<Notice[]>([]),
    [next, setNext] = useState<string | null>(null),
    [unread, setUnread] = useState(false),
    [candidate, setCandidate] = useState<DocumentCandidate | null>(null),
    [reason, setReason] = useState(""),
    [outcome, setOutcome] = useState<Decision | null>(null),
    [busy, setBusy] = useState(true),
    [error, setError] = useState("");
  const epoch = useRef(0),
    active = useRef(true),
    retry = useRef<{ key: string; operation: string } | null>(null);
  async function run(work: (current: () => boolean) => Promise<void>) {
    const id = ++epoch.current,
      current = () => active.current && id === epoch.current;
    setBusy(true);
    setError("");
    try {
      await work(current);
    } catch (e) {
      if (current()) {
        const status = (e as { status?: number }).status;
        setRows([]);
        setNext(null);
        setCandidate(null);
        setError((e as Error).message);
        if (status === 401 || status === 403 || status === 404) onDenied();
      }
    } finally {
      if (current()) setBusy(false);
    }
  }
  async function load(filter: boolean, before?: string) {
    await run(async (current) => {
      const result = await api<InboxPage>(
        inbox +
          "?includeOverdue=true&unread=" +
          filter +
          (before ? "&before=" + before : ""),
        session,
      );
      if (current()) {
        setCandidate(null);
        setUnread(filter);
        setRows((prev) =>
          before ? [...prev, ...result.data.items] : result.data.items,
        );
        setNext(result.data.next);
      }
    });
  }
  useEffect(() => {
    active.current = true;
    void load(false);
    return () => {
      active.current = false;
      ++epoch.current;
    };
  }, [project, session.token]);
  async function open(row: Notice) {
    await run(async (current) => {
      await api(inbox + "/" + row.id + "/read", session, {});
      const result = await api<DocumentCandidate>(
        docs + "/" + row.candidate_id + "/detail",
        session,
      );
      if (current()) {
        setCandidate(result.data);
        setReason("");
        setOutcome(null);
      }
    });
  }
  async function decide() {
    if (!candidate || !outcome || !reason.trim()) return;
    const path = docs + "/" + candidate.id,
      key = JSON.stringify([candidate.id, outcome, reason.trim()]);
    if (retry.current?.key !== key)
      retry.current = { key, operation: randomUUID() };
    const body = {
      operation: retry.current.operation,
      outcome,
      reason: reason.trim(),
    };
    await run(async (current) => {
      await api(path + "/review", session, body);
      const result = await api<DocumentCandidate>(path + "/detail", session);
      if (current()) {
        setCandidate(result.data);
        setReason("");
        setOutcome(null);
        retry.current = null;
      }
    });
  }
  return (
    <View style={{ gap: 12 }}>
      <Text style={s.sub}>Document review inbox</Text>
      {error && (
        <Text accessibilityRole="alert" style={s.notice}>
          {error}
        </Text>
      )}
      {busy && <Text style={s.label}>Loading review information…</Text>}
      {candidate ? (
        <>
          <Btn disabled={busy} onPress={() => void load(unread)}>
            Back to inbox
          </Btn>
          <View style={s.card}>
            <Text style={s.sub}>{candidate.name}</Text>
            <Text style={s.text}>
              Submission {candidate.attempt} · {reviewStatus[candidate.status]}
            </Text>
            <Text style={s.text}>{candidate.note}</Text>
            <Text style={s.label}>Submitted by {candidate.author}</Text>
            {candidate.steps.map((step, i) => (
              <Text key={i} style={s.text}>
                {i + 1}.{" "}
                {step.label ? `${step.label} (${step.name})` : step.name} ·{" "}
                {step.outcome === "approve"
                  ? "Approved"
                  : step.outcome
                    ? reviewStatus[step.outcome]
                    : "No decision"}
                {step.requiredRole === "owner" ? " · Owner required" : ""}
                {step.requireEvidence ? " · Evidence required" : ""}
                {step.maxAmount
                  ? ` · Max ${step.currency} ${step.maxAmount}`
                  : ""}
                {step.reason ? " · " + step.reason : ""}
              </Text>
            ))}
            <DocumentPreview
              key={candidate.id}
              path={origin + docs + "/" + candidate.id + "/file"}
              token={session.token}
              name={candidate.name}
              revision={candidate.base_revision + 1}
              pages={candidate.page_count}
            />
          </View>
          {candidate.assigned && candidate.status === "pending" && (
            <View style={s.card}>
              <Text style={s.sub}>Your decision</Text>
              {(["approve", "revise", "reject"] as const).map((value) => (
                <Btn
                  key={value}
                  tone={value === "approve" ? "approve" : "glass"}
                  disabled={busy || outcome === value}
                  onPress={() => setOutcome(value)}
                >
                  {
                    {
                      approve: "Approve submission",
                      revise: "Request changes",
                      reject: "Reject submission",
                    }[value]
                  }
                </Btn>
              ))}
              <Input
                label="Decision reason"
                value={reason}
                change={setReason}
                multiline
              />
              <Btn
                disabled={
                  busy ||
                  !outcome ||
                  !reason.trim() ||
                  reason.trim().length > 2000
                }
                onPress={() => void decide()}
              >
                Record review decision
              </Btn>
            </View>
          )}
        </>
      ) : (
        <>
          <Btn disabled={busy} onPress={() => void load(unread)}>
            Refresh review inbox
          </Btn>
          <Btn disabled={busy} onPress={() => void load(!unread)}>
            {unread ? "Show all notifications" : "Show unread notifications"}
          </Btn>
          {!busy && !error && !rows.length && (
            <Text style={s.text}>
              {unread
                ? "No unread notifications."
                : "No document review notifications."}
            </Text>
          )}
          {rows.map((row) => (
            <View key={row.id} style={s.card}>
              <Text style={s.sub}>{noticeTitles[row.event]}</Text>
              {row.due_at && (
                <Text style={s.label}>
                  Review deadline · {new Date(row.due_at).toLocaleString()}
                </Text>
              )}
              <Text style={s.text}>{row.name}</Text>
              <Text style={s.label}>
                Submission {row.attempt} · Step {row.step} ·{" "}
                {row.read_at ? "Read" : "Unread"}
              </Text>
              {row.event === "assigned" && (
                <Text style={s.text}>
                  {row.actionable
                    ? "Awaiting your review"
                    : "Review step closed"}
                </Text>
              )}
              <Btn disabled={busy} onPress={() => void open(row)}>
                {"Open " + row.name + " submission " + row.attempt}
              </Btn>
            </View>
          ))}
          {next && (
            <Btn disabled={busy} onPress={() => void load(unread, next)}>
              Show older notifications
            </Btn>
          )}
        </>
      )}
    </View>
  );
}
