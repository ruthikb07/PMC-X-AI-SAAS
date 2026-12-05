import React from "react";
import { Text, TextInput, View, Pressable, StyleSheet } from "react-native";
export function Btn({
  children,
  onPress,
  disabled = false,
}: {
  children: string;
  onPress: () => void;
  disabled?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      disabled={disabled}
      style={[s.btn, disabled && { opacity: 0.5 }]}
      onPress={onPress}
    >
      <Text style={s.btnText}>{children}</Text>
    </Pressable>
  );
}
export function Input({
  label,
  value,
  change,
  secret = false,
  multiline = false,
}: {
  label: string;
  value: string;
  change: (v: string) => void;
  secret?: boolean;
  multiline?: boolean;
}) {
  return (
    <View>
      <Text style={s.label}>{label}</Text>
      <TextInput
        accessibilityLabel={label}
        style={s.input}
        value={value}
        secureTextEntry={secret}
        autoCapitalize="none"
        multiline={multiline}
        onChangeText={change}
      />
    </View>
  );
}
export const s = StyleSheet.create({
  outer: {
    flex: 1,
    backgroundColor: "#0b1116",
  },
  body: { padding: 21, gap: 15 },
  brand: { color: "#89e1c2", fontWeight: "700", fontSize: 18 },
  title: { color: "#f1f6f5", fontWeight: "700", fontSize: 34 },
  sub: { color: "#edf4f2", fontSize: 19, fontWeight: "600" },
  big: { color: "#89e1c2", fontSize: 48 },
  label: { color: "#b3c5c9", fontSize: 14, marginBottom: 4 },
  text: { color: "#eef6f3", fontSize: 16 },
  btn: {
    minHeight: 48,
    justifyContent: "center",
    alignItems: "center",
    paddingHorizontal: 14,
    borderRadius: 8,
    backgroundColor: "#89e1c2",
  },
  btnText: { color: "#12261f", fontWeight: "700" },
  input: {
    borderWidth: 1,
    borderColor: "#49606b",
    borderRadius: 7,
    color: "#eff6f4",
    minHeight: 48,
    padding: 11,
  },
  card: { padding: 15, gap: 10, backgroundColor: "#17232b", borderRadius: 10 },
  notice: { color: "#ffd8a1" },
  nav: { flexDirection: "row", borderTopWidth: 1, borderColor: "#384852" },
  tab: {
    flex: 1,
    minHeight: 49,
    justifyContent: "center",
    alignItems: "center",
  },
  photo: { height: 180, width: "100%", borderRadius: 8 },
});
