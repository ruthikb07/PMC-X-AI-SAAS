import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { randomBytes, generateKeyPairSync } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";

const web = "https://field.cos-qa.in";
const extra = "https://mobile.cos-qa.in";
const socket = (length: number) =>
  "postgresql://runtime@localhost/construction?host=" +
  encodeURIComponent("/cloudsql/" + "qa:asia-south1:".padEnd(length, "a"));
const production = {
  NODE_ENV: "production",
  WEB_ORIGIN: web,
  COS_FIREBASE_BUCKET: "qa-private-bucket",
  DATABASE_URL: socket(71),
  DATABASE_SSL: "",
  TRUSTED_IP_HEADERS: "",
  BETTER_AUTH_SECRET: randomBytes(40).toString("hex"),
};
function config(
  env: NodeJS.ProcessEnv,
  code = "console.log(JSON.stringify([new pg.Client(pool.options).ssl,auth.options.advanced.ipAddress.ipAddressHeaders]));await pool.end()",
) {
  return spawnSync(
    process.execPath,
    [
      "--import",
      "tsx",
      "--input-type=module",
      "-e",
      "import pg from 'pg';import {pool,auth} from './apps/api/src/config.ts';" +
        code,
    ],
    {
      env: { ...process.env, ...production, ...env },
      encoding: "utf8",
      timeout: 30000,
    },
  );
}
test("71-character Cloud SQL socket accepts a driver directory and rejects 72", () => {
  const ok = config({});
  assert.equal(ok.status, 0, ok.stderr);
  assert.equal(JSON.parse(ok.stdout)[0], false);
  const bad = config({ DATABASE_URL: socket(72) });
  assert.notEqual(bad.status, 0);
  assert.match(bad.stderr, /71 characters/);
});
test("Cloud SQL sockets reject SSL options", () => {
  for (const opts of [
    { DATABASE_SSL: "require" },
    { DATABASE_URL: socket(60) + "&sslmode=require" },
    { DATABASE_URL: socket(60) + "&ssl=true" },
    { PGSSLMODE: "require" },
  ]) {
    const bad = config(opts);
    assert.notEqual(bad.status, 0);
    assert.match(bad.stderr, /socket.*SSL/i);
  }
});
test("remote TCP requires verified TLS", () => {
  const url = "postgresql://runtime@db.cos-qa.in/construction";
  for (const env of [
    { DATABASE_URL: url, DATABASE_SSL: "no-verify" },
    { DATABASE_URL: url + "?sslmode=disable" },
    { DATABASE_URL: url + "?sslmode=no-verify" },
    { DATABASE_URL: url + "?sslmode=require", DATABASE_SSL: "true" },
  ])
    assert.notEqual(config(env).status, 0);
  for (const env of [
    { DATABASE_URL: url },
    { DATABASE_URL: url, DATABASE_SSL: "require" },
    { DATABASE_URL: url + "?sslmode=verify-full" },
  ]) {
    const ok = config(env);
    assert.equal(ok.status, 0, ok.stderr);
    const ssl = JSON.parse(ok.stdout)[0];
    assert.ok(ssl && ssl.rejectUnauthorized !== false);
  }
});
test("proxy limiters never default or fall back to client forwarding chains", () => {
  const ok = config({});
  assert.equal(ok.status, 0, ok.stderr);
  assert.deepEqual(JSON.parse(ok.stdout)[1], ["x-gcp-connecting-ip"]);
  assert.notEqual(
    config({ TRUSTED_IP_HEADERS: "x-gcp-connecting-ip,x-forwarded-for" })
      .status,
    0,
  );
});
test("credentialed CORS and Better Auth use the same exact HTTPS origins", () => {
  const check = config(
    { ALLOWED_ORIGINS: extra },
    `
 import assert from 'node:assert/strict';
 const {createApplication}=await import('./apps/api/src/application.ts');
 const app=await createApplication();await app.listen(0,'127.0.0.1');
 try{
 for(const site of ['${web}','${extra}','${extra}.other.in','null']){
 const allowed=site==='${web}'||site==='${extra}';
 for(const method of ['OPTIONS','GET']){
 const res=await fetch((await app.getUrl())+'/v1/not-a-route',{method,headers:{Origin:site}});
 if(method==='OPTIONS')assert.equal(res.status,allowed?204:403);
 assert.equal(res.headers.get('access-control-allow-origin'),allowed?site:null);
 assert.match(res.headers.get('vary'),/Origin/i);
 if(allowed){assert.equal(res.headers.get('access-control-allow-credentials'),'true');assert.match(res.headers.get('access-control-expose-headers'),/set-auth-token/i)}
 }
 }
 assert.deepEqual(auth.options.trustedOrigins,['${web}','${extra}']);
 } finally{await app.close();await pool.end()}`,
  );
  assert.equal(check.status, 0, check.stderr);
});
test("origin list rejects wildcards paths and plaintext", () => {
  for (const site of [
    "*",
    "https://*.cos-qa.in",
    "http://bad.cos-qa.in",
    extra + "/path",
  ])
    assert.notEqual(config({ ALLOWED_ORIGINS: site }).status, 0);
});
test("production web startup rejects missing support and retention approval", () => {
  const bad = spawnSync(
    process.execPath,
    [
      "--input-type=module",
      "-e",
      "import config from './apps/web/next.config.mjs';if(typeof config==='function') await config('phase-production-server')",
    ],
    {
      encoding: "utf8",
      env: {
        ...process.env,
        NODE_ENV: "production",
        SUPPORT_EMAIL: "",
        PRIVACY_OPERATOR: "",
        PRIVACY_APPROVED: "",
      },
    },
  );
  assert.notEqual(bad.status, 0);
  assert.match(bad.stderr, /SUPPORT_EMAIL|PRIVACY_/);
});
test("owner deployment preflight rejects unset release settings without printing secrets", () => {
  const bad = spawnSync(
    process.execPath,
    ["--import", "tsx", "scripts/deployment-preflight.mjs"],
    {
      encoding: "utf8",
      env: { ...process.env, ...production, SUPPORT_EMAIL: "" },
    },
  );
  assert.notEqual(bad.status, 0);
  assert.match(bad.stderr, /SUPPORT_EMAIL/);
  assert.ok(!bad.stderr.includes(production.BETTER_AUTH_SECRET));
});
test("Mumbai runbook matches the current migration, ingress, worker and overwritten client address", () => {
  const doc = readFileSync("docs/CLOUD_DEPLOY.md", "utf8");
  for (const value of [
    readdirSync("packages/database/migrations")
      .filter((n) => n.endsWith(".sql"))
      .sort()
      .at(-1)!,
    "COS_PLAN_PUBLIC_KEY=$COS_PLAN_PUBLIC_KEY",
    "X-GCP-Connecting-IP:{client_ip_address}",
    "TRUSTED_IP_HEADERS=x-gcp-connecting-ip",
    "--ingress=internal-and-cloud-load-balancing",
    "scripts/recovery-deliveries.ts",
    "eas env:set preview",
    "eas env:set production",
    "/delete-account",
    "/privacy",
    "apksigner",
    "bundletool",
    "verify-android-16kb.mjs",
  ])
    assert.ok(doc.includes(value), value);
});
test("preflight exercises role separation, deployment origin and recovery sender", () => {
  const env = {
    ...process.env,
    ...production,
    WEB_ORIGIN: web,
    API_INTERNAL_ORIGIN: web,
    EXPO_PUBLIC_API_ORIGIN: web,
    EXPO_PUBLIC_WEB_ORIGIN: web,
    SUPPORT_EMAIL: "qa@cos-qa.in",
    PRIVACY_OPERATOR: "Local QA operator",
    PROJECT_RETENTION_DAYS: "365",
    BACKUP_RETENTION_DAYS: "7",
    PRIVACY_APPROVED: "true",
    MIGRATION_DATABASE_URL: production.DATABASE_URL.replace(
      "runtime@",
      "migrate@",
    ),
    EMAIL_FROM: "QA <qa@cos-qa.in>",
    RESEND_API_KEY: "qa-fixture",
    COS_PLAN_PUBLIC_KEY: generateKeyPairSync("ed25519")
      .publicKey.export({ type: "spki", format: "der" })
      .toString("base64"),
  };
  const run = (changes: Record<string, string>) =>
    spawnSync(
      process.execPath,
      ["--import", "tsx", "scripts/deployment-preflight.mjs"],
      { env: { ...env, ...changes }, encoding: "utf8" },
    );
  const pass = run({});
  assert.equal(pass.status, 0, pass.stderr);
  for (const [key, changes] of [
    [
      "MIGRATION_DATABASE_URL",
      {
        MIGRATION_DATABASE_URL: env.DATABASE_URL.replace(
          "runtime@",
          "runtime:second-password@",
        ),
      },
    ],
    [
      "MIGRATION_DATABASE_URL",
      {
        MIGRATION_DATABASE_URL: env.MIGRATION_DATABASE_URL.replace(
          "/construction?",
          "/other?",
        ),
      },
    ],
    ["COS_PLAN_PUBLIC_KEY", { COS_PLAN_PUBLIC_KEY: "" }],
    ["COS_PLAN_PUBLIC_KEY", { COS_PLAN_PUBLIC_KEY: "invalid" }],
    ["EMAIL_FROM", { EMAIL_FROM: "undeliverable" }],
    ["SUPPORT_EMAIL", { SUPPORT_EMAIL: "example@placeholder.invalid" }],
    ["PROJECT_RETENTION_DAYS", { PROJECT_RETENTION_DAYS: "pending" }],
    ["BACKUP_RETENTION_DAYS", { BACKUP_RETENTION_DAYS: "0" }],
    ["PRIVACY_APPROVED", { PRIVACY_APPROVED: "false" }],
    ["PRIVACY_OPERATOR", { PRIVACY_OPERATOR: "Your Company" }],
  ] as [string, Record<string, string>][]) {
    const rejected = run(changes);
    assert.notEqual(rejected.status, 0, key);
    assert.ok(rejected.stderr.includes(key), rejected.stderr);
  }
});

test("EAS preflight preserves the local iOS simulator profile", () => {
  const result = spawnSync(
    process.execPath,
    ["--import", "tsx", "scripts/deployment-preflight.mjs", "eas"],
    {
      encoding: "utf8",
      env: {
        ...process.env,
        EAS_BUILD_PROFILE: "simulator",
        EAS_BUILD_PLATFORM: "ios",
        EXPO_PUBLIC_API_ORIGIN: "",
        EXPO_PUBLIC_WEB_ORIGIN: "",
      },
    },
  );
  assert.equal(result.status, 0, result.stderr);
});
