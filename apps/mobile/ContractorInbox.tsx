import React, { useCallback, useEffect, useRef, useState } from "react";
import { AppState, Text, View } from "react-native";
import { CryptoDigestAlgorithm, digest } from "expo-crypto";
import { verifiedCopyDigest } from "../../packages/sync/controlled-copy";
import { api, origin, type Session } from "./api";
import { Btn, Input, s } from "./field-ui";
import DocumentPreview from "./DocumentPreview";

type Copy = {
  id: string;
  project_name: string;
  contractor_name: string;
  document_name: string;
  revision: number;
  digest: string;
  page_count: number | null;
  status: "active" | "acknowledged" | "withdrawn" | "unavailable";
};

const inbox = "/v1/contractor-inbox";
const readable = (copy: Copy) =>
  copy.status === "active" || copy.status === "acknowledged";

function LiveCopies({ session }: { session: Session }) {
  const [copies, setCopies] = useState<Copy[] | null>(null);
  const [opened, setOpened] = useState("");
  const [code, setCode] = useState("");
  const [message, setMessage] = useState("");
  const [loadFailed, setLoadFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const outstanding = useRef<AbortController | null>(null);
  const mounted = useRef(false);
  const inAction = useRef(false);

  const refresh = useCallback(async () => {
    outstanding.current?.abort();
    const req = new AbortController();
    outstanding.current = req;
    const timer = setTimeout(() => req.abort(), 8000);
    try {
      const { data } = await api<Copy[]>(inbox, session, undefined, req.signal);
      if (mounted.current && req === outstanding.current) {
        setCopies(data);
        setLoadFailed(false);
        setOpened((id) =>
          data.some((copy) => copy.id === id && readable(copy)) ? id : "",
        );
      }
    } catch {
      if (mounted.current && req === outstanding.current) {
        setCopies(null);
        setOpened("");
        setLoadFailed(true);
      }
    } finally {
      clearTimeout(timer);
    }
  }, [session]);

  useEffect(() => {
    mounted.current = true;
    void refresh();
    const interval = setInterval(() => void refresh(), 15000);
    return () => {
      mounted.current = false;
      outstanding.current?.abort();
      clearInterval(interval);
    };
  }, [refresh]);

  async function submit(copy?: Copy) {
    if (inAction.current) return;
    inAction.current = true;
    setBusy(true);
    setMessage("");
    try {
      if (copy) {
        const path = inbox + "/" + copy.id;
        const verified = await verifiedCopyDigest(
          origin + path + "/file",
          copy.digest,
          (bytes) => digest(CryptoDigestAlgorithm.SHA256, bytes),
          session.token,
        );
        if (!mounted.current) return;
        await api(path + "/receipt", session, { digest: verified });
      } else {
        await api(inbox + "/claim", session, { code: code.trim() });
        if (mounted.current) setCode("");
      }
      if (mounted.current)
        setMessage(copy ? "Contractor receipt recorded." : "Drawing claimed.");
    } catch (err) {
      if (mounted.current) {
        setOpened("");
        setMessage((err as Error).message);
      }
    } finally {
      inAction.current = false;
      if (mounted.current) {
        setBusy(false);
        await refresh();
      }
    }
  }

  return (
    <View style={s.card}>
      <Input
        label="Contractor drawing code"
        value={code}
        change={setCode}
        secret
      />
      <Btn disabled={busy || !code.trim()} onPress={() => void submit()}>
        Claim contractor drawing
      </Btn>
      <Btn onPress={() => void refresh()}>Refresh contractor drawings</Btn>
      {!!message && (
        <Text accessibilityRole="alert" style={s.notice}>
          {message}
        </Text>
      )}
      {copies === null ? (
        <Text style={s.label}>
          {loadFailed
            ? "Live contractor drawings unavailable. Reconnect and refresh."
            : "Checking contractor drawing access…"}
        </Text>
      ) : (
        !copies.length && (
          <Text style={s.label}>No contractor drawings claimed.</Text>
        )
      )}
      {copies?.map((copy) => {
        const title = copy.document_name + " · R" + copy.revision;
        return (
          <View key={copy.id} style={s.card}>
            <Text style={s.sub}>{title}</Text>
            <Text style={s.label}>
              {copy.project_name} · {copy.contractor_name}
            </Text>
            <Text style={s.text}>
              {
                {
                  active: "Awaiting receipt",
                  acknowledged: "Receipt confirmed",
                  withdrawn: "Withdrawn",
                  unavailable: "Unavailable",
                }[copy.status]
              }
            </Text>
            {readable(copy) && (
              <>
                <Btn
                  onPress={() => setOpened(opened === copy.id ? "" : copy.id)}
                >
                  {(opened === copy.id ? "Close " : "Open ") + title}
                </Btn>
                {opened === copy.id && (
                  <DocumentPreview
                    key={copy.id}
                    path={origin + inbox + "/" + copy.id + "/file"}
                    token={session.token}
                    name={copy.document_name}
                    revision={copy.revision}
                    pages={copy.page_count}
                  />
                )}
                {opened === copy.id && copy.status === "active" && (
                  <Btn disabled={busy} onPress={() => void submit(copy)}>
                    Confirm contractor receipt
                  </Btn>
                )}
              </>
            )}
          </View>
        );
      })}
    </View>
  );
}

export default function ContractorInbox({
  session,
  online,
}: {
  session: Session;
  online: boolean;
}) {
  const [expanded, setExpanded] = useState(false);
  const [foreground, setForeground] = useState(
    AppState.currentState === "active",
  );
  useEffect(() => {
    const sub = AppState.addEventListener("change", (state) =>
      setForeground(state === "active"),
    );
    return () => sub.remove();
  }, []);
  return (
    <View style={{ gap: 8 }}>
      <Btn onPress={() => setExpanded(!expanded)}>
        {expanded ? "Hide contractor drawings" : "Contractor drawings"}
      </Btn>
      {expanded &&
        (online && foreground ? (
          <LiveCopies key={session.token} session={session} />
        ) : (
          <Text style={s.notice}>Reconnect to verify contractor drawings.</Text>
        ))}
    </View>
  );
}
