import { spawn, execFileSync } from "node:child_process";
import { resolve, delimiter, join } from "node:path";
import { existsSync } from "node:fs";
import { runReviewEscalations } from "./review-escalations.mjs";
const root = resolve(".");
const project = "demo-construction-os";
const importDir = process.env.COS_FIREBASE_IMPORT_DIR
  ? resolve(process.env.COS_FIREBASE_IMPORT_DIR)
  : undefined;
if (importDir && !existsSync(join(importDir, "firebase-export-metadata.json")))
  throw Error("Selected local Firebase export is missing its metadata file.");
const java = join(root, ".local", "toolchains", "jdk-21");
const env = {
  ...process.env,
  GCLOUD_PROJECT: project,
  // The launcher waits for this cold worker before it retries a health check.
  FUNCTIONS_DISCOVERY_TIMEOUT: process.env.FUNCTIONS_DISCOVERY_TIMEOUT ?? "60",
  // Only enable inference after an explicit local installation.
  COS_LOCAL_ASSISTANT:
    process.env.COS_LOCAL_ASSISTANT ??
    (existsSync(resolve(".local/assistant/installed")) ? "qwen3" : ""),
  COS_PDF_RUNTIME: resolve(".local/pdf-renderer"),
  COS_FIREBASE_BUCKET: project + ".appspot.com",
  EVIDENCE_DIR: resolve(".local/evidence"),
  FIREBASE_EMULATORS_PATH: resolve(".local/toolchains/firebase-emulators"),
  XDG_CONFIG_HOME: resolve(".local/firebase-cli-config"),
  CI: "true",
};
if (existsSync(java)) {
  env.JAVA_HOME = java;
  env.PATH = join(java, "bin") + delimiter + process.env.PATH;
}
if (
  !env.DATABASE_URL ||
  !["127.0.0.1", "localhost"].includes(new URL(env.DATABASE_URL).hostname)
)
  throw Error("Local emulators require the local PostgreSQL URL.");
if (env.GOOGLE_APPLICATION_CREDENTIALS || env.FIREBASE_TOKEN)
  throw Error(
    "Remove cloud credentials from the emulator process environment.",
  );
execFileSync(process.execPath, ["scripts/build-functions.mjs"], {
  stdio: "inherit",
});
const run = spawn(
  process.execPath,
  [
    "node_modules/firebase-tools/lib/bin/firebase.js",
    "emulators:start",
    "--only",
    "functions,storage",
    "--project",
    project,
    ...(importDir ? ["--import", importDir] : []),
  ],
  { env, stdio: "inherit", windowsHide: true },
);
const workerStop = new AbortController();
const worker = runReviewEscalations(env.DATABASE_URL, workerStop.signal);
const recovery = env.COS_RECOVERY_WEBHOOK_URL
  ? spawn(
      process.execPath,
      ["--import", "tsx", "scripts/recovery-deliveries.ts"],
      {
        env,
        stdio: "inherit",
        windowsHide: true,
      },
    )
  : undefined;
run.on("exit", async (code) => {
  workerStop.abort();
  recovery?.kill();
  await worker;
  process.exitCode = code ?? 1;
});
