// Validate inputs without connecting to a provider or logging private URLs.
import { readFileSync } from "node:fs";
import { publicPolicy } from "../apps/web/public-policy.mjs";
import {
  publicOrigin,
  releaseOrigins,
} from "../packages/contracts/public-origin.ts";
import {
  databaseOptions,
  allowedOrigins,
  clientIpHeaders,
} from "../apps/api/src/deployment-config.ts";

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
    const runtime = new pg.Client(databaseOptions(production));
    if (
      !env.MIGRATION_DATABASE_URL ||
      env.MIGRATION_DATABASE_URL === env.DATABASE_URL
    )
      throw Error("Supply a separate MIGRATION_DATABASE_URL.");
    const migrator = new pg.Client(
      databaseOptions({
        ...production,
        DATABASE_URL: env.MIGRATION_DATABASE_URL,
      }),
    );
    if (
      migrator.user === runtime.user ||
      migrator.host !== runtime.host ||
      migrator.database !== runtime.database ||
      migrator.port !== runtime.port
    )
      throw Error(
        "MIGRATION_DATABASE_URL needs a distinct role on the same staging database.",
      );
    if (
      runtime.host?.startsWith("/cloudsql/") &&
      runtime.host.split(":")[1] !== "asia-south1"
    )
      throw Error(
        "Use the Mumbai Cloud SQL instance for this staging deployment.",
      );
    if (
      !env.COS_FIREBASE_BUCKET ||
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
try {
  const mode = process.argv[2] ?? "deployment";
  await validate(mode, process.env);
  console.log("Preflight passed (" + mode + ").");
} catch (error) {
  console.error("Preflight failed:", error.message);
  process.exitCode = 1;
}
