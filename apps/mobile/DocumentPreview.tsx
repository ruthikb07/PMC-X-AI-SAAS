import React, { useEffect, useState } from "react";
import {
  Image,
  Pressable,
  Text,
  View,
  StyleSheet,
  ScrollView,
  useWindowDimensions,
} from "react-native";
import { privateImage } from "./original-photo";

export default function DocumentPreview({
  path,
  token,
  name,
  revision,
  pages,
}: {
  path: string;
  token: string;
  name: string;
  revision: number;
  pages: number | null;
}) {
  const [number, setNumber] = useState(1),
    [zoom, setZoom] = useState(false);
  const [loaded, setLoaded] = useState(false),
    [uri, setUri] = useState(""),
    [error, fail] = useState("");
  const source = pages ? path + "/pages/" + number : path;
  const { width } = useWindowDimensions();
  useEffect(() => {
    const abort = new AbortController();
    setUri("");
    setLoaded(false);
    fail("");
    privateImage(source, token, abort.signal)
      .then((url) => {
        if (!abort.signal.aborted) setUri(url);
      })
      .catch(() => {
        if (!abort.signal.aborted) fail("Page or revision unavailable.");
      });
    return () => abort.abort();
  }, [source, token]);
  function navigate(next: number) {
    setUri("");
    setLoaded(false);
    setNumber(next);
  }
  const control = (name: string, onPress: () => void, disabled = false) => (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={name}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={[s.control, disabled && { opacity: 0.5 }]}
    >
      <Text style={s.label}>{name}</Text>
    </Pressable>
  );
  const image = uri ? (
    <Image
      accessible
      accessibilityLabel={pages ? name + " · Page " + number : name}
      source={{ uri }}
      resizeMode="contain"
      style={
        zoom
          ? { width: Math.max(width * 1.8, 640), height: 570 }
          : { width: "100%", height: 320 }
      }
      onLoad={() => setLoaded(true)}
      onError={() => fail("Unable to display this revision.")}
    />
  ) : null;
  return (
    <View style={{ gap: 8 }}>
      {pages && (
        <>
          <Text style={s.label}>
            Page {number} of {pages}
          </Text>
          <View style={s.row}>
            {control("Previous page", () => navigate(number - 1), number === 1)}
            {control("Next page", () => navigate(number + 1), number === pages)}
            {control(zoom ? "Fit page" : "Enlarge page", () => setZoom(!zoom))}
          </View>
        </>
      )}
      {error ? (
        <Text style={s.error}>{error}</Text>
      ) : (
        <>
          {zoom ? <ScrollView horizontal>{image}</ScrollView> : image}
          <Text style={s.label}>
            {loaded
              ? pages
                ? "Opened page " + number
                : "Opened revision " + revision
              : "Opening revision…"}
          </Text>
        </>
      )}
    </View>
  );
}
const s = StyleSheet.create({
  row: { flexDirection: "row", gap: 6, flexWrap: "wrap" },
  control: {
    minHeight: 48,
    justifyContent: "center",
    padding: 8,
    backgroundColor: "#192a30",
    borderRadius: 6,
  },
  label: { color: "#cde7df" },
  error: { color: "#ffbf9e" },
});
