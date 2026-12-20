// Validate inputs without connecting to a provider or logging private URLs.
import { readFileSync, statSync, writeFileSync } from "node:fs";
import {
  publicPolicy,
  supportEmail,
  operatorName,
} from "../apps/web/public-policy.mjs";
import {
  publicOrigin,
  releaseOrigins,
} from "../packages/contracts/public-origin.ts";
import {
  databaseOptions,
  allowedOrigins,
  clientIpHeaders,
} from "../apps/api/src/deployment-config.ts";

// Match the documented Mumbai single-domain deployment. Emit only derived
// public inputs. File output is opt-in and must never replace an existing file.
function prepare(env) {
  const host = env.STAGING_DOMAIN ?? "";
  const project = env.STAGING_PROJECT ?? "";
  if (
    !/^[a-z0-9.-]+$/.test(host) ||
    host.length > 253 ||
    !/[a-z]/.test(host.split(".").at(-1)) ||
    publicOrigin("https://" + host) !== "https://" + host ||
    host.endsWith(".")
  )
    throw Error(
      "Set STAGING_DOMAIN to the approved public DNS name without scheme, port or path.",
    );
  if (!/^[a-z][a-z0-9-]{4,28}[a-z0-9]$/.test(project))
    throw Error("Set STAGING_PROJECT to the approved staging project ID.");
  const site = "https://" + host;
  const lines = [];
  for (const name of [
    "WEB_ORIGIN",
    "EXPO_PUBLIC_WEB_ORIGIN",
    "EXPO_PUBLIC_API_ORIGIN",
    "API_INTERNAL_ORIGIN",
  ])
    lines.push(name + "=" + site);
  lines.push("COS_FIREBASE_BUCKET=" + project + "-construction-evidence");
  lines.push("TRUSTED_IP_HEADERS=x-gcp-connecting-ip");
  const args = process.argv.slice(3);
  if (!args.length) return console.log(lines.join("\n"));
  if (args.length !== 2 || args[0] !== "--out" || !args[1])
    throw Error("Use prepare --out with a new draft file path.");
  try {
    writeFileSync(args[1], lines.join("\n") + "\n", {
      flag: "wx",
      mode: 0o600,
    });
  } catch {
    throw Error(
      "Could not create a new draft. Choose an unused path in an existing folder.",
    );
  }
  console.log(
    "Draft created with four public addresses, a proposed bucket and the proxy header. Verify ownership and routing before use.",
  );
}
function releaseDatabase(pg, env, name) {
  const db = new pg.Client(
    databaseOptions({ ...env, DATABASE_URL: env[name] }),
  );
  const host = db.host.toLowerCase().replace(/\.$/, "");
  if (
    !host ||
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host === "::1" ||
    host === "[::1]" ||
    /^127\./.test(host) ||
    host === "0.0.0.0" ||
    (host.startsWith("/") && !host.startsWith("/cloudsql/"))
  )
    throw Error(
      name + " must identify the hosted database for this deployment.",
    );
  if (
    db.host.startsWith("/cloudsql/") &&
    db.host.split(":")[1] !== "asia-south1"
  )
    throw Error(
      "Use the Mumbai Cloud SQL instance for this staging deployment.",
    );
  return db;
}
function checkRoles(runtime, migrator) {
  if (
    migrator.user === runtime.user ||
    migrator.host !== runtime.host ||
    migrator.database !== runtime.database ||
    migrator.port !== runtime.port
  )
    throw Error(
      "MIGRATION_DATABASE_URL needs a distinct role on the same staging database.",
    );
}
function validBucket(name) {
  return (
    typeof name === "string" &&
    /^[a-z0-9][a-z0-9._-]+[a-z0-9]$/.test(name) &&
    name.length <= 222 &&
    name.split(".").every((part) => part && part.length <= 63) &&
    !/^(?:[0-9]+\.){3}[0-9]+$/.test(name)
  );
}
async function validate(mode, env) {
  if (!["deployment", "eas", "mobile"].includes(mode))
    throw Error("Expected deployment, eas or mobile.");
  if (
    mode === "eas" &&
    (env.EAS_BUILD_PROFILE === "development" ||
      (env.EAS_BUILD_PLATFORM === "ios" &&
        env.EAS_BUILD_PROFILE === "simulator"))
  )
    return;
  if (
    mode === "eas" &&
    !["preview", "production"].includes(env.EAS_BUILD_PROFILE)
  )
    throw Error("Choose a reviewed EAS distribution profile.");
  if (mode === "deployment") {
    const { default: pg } = await import("pg");
    const { validEmailFrom } =
      await import("../apps/api/src/email-delivery.ts");
    const production = { ...env, NODE_ENV: "production" };
    publicPolicy(production);
    const { planPublicKey } = await import("../apps/api/src/plan-grant.ts");
    planPublicKey(env.COS_PLAN_PUBLIC_KEY);
    if (!publicOrigin(env.WEB_ORIGIN))
      throw Error("WEB_ORIGIN requires the hosted HTTPS origin.");
    const allowed = allowedOrigins(env.WEB_ORIGIN, production);
    if (!allowed.has(env.EXPO_PUBLIC_WEB_ORIGIN))
      throw Error("EXPO_PUBLIC_WEB_ORIGIN must be an allowed origin.");
    if (!publicOrigin(env.API_INTERNAL_ORIGIN))
      throw Error(
        "API_INTERNAL_ORIGIN requires the HTTPS rewrite destination.",
      );
    clientIpHeaders(production);
    const runtime = releaseDatabase(pg, production, "DATABASE_URL");
    if (
      !env.MIGRATION_DATABASE_URL ||
      env.MIGRATION_DATABASE_URL === env.DATABASE_URL
    )
      throw Error("Supply a separate MIGRATION_DATABASE_URL.");
    const migrator = releaseDatabase(pg, production, "MIGRATION_DATABASE_URL");
    checkRoles(runtime, migrator);
    if (
      !validBucket(env.COS_FIREBASE_BUCKET) ||
      !env.BETTER_AUTH_SECRET ||
      env.BETTER_AUTH_SECRET.length < 32 ||
      env.BETTER_AUTH_SECRET.startsWith("GENERATE_")
    )
      throw Error(
        "Configure a private evidence bucket and BETTER_AUTH_SECRET.",
      );
    if (!env.RESEND_API_KEY || !validEmailFrom(env.EMAIL_FROM))
      throw Error(
        "Configure RESEND_API_KEY and EMAIL_FROM for the documented recovery worker.",
      );
  }
  releaseOrigins(env.EXPO_PUBLIC_API_ORIGIN, env.EXPO_PUBLIC_WEB_ORIGIN);
  const { cli, build } = JSON.parse(
    readFileSync(new URL("../apps/mobile/eas.json", import.meta.url), "utf8"),
  );
  if (
    cli.appVersionSource !== "remote" ||
    build.preview.distribution !== "internal" ||
    build.preview.android.buildType !== "apk" ||
    build.preview.environment !== "preview" ||
    build.production.environment !== "production" ||
    build.production.android.buildType !== "app-bundle" ||
    build.production.autoIncrement !== true
  )
    throw Error(
      "EAS version source, environment or Android artifact profile is invalid.",
    );
}
async function checklist(env) {
  const names = {
    "Operator and retention": [
      "SUPPORT_EMAIL",
      "PRIVACY_OPERATOR",
      "PRIVACY_APPROVED",
      "PROJECT_RETENTION_DAYS",
      "BACKUP_RETENTION_DAYS",
    ],
    "HTTPS applications": [
      "WEB_ORIGIN",
      "EXPO_PUBLIC_WEB_ORIGIN",
      "EXPO_PUBLIC_API_ORIGIN",
      "API_INTERNAL_ORIGIN",
    ],
    "Storage and access": [
      "TRUSTED_IP_HEADERS",
      "DATABASE_URL",
      "MIGRATION_DATABASE_URL",
      "COS_FIREBASE_BUCKET",
      "BETTER_AUTH_SECRET",
      "COS_PLAN_PUBLIC_KEY",
    ],
    "Recovery mail": ["RESEND_API_KEY", "EMAIL_FROM"],
    "Local Android signing": [
      "CONSTRUCTION_ANDROID_KEYSTORE",
      "CONSTRUCTION_ANDROID_KEY_ALIAS",
      "CONSTRUCTION_ANDROID_STORE_PASSWORD",
      "CONSTRUCTION_ANDROID_KEY_PASSWORD",
    ],
  };
  const { default: pg } = await import("pg");
  const production = { ...env, NODE_ENV: "production" };
  const { planPublicKey } = await import("../apps/api/src/plan-grant.ts");
  const { validEmailFrom } = await import("../apps/api/src/email-delivery.ts");
  if (!env.TRUSTED_IP_HEADERS?.trim())
    console.log(
      "TRUSTED_IP_HEADERS uses the production default. Ingress overwrite remains unverified.",
    );
  function problem(k) {
    const value = env[k]?.trim();
    try {
      if (k === "TRUSTED_IP_HEADERS") {
        clientIpHeaders(production);
        return false;
      }
      if (!value) return true;
      if (k === "DATABASE_URL" || k === "MIGRATION_DATABASE_URL")
        releaseDatabase(pg, production, k);
      if (k === "SUPPORT_EMAIL") supportEmail(value);
      if (k === "PRIVACY_OPERATOR") operatorName(value);
      if (k === "COS_FIREBASE_BUCKET") return !validBucket(env[k]);
      if (k === "CONSTRUCTION_ANDROID_KEYSTORE") {
        const file = statSync(env[k]);
        return !file.isFile() || file.size === 0;
      }
      if (k === "MIGRATION_DATABASE_URL" && env.DATABASE_URL) {
        let runtime;
        try {
          runtime = releaseDatabase(pg, production, "DATABASE_URL");
        } catch {
          return false;
        } // The runtime field has its own error.
        checkRoles(runtime, releaseDatabase(pg, production, k));
      }
      if (k === "COS_PLAN_PUBLIC_KEY") planPublicKey(value);
      if (k === "BETTER_AUTH_SECRET")
        return value.length < 32 || value.startsWith("GENERATE_");
      if (k === "EMAIL_FROM") return !validEmailFrom(value);
      if (k.endsWith("RETENTION_DAYS")) return !/^[1-9]\d{0,4}$/.test(env[k]);
      if (k.endsWith("ORIGIN")) return publicOrigin(env[k]) !== env[k];
      if (k === "PRIVACY_APPROVED") return env[k] !== "true";
      return false;
    } catch {
      return true;
    }
  }
  let missing = 0;
  for (const [group, keys] of Object.entries(names)) {
    const issues = keys.filter(problem);
    missing += issues.length;
    console.log(group + " — " + (issues.join(", ") || "present, unverified"));
  }
  let invalid = false;
  for (const mode of ["deployment", "mobile"]) {
    try {
      await validate(mode, env);
      console.log(mode + " configuration validated locally.");
    } catch {
      invalid = true;
      console.log(
        mode + " validation failed. Run its preflight separately for details.",
      );
    }
  }
  console.log(
    missing +
      " missing or unsuitable settings. Values suppressed. No connectivity, signing or release approval checked.",
  );
  if (invalid || missing) process.exitCode = 1;
}
try {
  const mode = process.argv[2] ?? "deployment";
  if (mode === "prepare") prepare(process.env);
  else if (mode === "checklist") await checklist(process.env);
  else {
    await validate(mode, process.env);
    console.log("Preflight passed (" + mode + ").");
  }
} catch (error) {
  console.error("Preflight failed:", error.message);
  process.exitCode = 1;
}
