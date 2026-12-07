import { useEffect, useState } from "react";
import { AppState, Text, View } from "react-native";
import type { Warranty } from "../../packages/contracts/warranties";
import { api, origin, type Session } from "./api";
import { Btn, Input, s } from "./field-ui";
import DocumentPreview from "./DocumentPreview";

export default function Warranties({
  project,
  session,
  onDenied,
}: {
  project: string;
  session: Session;
  onDenied: () => Promise<void>;
}) {
  const base = "/v1/projects/" + project;
  const [rows, setRows] = useState<Warranty[] | null>(null),
    [error, setError] = useState("");
  const [generation, refresh] = useState(0),
    [query, search] = useState("");
  const [selected, select] = useState<{
    code: string;
    revision: number;
  } | null>(null);
  const [showSource, preview] = useState(false);
  useEffect(() => {
    let request: AbortController | undefined;
    const reset = () => {
      request?.abort();
      setRows(null);
      preview(false);
      select(null);
      setError("");
    };
    async function load() {
      reset();
      const controller = new AbortController();
      request = controller;
      try {
        const { data } = await api<Warranty[]>(
          base + "/warranties",
          session,
          undefined,
          controller.signal,
        );
        if (!controller.signal.aborted) setRows(data);
      } catch (e) {
        if (controller.signal.aborted) return;
        if ([401, 403, 404].includes((e as { status?: number }).status ?? 0))
          await onDenied();
        else setError((e as Error).message);
      }
    }
    if (AppState.currentState !== "background") void load();
    const listener = AppState.addEventListener("change", (state) => {
      if (state === "active") void load();
      else reset();
    });
    return () => {
      request?.abort();
      listener.remove();
    };
  }, [base, session.token, generation]);
  const active = rows?.find(
    (r) => r.code === selected?.code && r.revision === selected?.revision,
  );
  const matches = (rows ?? []).filter(
    (w) =>
      w.current &&
      [w.code, w.asset, w.issuer, w.location ?? ""]
        .join(" ")
        .toLocaleLowerCase()
        .includes(query.trim().toLocaleLowerCase()),
  );
  function open(w: Warranty) {
    preview(false);
    select({ code: w.code, revision: w.revision });
  }
  return (
    <View style={s.card}>
      <Text style={s.sub}>Asset warranties</Text>
      <Btn onPress={() => refresh((n) => n + 1)}>Refresh warranties</Btn>
      {!!error && (
        <Text accessibilityRole="alert" style={s.text}>
          {error}
        </Text>
      )}
      {!rows && !error && <Text style={s.label}>Loading warranties…</Text>}
      {rows &&
        (active ? (
          <>
            <Btn
              onPress={() => {
                select(null);
                preview(false);
              }}
            >
              Back to warranties
            </Btn>
            <Text style={s.sub}>
              {active.code} · {active.asset}
            </Text>
            <Text style={s.label}>
              {"Revision " +
                active.revision +
                (active.current ? " · Current" : " · Historical")}
            </Text>
            <Text style={s.text}>
              {active.date_status} · {active.starts_on} to{" "}
              {active.ends_on ?? "unspecified"}
            </Text>
            <Text style={s.text}>
              {active.issuer}
              {active.issuer_reference && " · " + active.issuer_reference}
            </Text>
            {!!active.location && <Text style={s.text}>{active.location}</Text>}
            <Text style={s.text}>{active.coverage}</Text>
            {!!active.claim_instructions && (
              <Text style={s.text}>{active.claim_instructions}</Text>
            )}
            <Text style={s.label}>
              {active.author} · {new Date(active.recorded_at).toLocaleString()}{" "}
              · {active.reason}
            </Text>
            <Btn onPress={() => preview(!showSource)}>
              {(showSource ? "Close " : "Open ") +
                active.document_name +
                " · R" +
                active.document_revision}
            </Btn>
            {active.latest_document_revision > active.document_revision && (
              <Text style={s.label}>
                Latest issued document is R{active.latest_document_revision}.
              </Text>
            )}
            {showSource && (
              <DocumentPreview
                key={active.document_id + "/" + active.document_revision}
                path={
                  origin +
                  base +
                  "/documents/" +
                  active.document_id +
                  "/" +
                  active.document_revision
                }
                token={session.token}
                name={active.document_name}
                revision={active.document_revision}
                pages={active.document_pages}
              />
            )}
            <Text style={s.sub}>Recorded terms</Text>
            {rows
              .filter(
                (w) => w.code === active.code && w.revision !== active.revision,
              )
              .map((w) => (
                <Btn key={w.revision} onPress={() => open(w)}>
                  {"View warranty revision " + w.revision}
                </Btn>
              ))}
          </>
        ) : (
          <>
            <Input label="Search warranties" value={query} change={search} />
            {!matches.length && (
              <Text style={s.text}>
                {rows.length
                  ? "No matching warranties."
                  : "No warranties recorded for this project."}
              </Text>
            )}
            {matches.map((w) => (
              <Btn key={w.code} onPress={() => open(w)}>
                {w.code + " · " + w.asset}
              </Btn>
            ))}
          </>
        ))}
    </View>
  );
}
