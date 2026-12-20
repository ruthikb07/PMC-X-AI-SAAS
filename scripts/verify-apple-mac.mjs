// Run from a fresh, private copy. No remote build or distribution commands.
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, mkdirSync, mkdtempSync } from "node:fs";
import { resolve, join } from "node:path";
import { chooseRuntime } from "./apple-targets.mjs";

if (process.platform !== "darwin") {
  console.error(
    "Use a Mac with Xcode, iPhone and iPad simulators, CocoaPods and Maestro. No native test ran.",
  );
  process.exit(2);
}
const root = process.cwd();
const mobile = resolve("apps/mobile");
const ios = join(mobile, "ios");
const env = {
  ...process.env,
  CI: "1",
  EXPO_NO_TELEMETRY: "1",
  EXPO_NO_DOTENV: "1",
};
// Entry screens only. An unconfigured app must not send credentials anywhere.
for (const key of Object.keys(env))
  if (key.startsWith("EXPO_PUBLIC_")) delete env[key];
function run(cmd, args, cwd = root, capture = false) {
  return execFileSync(cmd, args, {
    cwd,
    env,
    encoding: "utf8",
    timeout: 60 * 60 * 1000,
    stdio: ["ignore", capture ? "pipe" : "inherit", "inherit"],
    maxBuffer: 1024 * 1024 * 12,
  });
}
if (existsSync(ios))
  throw Error("Use a fresh copy. Existing native iOS files are preserved.");
run("xcodebuild", ["-version"]);
run("pod", ["--version"]);
run("maestro", ["--version"]);
const list = (key) =>
  JSON.parse(run("xcrun", ["simctl", "list", key, "-j"], root, true))[key];
chooseRuntime(list("runtimes"), list("devicetypes"));
run("pnpm", ["install", "--frozen-lockfile", "--ignore-scripts"]);
const cli = createRequire(join(mobile, "package.json")).resolve("expo/bin/cli");
run(
  process.execPath,
  [cli, "prebuild", "--platform", "ios", "--no-install"],
  mobile,
);
run("pod", ["install"], ios);
function unique(dir, extension) {
  const entries = readdirSync(dir).filter((name) => name.endsWith(extension));
  if (entries.length !== 1)
    throw Error("Expected one " + extension + " in " + dir);
  return entries[0];
}
const workspace = unique(ios, ".xcworkspace");
const scheme = workspace.slice(0, -".xcworkspace".length);
const builds = join(root, ".local", "apple-builds");
mkdirSync(builds, { recursive: true });
const derived = mkdtempSync(join(builds, "sim-"));
run(
  "xcodebuild",
  [
    "-workspace",
    workspace,
    "-scheme",
    scheme,
    "-configuration",
    "Release",
    "-sdk",
    "iphonesimulator",
    "-destination",
    "generic/platform=iOS Simulator",
    "-derivedDataPath",
    derived,
    "CODE_SIGNING_ALLOWED=NO",
    "build",
  ],
  ios,
);
const products = join(derived, "Build", "Products", "Release-iphonesimulator");
const bundle = join(products, unique(products, ".app"));
console.log("Simulator app", bundle);
run(process.execPath, ["scripts/verify-ios-simulators.mjs", bundle]);
