import { chooseRuntime, verifyFamilies } from "./apple-targets.mjs";
// Local iOS simulator check. Accepts an existing unsigned simulator .app, never an IPA.
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { resolve, join } from "node:path";
import { randomUUID } from "node:crypto";

function run(bin, ...args) {
  return execFileSync(bin, args, {
    encoding: "utf8",
    timeout: 240000,
    stdio: ["ignore", "pipe", "inherit"],
  }).trim();
}
function sim(...args) {
  return run("xcrun", "simctl", ...args);
}
if (process.platform !== "darwin") {
  console.error(
    "Native verification unavailable. Use macOS with Xcode, iOS runtimes, Maestro and a simulator .app.",
  );
  process.exit(2);
}
const bundle = resolve(process.argv[2] || ".");
if (!bundle.endsWith(".app") || !existsSync(join(bundle, "Info.plist")))
  throw Error("Supply a Construction OS build for the iOS simulator.");
const plist = (key) =>
  run("/usr/bin/plutil", "-extract", key, "raw", join(bundle, "Info.plist"));
const id = plist("CFBundleIdentifier");
if (
  id !== "com.constructionos.field" ||
  plist("DTPlatformName") !== "iphonesimulator"
)
  throw Error("This check needs the Construction OS simulator target.");
run("maestro", "--version");
const available = JSON.parse(sim("list", "runtimes", "-j")).runtimes;
const { runtime, devices } = chooseRuntime(
  available,
  JSON.parse(sim("list", "devicetypes", "-j")).devicetypes,
);
const out = resolve(".local/apple-evidence", randomUUID());
mkdirSync(out, { recursive: true });
console.log("Evidence", out);
const version = plist("CFBundleShortVersionString");
const build = plist("CFBundleVersion");
await verifyFamilies(
  devices,
  async (device, family) => {
    const udid = sim(
      "create",
      "Construction OS QA " + randomUUID(),
      device.identifier,
      runtime.identifier,
    );
    if (!/^[a-f0-9-]{36}$/i.test(udid))
      throw Error("Unexpected simulator identifier");
    try {
      sim("boot", udid);
      sim("bootstatus", udid, "-b");
      sim("install", udid, bundle);
      sim("launch", udid, id);
      console.log(
        run(
          "maestro",
          "--device",
          udid,
          "test",
          "--test-output-dir",
          join(out, family),
          "tests/apple-entry.yaml",
        ),
      );
      sim("io", udid, "screenshot", join(out, family + ".png"));
      console.log(
        family,
        device.name,
        runtime.version,
        "Sign-in, registration and recovery controls exercised.",
      );
    } finally {
      try {
        sim("shutdown", udid);
      } finally {
        sim("delete", udid);
      }
    }
  },
  (result) => {
    const row = {
      ...result,
      app: id,
      version,
      build,
      runtime: runtime.version,
      checkedAt: new Date().toISOString(),
      scope: "simulator entry screens only",
    };
    writeFileSync(
      join(out, result.family + ".json"),
      JSON.stringify(row, null, 2) + "\n",
    );
    console.log(result.family, result.status);
  },
);
