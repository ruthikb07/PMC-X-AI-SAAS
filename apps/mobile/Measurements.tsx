import React, { useEffect, useRef, useState } from "react";
import { Text, View } from "react-native";
import * as Crypto from "expo-crypto";
import type { MeasurementBook, Overview } from "../../packages/contracts/views";
import { api, type Session } from "./api";
import { Btn, Input, s } from "./field-ui";
import * as store from "./store";

type Props = {
  project: string;
  session: Session;
  overview: Overview;
  save: (draft: store.MeasurementDraft, queue: boolean) => Promise<void>;
  onQueued: () => void;
  onDenied: () => Promise<void>;
};
export default function Measurements({
  project,
  session,
  overview,
  save,
  onQueued,
  onDenied,
}: Props) {
  const [book, setBook] = useState<MeasurementBook | null>(null);
  const [draft, setDraft] = useState<store.MeasurementDraft | null>(null);
  const [entryState, setEntryState] = useState("draft");
  const [error, setError] = useState(""),
    [notice, setNotice] = useState(""),
    [search, setSearch] = useState("");
  const [reviewId, setReviewId] = useState(""),
    [reason, setReason] = useState("");
  const [busy, setBusy] = useState(true);
  const live = useRef(false),
    writing = useRef(false),
    currentDraft = useRef<store.MeasurementDraft | null>(null);
  const url = "/v1/projects/" + project + "/measurements",
    cacheKey = project + ":measurements";
  const denied = (e: unknown) =>
    [401, 403, 404].includes((e as { status?: number }).status ?? 0);
  async function refresh() {
    const { data } = await api<MeasurementBook>(url, session);
    if (!live.current) return;
    await store.cache(session.owner, cacheKey, data);
    if (live.current) {
      setBook(data);
      setNotice("");
    }
  }
  useEffect(() => {
    live.current = true;
    async function open() {
      try {
        const saved = (await store.drafts(session.owner)).find(
          (r) => r.project === project && r.task === store.measurementKey,
        );
        const cached = await store.cached<MeasurementBook>(
          session.owner,
          cacheKey,
        );
        if (!live.current) return;
        if (saved) {
          currentDraft.current = JSON.parse(saved.body);
          setDraft(currentDraft.current);
          setEntryState(saved.state);
          setError(saved.message);
        }
        setBook(cached);
        try {
          await refresh();
        } catch (e) {
          if (denied(e)) throw e;
          if (live.current)
            setNotice(
              cached
                ? "Showing the saved measurement book."
                : "Connect to load the approved BOQ and measurement book.",
            );
        }
      } catch (e) {
        if (live.current) {
          if (denied(e)) await onDenied();
          else setError((e as Error).message);
        }
      } finally {
        if (live.current) setBusy(false);
      }
    }
    void open();
    return () => {
      live.current = false;
    };
  }, [session.token, project]);
  function edit(change: Partial<store.MeasurementDraft>) {
    if (busy || entryState !== "draft") return;
    const next = {
      ...(currentDraft.current ?? {
        operation: Crypto.randomUUID(),
        report: "",
        revision: 0,
        code: "",
        quantity: "",
        particulars: "",
      }),
      ...change,
    };
    currentDraft.current = next;
    setDraft(next);
    setError("");
    void save(next, false).catch((e) => {
      if (live.current) setError("Draft could not be saved: " + e.message);
    });
  }
  async function action(fn: () => Promise<void>) {
    if (writing.current) return;
    writing.current = true;
    setBusy(true);
    setError("");
    try {
      await fn();
    } catch (e) {
      if (live.current) {
        if (denied(e)) await onDenied();
        else setError((e as Error).message);
      }
    } finally {
      writing.current = false;
      if (live.current) setBusy(false);
    }
  }
  const report = overview.reports.find(
    (r) => r.id === draft?.report && r.status === "approved",
  );
  const baseline = book?.baseline;
  const matching = (baseline?.items ?? []).filter(
    (l) => l.unit === report?.unit,
  );
  const code = matching.find(
    (l) => l.code === draft?.code && baseline?.revision === draft?.revision,
  );
  const choices = matching.filter((l) =>
    (l.code + " " + l.description).toLowerCase().includes(search.toLowerCase()),
  );
  return (
    <View style={{ gap: 12 }}>
      {!!error && (
        <Text accessibilityLiveRegion="polite" style={s.notice}>
          {error}
        </Text>
      )}
      {!!notice && <Text style={s.notice}>{notice}</Text>}
      {!book && busy && <Text style={s.text}>Loading measurement book…</Text>}
      <Btn disabled={busy} onPress={() => void action(refresh)}>
        Refresh measurement book
      </Btn>
      {overview.role === "engineer" && baseline && entryState === "draft" && (
        <>
          <Text style={s.sub}>Approved site report</Text>
          {overview.reports
            .filter((r) => r.status === "approved")
            .map((r) => (
              <Btn
                key={r.id}
                disabled={busy}
                onPress={() =>
                  edit({ report: r.id, revision: baseline.revision, code: "" })
                }
              >
                {r.task +
                  " · " +
                  r.work_date +
                  " · " +
                  r.quantity +
                  " " +
                  r.unit +
                  " · " +
                  r.notes}
              </Btn>
            ))}
          {!overview.reports.some((r) => r.status === "approved") && (
            <Text style={s.text}>
              An approved field report is required to record work.
            </Text>
          )}
          {report && (
            <>
              <Text style={s.text}>
                Selected report · {report.task} · {report.quantity}{" "}
                {report.unit}
              </Text>
              <Text style={s.sub}>BOQ revision {baseline.revision}</Text>
              {matching.length > 12 && (
                <Input
                  label="Find BOQ item"
                  value={search}
                  change={setSearch}
                />
              )}
              {choices.slice(0, 12).map((l) => (
                <Btn
                  key={l.code}
                  disabled={busy}
                  onPress={() =>
                    edit({ revision: baseline.revision, code: l.code })
                  }
                >
                  {l.code + " · " + l.description + " (" + l.unit + ")"}
                </Btn>
              ))}
              {!choices.length && (
                <Text style={s.text}>No matching BOQ items.</Text>
              )}
              {code && (
                <Text style={s.text}>
                  Selected item · {code.code} · {code.quantity} {code.unit}
                </Text>
              )}
            </>
          )}
          {draft && (
            <>
              <Input
                label="Measured quantity"
                value={draft.quantity}
                change={(quantity) => edit({ quantity })}
              />
              <Input
                multiline
                label="Measurement particulars"
                value={draft.particulars}
                change={(particulars) => edit({ particulars })}
              />
              <Btn
                disabled={
                  busy ||
                  !report ||
                  !code ||
                  !/^\d{1,12}(\.\d{1,3})?$/.test(draft.quantity) ||
                  !/[1-9]/.test(draft.quantity) ||
                  !draft.particulars.trim()
                }
                onPress={() =>
                  void action(async () => {
                    await save(draft, true);
                    onQueued();
                  })
                }
              >
                Queue measurement
              </Btn>
            </>
          )}
        </>
      )}
      {overview.role === "engineer" && book && !baseline && (
        <Text style={s.text}>
          A manager must approve a BOQ before measurements can be recorded.
        </Text>
      )}
      {entryState !== "draft" && (
        <Text style={s.notice}>
          Device measurement · {entryState}. Open Today for synchronization.
        </Text>
      )}
      <Text style={s.sub}>Recorded measurements</Text>
      {book && !book.records.length && (
        <Text style={s.text}>No measurements recorded.</Text>
      )}
      {book?.records.map((r) => (
        <View key={r.id} style={s.card}>
          <Text style={s.sub}>
            {r.item_code} · {r.quantity} {r.unit} · {r.status}
          </Text>
          <Text style={s.text}>
            {r.task} · {r.work_date} · BOQ {r.boq_revision}
          </Text>
          <Text style={s.text}>{r.particulars}</Text>
          <Text style={s.label}>Measured by {r.engineer}</Text>
          {r.evidence_superseded && (
            <Text style={s.notice}>
              Site evidence superseded. Reconcile before billing.
            </Text>
          )}
          {r.reviewer && (
            <Text style={s.label}>
              Reviewed by {r.reviewer}
              {r.reason ? " · " + r.reason : ""}
            </Text>
          )}
          {overview.role === "manager" &&
            r.status === "submitted" &&
            (reviewId === r.id ? (
              <>
                <Input
                  label="Review reason"
                  value={reason}
                  change={setReason}
                />
                {(["approved", "returned"] as const).map((decision) => (
                  <Btn
                    key={decision}
                    disabled={
                      busy ||
                      (decision === "approved"
                        ? r.evidence_superseded
                        : !reason.trim())
                    }
                    onPress={() =>
                      void action(async () => {
                        await api(url + "/" + r.id + "/review", session, {
                          decision,
                          reason,
                        });
                        await refresh();
                        setReviewId("");
                      })
                    }
                  >
                    {decision === "approved"
                      ? "Approve measured quantity"
                      : "Return measurement"}
                  </Btn>
                ))}
              </>
            ) : (
              <Btn
                onPress={() => {
                  setReviewId(r.id);
                  setReason("");
                }}
              >
                Review measurement
              </Btn>
            ))}
        </View>
      ))}
    </View>
  );
}
