import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { spawnSync } from "node:child_process";

test("API container starts prebuilt code and keeps the image worker adjacent", () => {
  const docker = readFileSync("Dockerfile.api", "utf8");
  const cmd = JSON.parse(docker.match(/^CMD (.+)$/m)[1]);
  assert.deepEqual(
    cmd,
    ["node", "apps/api/dist/main.mjs"],
    "compile application code before receiving the first request",
  );
  assert.match(docker, /RUN node scripts\/build-api\.mjs/);
  assert.match(
    docker,
    /COPY --from=build \/app\/apps\/api\/dist .\/apps\/api\/dist/,
  );
  const recipe = readFileSync("scripts/prepare-check-kits.py", "utf8");
  assert.ok(recipe.includes('"scripts/build-api.mjs"'));
  const bundle = readFileSync("scripts/build-api.mjs", "utf8");
  assert.doesNotMatch(
    bundle,
    /packages: "external"/,
    "loading every framework module from disk still exceeds the startup window on a fresh installation",
  );
  assert.match(bundle, /validate-image\.mjs/);
  assert.ok(existsSync("apps/api/src/validate-image.mjs"));
});

test("staging preview exports public settings privately without overwriting files or applying local secrets", async (t) => {
  const { mkdtempSync, rmSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const dir = mkdtempSync(join(tmpdir(), "cos-launch-"));
  t.after(() => rmSync(dir, { force: true, recursive: true }));
  const target = join(dir, "trial.env");
  const run = (overrides = {}) =>
    spawnSync(
      process.execPath,
      [
        "--import",
        "tsx",
        "scripts/deployment-preflight.mjs",
        "prepare",
        "--out",
        target,
      ],
      {
        encoding: "utf8",
        env: {
          ...process.env,
          STAGING_DOMAIN: "pilot.cos-qa.in",
          STAGING_PROJECT: "cos-trial-001",
          RESEND_API_KEY: "private-nonce",
          PRIVACY_APPROVED: "true",
          ...overrides,
        },
      },
    );
  const first = run();
  assert.equal(first.status, 0, first.stderr);
  assert.ok(
    existsSync(target),
    "public settings need a handoff usable without copying console output",
  );
  const data = readFileSync(target, "utf8");
  assert.equal(data.trim().split(/\r?\n/).length, 6);
  for (const k of [
    "WEB_ORIGIN",
    "API_INTERNAL_ORIGIN",
    "EXPO_PUBLIC_WEB_ORIGIN",
    "EXPO_PUBLIC_API_ORIGIN",
  ])
    assert.ok(data.split(/\r?\n/).includes(k + "=https://pilot.cos-qa.in"));
  assert.match(data, /COS_FIREBASE_BUCKET=cos-trial-001-construction-evidence/);
  assert.doesNotMatch(
    data + first.stdout + first.stderr,
    /private-nonce|PRIVACY_APPROVED|RESEND_API_KEY/,
  );
  assert.notEqual(run({ STAGING_DOMAIN: "different.cos-qa.in" }).status, 0);
  assert.equal(readFileSync(target, "utf8"), data);
});
