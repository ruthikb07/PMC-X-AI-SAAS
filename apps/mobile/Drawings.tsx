import { useDocumentBack } from "./document-back";
import DocumentPreview from "./DocumentPreview";
import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  AppState,
  Text,
  View,
  Pressable,
  TextInput,
  StyleSheet,
} from "react-native";
import NetInfo from "@react-native-community/netinfo";
import { CryptoDigestAlgorithm, digest, randomUUID } from "expo-crypto";
import { verifiedCopyDigest } from "../../packages/sync/controlled-copy";
import {
  useDocumentSearch,
  initialDocumentFilters,
  type DocumentFilters,
} from "../../packages/sync/use-document-search";
type MobileControlledDist = {
  id: string;
  document_id: string;
  document_name: string;
  document_revision: number;
  current_revision: number;
  copy_series: string;
  instruction: string;
  superseded: boolean;
  withdrawn_at: string | null;
  can_acknowledge: boolean;
  document_digest: string;
  page_count: number | null;
};
export default function Drawings({
  origin,
  project,
  token,
  manager,
}: {
  origin: string;
  project: string;
  token: string;
  manager: boolean;
}) {
  const base = origin + "/v1/projects/" + project + "/documents";
  const search = useDocumentSearch(base, token);
  const [filters, setFilters] = useState<DocumentFilters>(
      initialDocumentFilters,
    ),
    [opened, setOpened] = useState(""),
    [distributions, setDistributions] = useState<MobileControlledDist[]>([]),
    [repoNotice, setRepoNotice] = useState("");
  useDocumentBack(!!opened, () => setOpened(""));
  const latest = useRef(0);
  const live = useRef(false);
  const loadRepo = useCallback(async () => {
    if (!live.current) return;
    const version = ++latest.current;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 8000);
    try {
      const res = await fetch(base + "/repository", {
        signal: controller.signal,
        cache: "no-store",
        headers: { Authorization: "Bearer " + token },
        credentials: "omit",
      });
      if (!res.ok) throw Error();
      const data = await res.json();
      if (version === latest.current) {
        setDistributions(data.distributions ?? []);
        setRepoNotice((previous) =>
          previous === "Live controlled copy status unavailable."
            ? ""
            : previous,
        );
      }
    } catch {
      if (version === latest.current) {
        setDistributions([]);
        setRepoNotice("Live controlled copy status unavailable.");
      }
    } finally {
      clearTimeout(timeout);
    }
  }, [base, token]);
  useEffect(() => {
    let connected = false;
    let active = AppState.currentState === "active";
    function update() {
      live.current = active && connected;
      latest.current++;
      setDistributions([]);
      setRepoNotice(
        live.current ? "" : "Reconnect to verify controlled copies.",
      );
      if (live.current) void loadRepo();
    }
    const disconnect = NetInfo.addEventListener((state) => {
      connected = state.isConnected === true;
      update();
    });
    const subscription = AppState.addEventListener("change", (state) => {
      active = state === "active";
      update();
    });
    const timer = setInterval(() => void loadRepo(), 15000);
    return () => {
      latest.current++;
      live.current = false;
      clearInterval(timer);
      disconnect();
      subscription.remove();
    };
  }, [loadRepo]);
  function choose(next: DocumentFilters) {
    setOpened("");
    setRepoNotice("");
    setFilters(next);
    void search.search(next);
    void loadRepo();
  }
  async function confirmControlled(dist: MobileControlledDist) {
    setRepoNotice("");
    try {
      const verifiedDigest = await verifiedCopyDigest(
        base + "/controlled-distributions/" + dist.id + "/file",
        dist.document_digest,
        (bytes) => digest(CryptoDigestAlgorithm.SHA256, bytes),
        token,
      );
      const res = await fetch(
        base + "/controlled-distributions/" + dist.id + "/acknowledge",
        {
          method: "POST",
          headers: {
            Authorization: "Bearer " + token,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            operation: randomUUID(),
            note: "Confirmed active controlled revision on mobile",
            verifiedDigest,
          }),
        },
      );
      if (!res.ok) {
        const msg = (await res.json().catch(() => ({}))).message;
        throw Error(msg || "Controlled receipt rejected.");
      }
      setRepoNotice("Controlled read receipt confirmed.");
      await loadRepo();
    } catch (e) {
      setRepoNotice((e as Error).message);
      await loadRepo();
    }
  }
  const button = (name: string, press: () => void, selected?: boolean) => (
    <Pressable
      key={name}
      accessibilityRole="button"
      accessibilityLabel={name}
      accessibilityState={{ selected }}
      style={[s.button, selected && s.selected]}
      onPress={press}
    >
      <Text style={s.action}>{name}</Text>
    </Pressable>
  );
  return (
    <View style={{ gap: 12 }}>
      <Text style={s.title}>Issued drawings</Text>
      <Text style={s.label}>Document name, issuer or SHA-256 digest</Text>
      <TextInput
        accessibilityLabel="Document search text"
        maxLength={140}
        autoCapitalize="none"
        autoCorrect={false}
        style={s.input}
        value={filters.text}
        onChangeText={(text) => setFilters({ ...filters, text })}
        onSubmitEditing={() => choose(filters)}
        returnKeyType="search"
      />
      {button("Search documents", () => choose(filters))}
      <Text style={s.label}>Revision status</Text>
      <View style={s.options}>
        {(["all", "current", "historical"] as const).map((status, i) =>
          button(
            ["All revisions", "Current revisions", "Superseded revisions"][i],
            () => choose({ ...filters, status }),
            filters.status === status,
          ),
        )}
      </View>
      {manager && (
        <>
          <Text style={s.label}>Document access</Text>
          <View style={s.options}>
            {(["project", "procurement", "all"] as const).map((audience, i) =>
              button(
                [
                  "Project documents",
                  "Procurement documents",
                  "All authorized documents",
                ][i],
                () => choose({ ...filters, audience }),
                filters.audience === audience,
              ),
            )}
          </View>
        </>
      )}
      {search.loading && <Text style={s.label}>Searching documents…</Text>}
      {!!search.error && (
        <Text accessibilityRole="alert" style={s.error}>
          {search.error}
        </Text>
      )}
      {search.page && !search.page.results.length && (
        <Text style={s.label}>No matching documents.</Text>
      )}
      {search.page?.results.map((r) => {
        const path = base + "/" + r.id + "/" + r.revision;
        return (
          <View key={path}>
            {button(
              r.name +
                " · Rev " +
                r.revision +
                " · " +
                (r.current_revision === r.revision ? "Current" : "Superseded"),
              () => {
                setOpened(opened === path ? "" : path);
              },
            )}
            <Text style={s.label}>
              {r.issuer} · {new Date(r.issued_at).toLocaleDateString()} ·{" "}
              {r.audience === "procurement" ? "Procurement" : "Project"}
              {r.folder_code ? ` · Folder ${r.folder_code}` : ""}
              {r.classification ? ` · ${r.classification}` : ""}
            </Text>
            {r.revision < r.current_revision && (
              <Text style={s.error}>
                Superseded revision R{r.revision} — blocked for active work
                instructions (Current: R{r.current_revision}).
              </Text>
            )}
            {opened === path && (
              <DocumentPreview
                key={path}
                path={path}
                token={token}
                name={r.name}
                revision={r.revision}
                pages={r.page_count}
              />
            )}
          </View>
        );
      })}
      {search.page?.next &&
        !search.loading &&
        button("Load more documents", () => void search.more())}
      {!!repoNotice && (
        <Text accessibilityRole="alert" style={s.label}>
          {repoNotice}
        </Text>
      )}
      {distributions.length > 0 && (
        <View style={{ gap: 8 }}>
          <Text style={s.title}>Controlled copies</Text>
          {distributions.map((dist) => (
            <View key={dist.id} style={s.button}>
              <Text style={s.action}>
                {dist.copy_series} · {dist.document_name} R
                {dist.document_revision}
              </Text>
              <Text style={s.label}>
                {dist.withdrawn_at
                  ? "Withdrawn · blocked for active use"
                  : dist.superseded
                    ? `Superseded (R${dist.document_revision} < R${dist.current_revision}) · blocked for active work`
                    : dist.instruction}
              </Text>
              {!dist.withdrawn_at &&
                !dist.superseded &&
                button("Open controlled copy · " + dist.copy_series, () =>
                  setOpened(opened === dist.id ? "" : dist.id),
                )}
              {!dist.withdrawn_at && !dist.superseded && opened === dist.id && (
                <DocumentPreview
                  key={dist.id}
                  path={base + "/controlled-distributions/" + dist.id + "/file"}
                  token={token}
                  name={dist.document_name}
                  revision={dist.document_revision}
                  pages={dist.page_count}
                />
              )}
              {dist.can_acknowledge &&
                button(
                  "Confirm controlled receipt · " + dist.copy_series,
                  () => void confirmControlled(dist),
                )}
            </View>
          ))}
        </View>
      )}
    </View>
  );
}
const s = StyleSheet.create({
  title: { color: "#edf4f2", fontSize: 20 },
  label: { color: "#c3d2d1" },
  error: { color: "#ffbf9e" },
  action: { color: "#97ead1" },
  options: { flexDirection: "row", gap: 6, flexWrap: "wrap" },
  button: {
    minHeight: 48,
    padding: 12,
    justifyContent: "center",
    backgroundColor: "#17232b",
    borderWidth: 1,
    borderColor: "#34474d",
    borderRadius: 6,
  },
  selected: { borderColor: "#89e1c2" },
  input: {
    minHeight: 48,
    color: "#edf4f2",
    backgroundColor: "#17232b",
    borderColor: "#547071",
    borderWidth: 1,
    borderRadius: 6,
    paddingHorizontal: 12,
  },
});
