import { useEffect, useState } from "react";
import { AppState, Text, View } from "react-native";
import type { Certificate } from "../../packages/contracts/certificates";
import { api, origin, type Session } from "./api";
import { Btn, Input, s } from "./field-ui";
import DocumentPreview from "./DocumentPreview";

export default function Certificates({
  project,
  session,
  onDenied,
}: {
  project: string;
  session: Session;
  onDenied: () => Promise<void>;
}) {
  const base = "/v1/projects/" + project;
  const [data, setData] = useState<Certificate[] | null>(null),
    [error, fail] = useState("");
  const [generation, reload] = useState(0),
    [query, search] = useState(""),
    [id, select] = useState("");
  const [preview, show] = useState<"certificate" | "withdrawal" | null>(null);
  useEffect(() => {
    let pending: AbortController | undefined;
    const clear = () => {
      pending?.abort();
      setData(null);
      select("");
      show(null);
      fail("");
    };
    async function load() {
      clear();
      const active = new AbortController();
      pending = active;
      try {
        const res = await api<Certificate[]>(
          base + "/certificates",
          session,
          undefined,
          active.signal,
        );
        if (!active.signal.aborted) setData(res.data);
      } catch (e) {
        if (active.signal.aborted) return;
        if ([401, 403, 404].includes((e as { status?: number }).status ?? 0))
          await onDenied();
        else fail((e as Error).message);
      }
    }
    if (AppState.currentState !== "background") void load();
    const listener = AppState.addEventListener("change", (state) => {
      if (state === "active") void load();
      else clear();
    });
    return () => {
      pending?.abort();
      listener.remove();
    };
  }, [base, session.token, generation]);
  const row = data?.find((r) => r.id === id);
  const matches = (data ?? []).filter(
    (r) =>
      r.current &&
      [r.code, r.title, r.issuer, r.certificate_number, r.scope]
        .join(" ")
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
  );
  const open = (next: string) => {
    show(null);
    select(next);
  };
  const source =
    row &&
    (preview === "certificate"
      ? {
          id: row.document_id,
          rev: row.document_revision,
          name: row.document_name,
          pages: row.document_pages,
        }
      : preview === "withdrawal" &&
          row.withdrawal_document &&
          row.withdrawal_revision &&
          row.withdrawal_document_name
        ? {
            id: row.withdrawal_document,
            rev: row.withdrawal_revision,
            name: row.withdrawal_document_name,
            pages: row.withdrawal_pages,
          }
        : null);
  return (
    <View style={s.card}>
      <Text style={s.sub}>Handover certificates</Text>
      <Btn onPress={() => reload((n) => n + 1)}>Refresh certificates</Btn>
      {!!error && (
        <Text accessibilityRole="alert" style={s.text}>
          {error}
        </Text>
      )}
      {!data && !error && <Text style={s.label}>Loading certificates…</Text>}
      {data &&
        (row ? (
          <>
            <Btn onPress={() => open("")}>Back to certificates</Btn>
            <Text style={s.sub}>{row.code + " · " + row.title}</Text>
            <Text style={s.label}>
              {"Revision " +
                row.revision +
                (row.current ? " · Current" : " · Historical")}
            </Text>
            {!row.current &&
              data.some(
                (r) => r.code === row.code && r.current && r.withdrawn_at,
              ) && (
                <Text style={s.label}>
                  The current certificate has been withdrawn.
                </Text>
              )}
            <Text style={s.text}>
              {row.issuer + " · " + row.certificate_number}
            </Text>
            <Text style={s.text}>
              {row.work_package ?? "Project-wide"} · {row.scope}
            </Text>
            <Text style={s.text}>
              Issued {row.issued_on} ·{" "}
              {row.expires_on
                ? "Expires " + row.expires_on
                : "Expiry unspecified"}
            </Text>
            <Text style={s.text}>{row.recorder + " · " + row.reason}</Text>
            {row.withdrawn_at && (
              <>
                <Text style={s.sub}>Withdrawn</Text>
                <Text style={s.text}>{row.withdrawal_reason}</Text>
                <Text style={s.label}>
                  {row.withdrawn_by} ·{" "}
                  {new Date(row.withdrawn_at).toLocaleString()}
                </Text>
                <Btn
                  onPress={() =>
                    show(preview === "withdrawal" ? null : "withdrawal")
                  }
                >
                  {preview === "withdrawal"
                    ? "Close withdrawal notice"
                    : "Open withdrawal notice"}
                </Btn>
              </>
            )}
            <Btn
              onPress={() =>
                show(preview === "certificate" ? null : "certificate")
              }
            >
              {preview === "certificate"
                ? "Close certificate document"
                : "Open certificate document"}
            </Btn>
            {!!source && (
              <DocumentPreview
                key={source.id + "/" + source.rev}
                name={source.name}
                revision={source.rev}
                pages={source.pages}
                token={session.token}
                path={
                  origin + base + "/documents/" + source.id + "/" + source.rev
                }
              />
            )}
            {data
              .filter((r) => r.code === row.code && r.id !== row.id)
              .map((r) => (
                <Btn key={r.id} onPress={() => open(r.id)}>
                  {"View certificate revision " + r.revision}
                </Btn>
              ))}
          </>
        ) : (
          <>
            <Input label="Search certificates" value={query} change={search} />
            {!matches.length && (
              <Text style={s.text}>
                {data.length
                  ? "No matching certificates."
                  : "No certificates recorded."}
              </Text>
            )}
            {matches.map((r) => (
              <Btn key={r.id} onPress={() => open(r.id)}>
                {r.code +
                  " · " +
                  r.title +
                  (r.withdrawn_at ? " · Withdrawn" : "")}
              </Btn>
            ))}
          </>
        ))}
    </View>
  );
}
