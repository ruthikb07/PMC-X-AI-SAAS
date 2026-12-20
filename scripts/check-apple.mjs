import { execFileSync, spawnSync } from "node:child_process";
import { readFileSync, existsSync } from "node:fs";
import { join, resolve } from "node:path";
import assert from "node:assert/strict";
const root = resolve("apps/mobile");
const config = JSON.parse(readFileSync(join(root, "app.json"), "utf8")).expo;
const eas = JSON.parse(readFileSync(join(root, "eas.json"), "utf8"));
assert.equal(config.ios.supportsTablet, true);
assert.equal(config.ios.bundleIdentifier, "com.constructionos.field");
assert.equal(eas.build.simulator.ios.simulator, true);
assert.ok(
  config.plugins.some(
    (p) => Array.isArray(p) && p[0] === "expo-sqlite" && p[1].useSQLCipher,
  ),
);
assert.ok(config.plugins.includes("expo-secure-store"));
const output = resolve(process.argv[2] || ".local/ux14/ios");
const entry = JSON.parse(readFileSync(join(output, "metadata.json"), "utf8"))
  .fileMetadata.ios;
assert.match(entry.bundle, /^_expo\/static\/js\/ios\/index-[a-f0-9]+\.hbc$/);
const code = readFileSync(join(output, entry.bundle));
// Hermes bytecode file header. Check the signature and declared file length
// before reporting a successful export, without executing native code.
assert.ok(
  code.length >= 128 &&
    code.subarray(0, 8).toString("hex") === "c61fbc03c103191f" &&
    code.readUInt32LE(32) === code.length,
  "Incomplete or invalid Hermes bytecode bundle",
);
console.log("Hermes header and declared file size verified.");

for (const asset of entry.assets)
  assert.ok(existsSync(join(output, asset.path)));
console.log(
  "Bundle",
  entry.bundle,
  code.length,
  "bytes. iPhone and iPad enabled. SQLCipher, SecureStore and simulator profile configured.",
);
const env = { ...process.env, CI: "1", EXPO_OFFLINE: "1", EXPO_NO_DOTENV: "1" };
const captured = execFileSync(
  process.execPath,
  [
    resolve("node_modules/expo/bin/cli"),
    "config",
    "--type",
    "introspect",
    "--json",
  ],
  { cwd: root, env, encoding: "utf8", maxBuffer: 10_000_000 },
);
const expo = JSON.parse(captured);
const info = expo._internal.modResults.ios.infoPlist;
for (const key of [
  "NSCameraUsageDescription",
  "NSPhotoLibraryUsageDescription",
  "NSMicrophoneUsageDescription",
]) {
  assert.ok(info[key]?.trim(), key);
  console.log(key, "present");
}
assert.equal(expo.ios.supportsTablet, true);
console.log("Apple configuration inspected. This does not launch the app.");
for (const cmd of ["xcrun", "xcodebuild", "pod", "maestro"]) {
  const probe = spawnSync(cmd, ["--version"], { encoding: "utf8" });
  console.log(
    cmd,
    probe.error?.code || probe.stdout?.split("\n")[0] || "unavailable",
  );
}
