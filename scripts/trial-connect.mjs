// USB debug trial only. Never install, reset, sign in or replace a port forwarding rule.
import { execFileSync } from "node:child_process";
import { readdirSync, statSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

export function connectTrial(adb, model = "SM-S938B") {
  if (!/^[A-Za-z0-9_-]+$/.test(model))
    throw Error("Enter an exact model identifier.");
  const targets = [];
  for (const line of adb("devices", "-l").split(/\r?\n/)) {
    const match = line.match(
      /^[a-z0-9]+\s+device\s+.*\bmodel:(\S+).*\btransport_id:(\d+)\s*$/i,
    );
    if (match && match[1] === model.replaceAll("-", "_"))
      targets.push(match[2]);
  }
  if (targets.length !== 1)
    throw Error("Connect exactly one authorized " + model + " by USB.");
  const run = (...args) => adb("-t", targets[0], ...args);
  if (run("shell", "getprop", "ro.product.model").trim() !== model)
    throw Error("USB device model changed.");
  const id = "com.constructionos.field.pilot";
  if (
    !run("shell", "pm", "list", "packages", "--user", "current", id)
      .split(/\r?\n/)
      .includes("package:" + id)
  )
    throw Error("COS Field Trial is not installed on the selected device.");
  const rules = new Map([
    ["tcp:3210", "tcp:3210"],
    ["tcp:8081", "tcp:18092"],
  ]);
  function missing() {
    const remaining = new Map(rules);
    for (const row of run("reverse", "--list").split(/\r?\n/)) {
      const [from, to] = row.trim().split(/\s+/).slice(-2);
      if (!rules.has(from)) continue;
      if (rules.get(from) !== to)
        throw Error(from + " is already in use. The mapping was left alone.");
      remaining.delete(from);
    }
    return remaining;
  }
  for (const [from, to] of missing()) run("reverse", "--no-rebind", from, to);
  if (missing().size) throw Error("USB mappings could not be verified.");
}

function fieldSourceTime() {
  const directory = new URL("../apps/mobile/", import.meta.url);
  return Math.max(
    ...readdirSync(directory, { withFileTypes: true })
      .filter((file) => file.isFile() && /\.(tsx?|js)$/.test(file.name))
      .map((file) => statSync(new URL(file.name, directory)).mtimeMs),
  );
}

export async function checkTrialMetro(probe, latest = fieldSourceTime()) {
  const metro = await probe("18092/status");
  if (!metro.ok || (await metro.text()).trim() !== "packager-status:running")
    throw Error("Start the field trial Metro server. See docs/NATIVE.md.");
  const response = await probe("18092/", {
    headers: { accept: "application/expo+json", "expo-platform": "android" },
  });
  const manifest = response.ok && (await response.json().catch(() => null));
  if (!manifest)
    throw Error(
      "Metro is running but the Android manifest failed. Check Expo folder permissions and restart Metro.",
    );
  if (manifest.extra?.expoClient?.slug !== "construction-os")
    throw Error("The server on port 18092 is not serving Construction OS.");
  const url = URL.parse(manifest.launchAsset?.url ?? "");
  if (
    !url ||
    !["http://127.0.0.1:18092", "http://localhost:18092"].includes(
      url.origin,
    ) ||
    url.pathname !== "/apps/mobile/index.bundle" ||
    url.searchParams.get("platform") !== "android"
  )
    throw Error("The trial manifest has an unexpected Android bundle address.");
  // Request the entry file using the fixed local origin. Never follow a manifest to another host.
  const bundle = await probe("18092" + url.pathname + url.search, {
    signal: AbortSignal.timeout(120000),
  });
  const script = bundle.ok && (await bundle.text());
  if (!script)
    throw Error(
      "Metro could not build the Android bundle. Check the Metro terminal.",
    );
  // Metro can serve a cached script while the manifest still looks healthy.
  // HTTP dates have second precision. Newer servers may omit Last-Modified.
  const modified = Date.parse(bundle.headers.get("last-modified") ?? "");
  if (Number.isFinite(modified) && modified < Math.floor(latest / 1000) * 1000)
    throw Error(
      "The Android bundle is older than the mobile source. Restart Metro on port 18092 and try again.",
    );
  if (
    !["Continue issue", "Continue diary", "Save for later"].every((label) =>
      script.includes(label),
    )
  )
    throw Error(
      "The Android trial is missing the offline draft controls. Restart Metro on port 18092 and try again.",
    );
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
) {
  try {
    const probe = (url, options = {}) =>
      fetch("http://127.0.0.1:" + url, {
        redirect: "error",
        signal: AbortSignal.timeout(10000),
        ...options,
      });
    const api = await probe("3210/v1/health");
    if (!api.ok || (await api.json()).status !== "ready")
      throw Error("Start the local workspace with pnpm local.");
    await checkTrialMetro(probe);
    const exe = resolve(".local/toolchains/android-sdk/platform-tools/adb.exe");
    connectTrial(
      (...args) =>
        execFileSync(exe, args, {
          encoding: "utf8",
          timeout: 15000,
          windowsHide: true,
        }),
      process.argv[2],
    );
    console.log(
      "Trial package and USB mappings verified. Open COS Field Trial on the phone.",
    );
  } catch (error) {
    console.error(
      error.message === "fetch failed"
        ? "Start the workspace and Metro as described in docs/NATIVE.md."
        : error.message,
    );
    process.exitCode = 1;
  }
}
