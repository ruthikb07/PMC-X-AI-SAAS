import React from "react";
import {
  Text,
  TextInput,
  View,
  Pressable,
  StyleSheet,
  Platform,
} from "react-native";
const display = Platform.select({ ios: "Georgia", android: "serif" });
const numeric = Platform.select({ ios: "Menlo", android: "monospace" });
export function Btn({
  children,
  onPress,
  disabled = false,
  tone = "glass",
  expanded,
  selected,
}: {
  children: string;
  onPress: () => void;
  disabled?: boolean;
  tone?: "primary" | "approve" | "glass" | "info" | "violet";
  expanded?: boolean;
  selected?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      disabled={disabled}
      accessibilityState={{ disabled, expanded, selected }}
      style={({ pressed }) => [
        s.btn,
        s[tone],
        pressed && s.pressed,
        disabled && s.disabled,
      ]}
      onPress={onPress}
    >
      <Text
        style={[
          s.btnText,
          tone !== "glass" && s.accentText,
          disabled && { color: "#BBC9DD" },
        ]}
      >
        {children}
      </Text>
    </Pressable>
  );
}
export function Input({
  label,
  value,
  change,
  secret = false,
  multiline = false,
  numeric = false,
  editable = true,
}: {
  label: string;
  value: string;
  change: (v: string) => void;
  secret?: boolean;
  multiline?: boolean;
  numeric?: boolean;
  editable?: boolean;
}) {
  return (
    <View>
      <Text style={s.label}>{label}</Text>
      <TextInput
        editable={editable}
        accessibilityLabel={label}
        style={s.input}
        value={value}
        keyboardType={numeric ? "number-pad" : "default"}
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
    backgroundColor: "#101a32",
  },
  body: {
    padding: 18,
    gap: 14,
    width: "100%",
    maxWidth: 850,
    alignSelf: "center",
  },
  masthead: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    justifyContent: "space-between",
    gap: 8,
  },
  sync: {
    fontSize: 12,
    fontWeight: "600",
    color: "#86e9c3",
    backgroundColor: "#153229",
    paddingVertical: 5,
    paddingHorizontal: 10,
    borderRadius: 14,
    overflow: "hidden",
  },
  offline: { backgroundColor: "#382b1c", color: "#ffcd80" },
  brand: {
    color: "#c2ccd9",
    fontWeight: "700",
    fontSize: 12,
    letterSpacing: 1.3,
    textTransform: "uppercase",
  },
  title: {
    color: "#F8FAFC",
    fontFamily: display,
    fontWeight: "600",
    fontSize: 32,
    letterSpacing: -0.8,
  },
  sub: { color: "#edf4f2", fontSize: 19, fontWeight: "600" },
  big: {
    color: "#F8FAFC",
    fontFamily: numeric,
    fontSize: 38,
    fontVariant: ["tabular-nums"],
  },
  label: { color: "#b3c5c9", fontSize: 14, marginBottom: 4 },
  text: { color: "#eef6f3", fontSize: 16 },
  btn: {
    minHeight: 48,
    justifyContent: "center",
    alignItems: "center",
    paddingHorizontal: 14,
    borderRadius: 11,
    borderWidth: 1,
    paddingVertical: 8,
  },
  primary: {
    backgroundColor: "#ffb17f",
    borderColor: "#ffab96",
    borderBottomWidth: 3,
    borderBottomColor: "#b45d2d",
  },
  approve: {
    backgroundColor: "#4ADE9B",
    borderColor: "#7af2bd",
    borderBottomWidth: 3,
    borderBottomColor: "#0F7A4D",
  },
  info: {
    backgroundColor: "#87D8FF",
    borderColor: "#B6E7FF",
    borderBottomWidth: 3,
    borderBottomColor: "#389BC3",
  },
  violet: {
    backgroundColor: "#C6B9FF",
    borderColor: "#D4CAFF",
    borderBottomWidth: 3,
    borderBottomColor: "#9075E6",
  },
  question: {
    alignSelf: "flex-end",
    fontSize: 16,
    fontWeight: "600",
    color: "#F5F5FF",
    backgroundColor: "#4A4298",
    padding: 12,
    borderRadius: 15,
  },
  glass: { backgroundColor: "#2c4168", borderColor: "#5270a0" },
  pressed: { transform: [{ translateY: 1 }], opacity: 0.8 },
  disabled: {
    backgroundColor: "#30415b",
    borderColor: "#485C78",
    borderBottomColor: "#485C78",
  },
  btnText: { color: "#F8FAFC", fontWeight: "600", textAlign: "center" },
  accentText: { color: "#101512" },
  input: {
    borderWidth: 1,
    backgroundColor: "#131e34",
    borderColor: "#778DA9",
    borderRadius: 7,
    color: "#eff6f4",
    minHeight: 48,
    padding: 11,
  },
  card: {
    padding: 16,
    gap: 10,
    backgroundColor: "#1e2d4c",
    borderColor: "#353b46",
    borderTopColor: "#454b56",
    borderWidth: 1,
    borderRadius: 14,
  },
  notice: { color: "#ffd8a1" },
  nav: {
    flexDirection: "row",
    backgroundColor: "#162644",
    borderTopWidth: 1,
    borderColor: "#353b46",
  },
  tab: {
    flex: 1,
    minHeight: 49,
    justifyContent: "center",
    alignItems: "center",
  },
  photo: { height: 180, width: "100%", borderRadius: 8 },
});
