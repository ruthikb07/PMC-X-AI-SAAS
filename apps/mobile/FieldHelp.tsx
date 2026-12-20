import React, { useState, useRef, useEffect } from "react";
import {
  View,
  Text,
  Modal,
  ScrollView,
  KeyboardAvoidingView,
  Pressable,
  StyleSheet,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import * as Crypto from "expo-crypto";
import { api, type Session } from "./api";
import { Input, s, Btn } from "./field-ui";
import { type Overview } from "../../packages/contracts/views";
import type { ProjectRole } from "../../packages/contracts/roles";
import {
  type Evidence,
  type Answer,
  assistantRole,
  canAsk,
  restrictAction,
  clarifyTask,
  taskPrompt,
  summarize,
  explain,
} from "../../packages/contracts/project-assistant";

const tips: Record<string, string> = {
  Today:
    "Open a task to report progress with a photo. Use Site tools to find attendance, deliveries or inspections.",
  Account:
    "Switch projects or accept an invitation. Check for unsent work before signing out.",
  Tasks:
    "Choose your job. Check the location and unit before recording a quantity.",
  Capture:
    "Enter today’s quantity and a note. Take a photo, then submit. Check the queue before leaving the site.",
  Documents:
    "Check the revision and issue date. Open the sheet before confirming receipt.",
  "Site execution":
    "Record what happened today. Use an issue for anything that needs attention.",
  Notifications:
    "Open a notice to check the original record before responding.",
  "Review inbox":
    "Read the evidence and previous comments. Ask for a correction if the details do not match.",
  Measurements:
    "Pick an approved report and the matching bill item. Confirm the unit before saving.",
  Materials: "Look up the material and check its unit before requesting it.",
  Requisitions:
    "Choose where you need the materials, the quantity and the delivery date.",
  Attendance: "Select a date and work package. Check actual hours on site.",
  Inspections: "Select the inspection and record each check with its evidence.",
  Defects: "Choose the location, describe the problem and attach a photo.",
  "Safety observations":
    "Record the location, observation and follow-up. Follow your site reporting procedure.",
  "Work permits":
    "Check the issuer, scope and current validity before relying on a permit.",
  Incidents:
    "Record what happened and when. Follow the site’s immediate reporting procedure.",
  "Snag repairs":
    "Open an assigned repair, complete the work and provide evidence for checking.",
  Receiving:
    "Match the delivery to an issued order. Separate accepted and rejected quantities.",
  "Batch history": "Select a batch to trace deliveries and movements.",
  Certificates:
    "Check the issuer, date and current status before using a certificate.",
  Warranties:
    "Check the item, coverage and expiry date against the supporting document.",
};
export default function FieldHelp({
  page,
  session,
  project,
  role,
  online,
  archived,
}: {
  page: string;
  session?: Session;
  project: string;
  role: ProjectRole;
  online: boolean;
  archived: boolean;
}) {
  const [open, setOpen] = useState(false),
    [query, setQuery] = useState(""),
    [answer, setAnswer] = useState<Answer | null>(null),
    [asked, setAsked] = useState(""),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const call = useRef<AbortController | null>(null);
  const previous = useRef<string | undefined>(undefined);
  const last = useRef<{ q: string; operation: string } | null>(null);
  const askable = canAsk(role);
  const followUp = answer ? taskPrompt(asked, answer) : null;
  useEffect(() => () => call.current?.abort(), []);
  function close() {
    call.current?.abort();
    call.current = null;
    setBusy(false);
    setOpen(false);
  }
  async function ask(q: string) {
    if (!session || !online || !askable || !q.trim() || call.current) return;
    setAnswer(null);
    setError("");
    if (restrictAction(q)) {
      setError("I cannot approve, certify or change records.");
      return;
    }
    const assistant = assistantRole(q, role);
    if (!assistant) {
      setError("Ask a project manager about these records.");
      return;
    }
    const ctl = new AbortController();
    call.current = ctl;
    setBusy(true);
    const path = "/v1/projects/" + project;
    try {
      let result: Answer;
      if (q === "My next steps") {
        const { data } = await api<Overview>(
          path,
          session,
          undefined,
          ctl.signal,
        );
        result = summarize("today", data, role);
      } else {
        if (archived) return;
        const operation =
          last.current?.q === q ? last.current.operation : Crypto.randomUUID();
        last.current = { q, operation };
        const { data } = await api<Evidence>(
          path + "/intelligence/ask",
          session,
          {
            query: q,
            operation,
            assistantRole: assistant,
            conversation: true,
            previous: previous.current,
          },
          ctl.signal,
        );
        result = explain(data);
      }
      if (!ctl.signal.aborted) {
        last.current = null;
        previous.current = result.turnId;
        setQuery("");
        setAsked(q);
        setAnswer(result);
      }
    } catch {
      if (!ctl.signal.aborted)
        setError(
          "Could not load these records. Check your access and connection, then try again.",
        );
    } finally {
      if (call.current === ctl) {
        call.current = null;
        setBusy(false);
      }
    }
  }
  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={askable ? "Ask AI" : "Get help"}
        onPress={() => setOpen(true)}
        style={({ pressed }) => [styles.trigger, pressed && s.pressed]}
      >
        <Text style={s.btnText}>{askable ? "✦ Ask AI" : "Get help"}</Text>
      </Pressable>
      <Modal
        visible={open}
        animationType="slide"
        onRequestClose={close}
        presentationStyle="pageSheet"
      >
        <SafeAreaView style={s.outer}>
          <KeyboardAvoidingView style={{ flex: 1 }} behavior="padding">
            <ScrollView
              keyboardShouldPersistTaps="handled"
              contentContainerStyle={[s.body, styles.content]}
            >
              <Btn onPress={close}>Close assistant</Btn>
              <Text style={s.sub}>{page}</Text>
              <Text style={s.text}>
                {tips[page] ??
                  "Choose your project and review the current record first."}
              </Text>
              {askable && (
                <>
                  <Btn
                    disabled={busy || !online}
                    onPress={() => void ask("My next steps")}
                  >
                    My next steps
                  </Btn>
                  {!archived && (
                    <>
                      <Input
                        label="Ask about a task or drawing"
                        value={query}
                        change={setQuery}
                      />
                      <Btn
                        tone="primary"
                        disabled={
                          busy ||
                          !online ||
                          !query.trim() ||
                          query.length > 2000
                        }
                        onPress={() => void ask(query.trim())}
                      >
                        Ask
                      </Btn>
                      <Text style={s.label}>
                        Local AI or record search · Questions are logged with
                        the project.
                      </Text>
                    </>
                  )}
                  {!online && (
                    <Text style={s.notice}>
                      Reconnect to check current records.
                    </Text>
                  )}
                  {busy && (
                    <Text accessibilityLiveRegion="polite" style={s.label}>
                      Checking project records…
                    </Text>
                  )}
                  {!!error && (
                    <Text accessibilityLiveRegion="polite" style={s.notice}>
                      {error}
                    </Text>
                  )}
                  {answer && online && (
                    <View style={s.card}>
                      <Text style={s.question}>{asked}</Text>
                      <Text accessibilityLiveRegion="polite" style={s.text}>
                        {answer.turnId
                          ? answer.generated
                            ? "Local AI · Check the source\n"
                            : "Record search\n"
                          : ""}
                        {answer.text}
                      </Text>
                      {followUp && (
                        <Btn tone="info" onPress={() => void ask(followUp)}>
                          {followUp}
                        </Btn>
                      )}
                      {followUp && !/left|remaining/i.test(asked) && (
                        <Btn
                          tone="info"
                          onPress={() => void ask("How much is left?")}
                        >
                          How much is left?
                        </Btn>
                      )}
                      {answer.sources.map((r, i) => {
                        const choice = clarifyTask(asked, r, answer);
                        return (
                          <View key={i}>
                            <Text style={s.sub}>
                              {answer.generated ? "[" + (i + 1) + "] " : ""}
                              {r.title}
                            </Text>
                            {choice ? (
                              <Btn tone="info" onPress={() => void ask(choice)}>
                                {choice}
                              </Btn>
                            ) : (
                              <Text style={s.label}>{r.excerpt}</Text>
                            )}
                          </View>
                        );
                      })}
                    </View>
                  )}
                </>
              )}
            </ScrollView>
          </KeyboardAvoidingView>
        </SafeAreaView>
      </Modal>
    </>
  );
}
const styles = StyleSheet.create({
  trigger: {
    backgroundColor: "#5843b7",
    minHeight: 44,
    paddingHorizontal: 14,
    borderRadius: 14,
    justifyContent: "center",
  },
  content: { maxWidth: 760, width: "100%", alignSelf: "center" },
});
