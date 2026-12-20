import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";

test("release checklist identifies all missing groups in one run without printing values", () => {
  const result = spawnSync(
    process.execPath,
    ["--import", "tsx", "scripts/deployment-preflight.mjs", "checklist"],
    {
      encoding: "utf8",
      env: {
        PATH: process.env.PATH,
        SystemRoot: process.env.SystemRoot,
        WEB_ORIGIN: "http://localhost:3210",
        DATABASE_URL: "private-ddd",
        BETTER_AUTH_SECRET: "hidden-secret",
        RESEND_API_KEY: "sensitive-sample",
      },
    },
  );
  assert.equal(result.status, 1);
  const text = result.stdout + result.stderr;
  for (const name of [
    "SUPPORT_EMAIL",
    "PRIVACY_APPROVED",
    "COS_PLAN_PUBLIC_KEY",
    "EXPO_PUBLIC_API_ORIGIN",
    "WEB_ORIGIN",
    "COS_FIREBASE_BUCKET",
    "MIGRATION_DATABASE_URL",
    "EMAIL_FROM",
    "CONSTRUCTION_ANDROID_KEYSTORE",
  ])
    assert.ok(text.includes(name), name);
  for (const value of [
    "private-ddd",
    "hidden-secret",
    "sensitive-sample",
    "localhost:3210",
  ])
    assert.ok(!text.includes(value));
});

test("release checks flag a development database and short secret, and report the configured production header default separately", () => {
  const result = spawnSync(
    process.execPath,
    ["--import", "tsx", "scripts/deployment-preflight.mjs", "checklist"],
    {
      encoding: "utf8",
      env: {
        PATH: process.env.PATH,
        SystemRoot: process.env.SystemRoot,
        DATABASE_URL: "postgres://127.0.0.1:55438/postgres",
        BETTER_AUTH_SECRET: "hidden-secret",
      },
    },
  );
  assert.equal(result.status, 1);
  const out = result.stdout;
  assert.match(out, /Storage and access .*\bDATABASE_URL\b/);
  assert.match(out, /Storage and access .*\bBETTER_AUTH_SECRET\b/);
  assert.doesNotMatch(out, /Storage and access .*TRUSTED_IP_HEADERS/);
  assert.match(out, /TRUSTED_IP_HEADERS.*default.*unverified/i);
  assert.doesNotMatch(out, /127\.0\.0\.1|hidden-secret/);
});

test("staging preparation maps approved public inputs only, never prints private configuration or invents approval", () => {
  const run = (domain, project) =>
    spawnSync(
      process.execPath,
      ["--import", "tsx", "scripts/deployment-preflight.mjs", "prepare"],
      {
        encoding: "utf8",
        env: {
          PATH: process.env.PATH,
          SystemRoot: process.env.SystemRoot,
          STAGING_DOMAIN: domain,
          STAGING_PROJECT: project,
          RESEND_API_KEY: "hidden-private",
          PRIVACY_APPROVED: "true",
          WEB_ORIGIN: "http://localhost:3210",
        },
      },
    );
  const result = run("field.cos-qa.in", "cos-pilot-123");
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(
    Object.fromEntries(
      result.stdout
        .trim()
        .split(/\r?\n/)
        .map((line) => line.split("=")),
    ),
    {
      WEB_ORIGIN: "https://field.cos-qa.in",
      EXPO_PUBLIC_WEB_ORIGIN: "https://field.cos-qa.in",
      EXPO_PUBLIC_API_ORIGIN: "https://field.cos-qa.in",
      API_INTERNAL_ORIGIN: "https://field.cos-qa.in",
      COS_FIREBASE_BUCKET: "cos-pilot-123-construction-evidence",
      TRUSTED_IP_HEADERS: "x-gcp-connecting-ip",
    },
  );
  for (const [host, project] of [
    ["localhost", "cos-qa"],
    ["127.0.0.1", "cos-qa"],
    ["host.cos-qa.in/a", "cos-qa"],
    ["host.cos-qa.in", "bad\nsecret=value"],
    ["user@host.cos-qa.in", "cos-qa"],
    ["host.cos-qa.in", ""],
  ]) {
    const bad = run(host, project);
    assert.equal(bad.status, 1);
    assert.equal(bad.stdout, "");
    assert.doesNotMatch(bad.stderr, /hidden-private|secret=value/);
  }
});

test("the operator checklist flags unsuitable contact, duplicate database roles and a missing signing file without printing any values", () => {
  const run = spawnSync(
    process.execPath,
    ["--import", "tsx", "scripts/deployment-preflight.mjs", "checklist"],
    {
      encoding: "utf8",
      env: {
        PATH: process.env.PATH,
        SystemRoot: process.env.SystemRoot,
        SUPPORT_EMAIL: "nobody@example.com",
        PRIVACY_OPERATOR: "TBD",
        DATABASE_URL: "postgresql://same:one@db.cos-qa.in/construction",
        MIGRATION_DATABASE_URL:
          "postgresql://same:two@db.cos-qa.in/construction",
        CONSTRUCTION_ANDROID_KEYSTORE: "sensitive-test-missing.jks",
        COS_FIREBASE_BUCKET: "gs://wrong-format",
      },
    },
  );
  assert.equal(run.status, 1);
  for (const key of [
    "SUPPORT_EMAIL",
    "PRIVACY_OPERATOR",
    "MIGRATION_DATABASE_URL",
    "CONSTRUCTION_ANDROID_KEYSTORE",
    "COS_FIREBASE_BUCKET",
  ])
    assert.ok(run.stdout.includes(key), key);
  assert.doesNotMatch(
    run.stdout + run.stderr,
    /nobody@|same:|sensitive-test|wrong-format/,
  );
});
test("staging preparation excludes IP addresses as domain names", () => {
  const run = spawnSync(
    process.execPath,
    ["--import", "tsx", "scripts/deployment-preflight.mjs", "prepare"],
    {
      encoding: "utf8",
      env: {
        PATH: process.env.PATH,
        SystemRoot: process.env.SystemRoot,
        STAGING_PROJECT: "cos-test-555",
        STAGING_DOMAIN: "8.8.8.8",
      },
    },
  );
  assert.equal(run.status, 1);
  assert.equal(run.stdout, "");
});

test("cloud build and source control exclusions include signing materials and local operator settings", async () => {
  const { readFileSync } = await import("node:fs");
  for (const path of [".dockerignore", ".gitignore"]) {
    const lines = readFileSync(path, "utf8").split(/\r?\n/);
    for (const pattern of [
      "*.keystore",
      "*.jks",
      "*.p12",
      "*.p8",
      "*.mobileprovision",
      "*.pem",
      ".env.*",
      "!.env.example",
      "credentials.json",
      "service-account*.json",
    ])
      assert.ok(lines.includes(pattern), path + " missing " + pattern);
  }
});
