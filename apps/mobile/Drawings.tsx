import DocumentPreview from "./DocumentPreview";
import React, { useCallback, useEffect, useState } from "react";
import { Text, View, Pressable, TextInput, StyleSheet } from "react-native";
import { randomUUID } from "expo-crypto";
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
  const loadRepo = useCallback(async () => {
    try {
      const res = await fetch(base + "/repository", {
        headers: { Authorization: "Bearer " + token },
        credentials: "omit",
      });
      if (!res.ok) {
        setDistributions([]);
        return;
      }
      const data = await res.json();
      setDistributions(data.distributions ?? []);
    } catch {
      setDistributions([]);
    }
  }, [base, token]);
  useEffect(() => {
    void loadRepo();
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
            verifiedDigest: dist.document_digest,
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
      {distributions.length > 0 && (
        <View style={{ gap: 8 }}>
          <Text style={s.title}>Controlled copies</Text>
          {!!repoNotice && <Text style={s.error}>{repoNotice}</Text>}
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
