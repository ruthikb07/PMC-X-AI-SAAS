import React, { useState } from "react";
import {
  Image,
  Text,
  View,
  Pressable,
  TextInput,
  StyleSheet,
} from "react-native";
import {
  useDocumentSearch,
  initialDocumentFilters,
  type DocumentFilters,
} from "../../packages/sync/use-document-search";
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
    [imageState, setImageState] = useState("");
  function choose(next: DocumentFilters) {
    setOpened("");
    setImageState("");
    setFilters(next);
    void search.search(next);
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
                setImageState("");
                setOpened(opened === path ? "" : path);
              },
            )}
            <Text style={s.label}>
              {r.issuer} · {new Date(r.issued_at).toLocaleDateString()} ·{" "}
              {r.audience === "procurement" ? "Procurement" : "Project"}
            </Text>
            {opened === path && (
              <>
                <Image
                  accessible
                  accessibilityLabel={r.name}
                  resizeMode="contain"
                  style={{ height: 320 }}
                  source={{
                    uri: path,
                    headers: { Authorization: "Bearer " + token },
                    cache: "reload",
                  }}
                  onLoad={() => setImageState("Opened revision " + r.revision)}
                  onError={() => setImageState("Unable to open this revision.")}
                />
                <Text style={s.label}>{imageState || "Opening revision…"}</Text>
              </>
            )}
          </View>
        );
      })}
      {search.page?.next &&
        !search.loading &&
        button("Load more documents", () => void search.more())}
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
