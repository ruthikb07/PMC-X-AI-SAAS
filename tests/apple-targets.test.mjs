import { test } from "node:test";
import assert from "node:assert/strict";
test("select the newest available iOS runtime supporting BOTH device families", async () => {
  const { chooseRuntime } = await import("../scripts/apple-targets.mjs");
  const phone = { name: "iPhone 16", identifier: "phone" };
  const pad = { name: "iPad Pro", identifier: "pad" };
  const ios = (version, devices) => ({
    isAvailable: true,
    version,
    identifier: "com.apple.CoreSimulator.SimRuntime.iOS-" + version,
    supportedDeviceTypes: devices,
  });
  const list = [
    ios("18.2", [phone, pad]),
    ios("26.3", [phone]),
    ios("26.2", [phone, pad]),
    { ...ios("26.4", [phone, pad]), isAvailable: false },
  ];
  assert.equal(chooseRuntime(list).runtime.version, "26.2");
  assert.deepEqual(chooseRuntime(list).devices, [phone, pad]);
  assert.throws(() => chooseRuntime([ios("26.0", [phone])]), /iPhone and iPad/);
});

test("Apple bundle verification rejects truncated files even if the file name is correct", async () => {
  const { spawnSync } = await import("node:child_process");
  const { mkdtempSync, mkdirSync, writeFileSync, rmSync } =
    await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const root = mkdtempSync(join(tmpdir(), "cos-bundle-"));
  try {
    const bundle = "_expo/static/js/ios/index-abcd.hbc";
    mkdirSync(join(root, "_expo/static/js/ios"), { recursive: true });
    writeFileSync(
      join(root, "metadata.json"),
      JSON.stringify({
        version: 0,
        bundler: "metro",
        fileMetadata: { ios: { bundle, assets: [] } },
      }),
    );
    writeFileSync(join(root, bundle), "x");
    const run = spawnSync(process.execPath, ["scripts/check-apple.mjs", root], {
      encoding: "utf8",
    });
    assert.equal(run.status, 1);
    assert.match(run.stderr, /Hermes/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("both Apple families are attempted and recorded if one simulator fails", async () => {
  const { verifyFamilies } = await import("../scripts/apple-targets.mjs");
  const called = [],
    results = [];
  const devices = ["iPhone SE", "iPad Pro"].map((name) => ({ name }));
  await assert.rejects(
    verifyFamilies(
      devices,
      async (device) => {
        called.push(device.name);
        if (device.name === "iPhone SE") throw Error("launch failed");
      },
      (record) => results.push(record),
    ),
    /iPhone/,
  );
  assert.deepEqual(called, ["iPhone SE", "iPad Pro"]);
  assert.deepEqual(
    results.map((x) => [x.family, x.status]),
    [
      ["iPhone", "failed"],
      ["iPad", "passed"],
    ],
  );
});

test("remote Apple check is private, manual, read-only and keeps separate device evidence", async () => {
  const { readFileSync } = await import("node:fs");
  const { load } = await import("js-yaml");
  const source = readFileSync(".github/workflows/apple-simulators.yml", "utf8");
  const spec = load(source);
  assert.deepEqual(Object.keys(spec.on), ["workflow_dispatch"]);
  assert.deepEqual(spec.permissions, { contents: "read" });
  const job = spec.jobs.apple;
  assert.match(job.if, /github.event.repository.private/);
  assert.equal(job["runs-on"], "macos-26");
  assert.ok(job["timeout-minutes"] <= 60);
  assert.equal(
    job.steps.find((s) => s.uses?.startsWith("actions/checkout@")).with[
      "persist-credentials"
    ],
    false,
  );
  assert.ok(
    job.steps.some((s) => s.run?.includes("node scripts/verify-apple-mac.mjs")),
  );
  assert.doesNotMatch(
    source,
    /secrets\.|eas build|eas submit|xcrun altool|git push/,
  );
  const evidence = job.steps.find((s) =>
    s.uses?.startsWith("actions/upload-artifact@"),
  );
  assert.equal(evidence.if, "always()");
  assert.equal(evidence.with["if-no-files-found"], "error");
  assert.equal(evidence.with["include-hidden-files"], true);
  assert.match(evidence.with.path, /iPhone.json/);
  assert.match(evidence.with.path, /iPad.json/);
  assert.doesNotMatch(evidence.with.path, /\.env|\.app|\.ipa/);
});

test("Mac prebuild uses the workspace Expo CLI even without a pnpm executable shim", async () => {
  const { readFileSync } = await import("node:fs");
  const { spawnSync } = await import("node:child_process");
  const { createRequire } = await import("node:module");
  const mobile = createRequire(
    new URL("../apps/mobile/package.json", import.meta.url),
  );
  const cli = mobile.resolve("expo/bin/cli");
  const source = readFileSync("scripts/verify-apple-mac.mjs", "utf8");
  assert.equal(
    source.includes('resolve("expo/bin/cli")'),
    true,
    "resolve Expo from mobile before prebuild",
  );
  assert.doesNotMatch(source, /"exec",\s*"expo"/);
  const result = spawnSync(process.execPath, [cli, "prebuild", "--help"], {
    cwd: "apps/mobile",
    encoding: "utf8",
    windowsHide: true,
    env: {
      ...process.env,
      PATH: "",
      EXPO_NO_TELEMETRY: "1",
      EXPO_NO_DOTENV: "1",
    },
  });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /--no-install/);
  assert.match(result.stdout, /--platform/);
});
