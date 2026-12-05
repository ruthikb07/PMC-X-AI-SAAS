import React, { useEffect, useState } from "react";
import { Image, Text, View, Pressable } from "react-native";
import type { Drawing } from "../../packages/contracts/views";
export default function Drawings({
  origin,
  project,
  token,
}: {
  origin: string;
  project: string;
  token: string;
}) {
  const [rows, setRows] = useState<Drawing[]>([]),
    [error, setError] = useState(""),
    [opened, setOpened] = useState("");
  const base = origin + "/v1/projects/" + project + "/documents";
  useEffect(() => {
    let active = true;
    setOpened("");
    setRows([]);
    setError("");
    fetch(base, {
      headers: { Authorization: "Bearer " + token },
      credentials: "omit",
    })
      .then(async (res) => {
        if (!res.ok) throw Error("Cannot access project drawings.");
        const items = await res.json();
        if (active) setRows(items);
      })
      .catch((e) => {
        if (active) setError(e.message);
      });
    return () => {
      active = false;
    };
  }, [base, token]);
  return (
    <View style={{ gap: 12 }}>
      <Text style={{ fontSize: 20, color: "#edf4f2" }}>Issued drawings</Text>
      {!!error && <Text style={{ color: "#ffbf9e" }}>{error}</Text>}
      {!error && !rows.length && (
        <Text style={{ color: "#bacaca" }}>No issued drawings available.</Text>
      )}
      {rows.map((r, i) => {
        const path = base + "/" + r.id + "/" + r.revision;
        return (
          <View key={path}>
            <Pressable
              accessibilityRole="button"
              style={{ minHeight: 48, padding: 12, backgroundColor: "#17232b" }}
              onPress={() => setOpened(opened === path ? "" : path)}
            >
              <Text style={{ color: "#89e1c2" }}>
                {r.name} · Rev {r.revision} ·{" "}
                {rows[i - 1]?.id === r.id ? "Superseded" : "Current"}
              </Text>
            </Pressable>
            {opened === path && (
              <Image
                accessibilityLabel={r.name}
                resizeMode="contain"
                style={{ height: 320 }}
                source={{
                  uri: path,
                  headers: { Authorization: "Bearer " + token },
                  cache: "reload",
                }}
              />
            )}
          </View>
        );
      })}
    </View>
  );
}
