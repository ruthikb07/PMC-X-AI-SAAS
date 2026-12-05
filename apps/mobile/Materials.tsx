import { useEffect, useState } from "react";
import { Text, View } from "react-native";
import { api, type Session } from "./api";
import { Btn, Input, s } from "./field-ui";
import type { Material } from "../../packages/contracts/views";

export default function Materials({
  session,
  project,
}: {
  session: Session;
  project: string;
}) {
  const [rows, setRows] = useState<Material[] | null>(null),
    [error, setError] = useState(""),
    [refresh, setRefresh] = useState(0),
    [search, setSearch] = useState("");
  useEffect(() => {
    let live = true;
    setRows(null);
    setError("");
    api<Material[]>(
      "/v1/projects/" + project + "/materials?active=true",
      session,
    )
      .then((result) => {
        if (live) setRows(result.data);
      })
      .catch((e) => {
        if (live) setError(e.message);
      });
    return () => {
      live = false;
    };
  }, [project, session, refresh]);
  const query = search.trim().toLocaleLowerCase(),
    visible = rows?.filter((m) =>
      [m.name, m.category, m.code, m.specification].some((s) =>
        s.toLocaleLowerCase().includes(query),
      ),
    );
  return (
    <View style={{ gap: 12 }}>
      <Text style={s.sub}>Active project materials</Text>
      <Input label="Find material" value={search} change={setSearch} />
      <Btn onPress={() => setRefresh((n) => n + 1)}>Refresh materials</Btn>
      {!!error && (
        <Text accessibilityRole="alert" style={s.text}>
          {error}
        </Text>
      )}
      {!rows && !error && <Text style={s.label}>Loading materials…</Text>}
      {visible?.length === 0 && (
        <Text style={s.text}>
          {rows?.length
            ? "No matching materials."
            : "No active materials in this project."}
        </Text>
      )}
      {visible?.map((m) => (
        <View key={m.id} style={s.card}>
          <Text style={s.text}>
            {m.code} · {m.name}
          </Text>
          <Text style={s.label}>
            {m.category} · Stock unit {m.unit} · Revision {m.revision}
          </Text>
          {!!m.specification && <Text style={s.text}>{m.specification}</Text>}
        </View>
      ))}
    </View>
  );
}
