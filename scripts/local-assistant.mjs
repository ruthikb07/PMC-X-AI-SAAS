// Optional, local-only Windows development runner. Never included in Firebase builds.
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { mkdir, rename, mkdtemp, access, writeFile } from "node:fs/promises";
import { spawn, execFileSync } from "node:child_process";
import { resolve, join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
const home = resolve(".local/assistant");
const model = "Qwen3-1.7B-Q8_0.gguf";
const runtime = "llama-b13171-bin-win-cpu-x64.zip";
const files = [
  [
    model,
    "https://huggingface.co/Qwen/Qwen3-1.7B-GGUF/resolve/90862c4b9d2787eaed51d12237eafdfe7c5f6077/" +
      model,
    "061b54daade076b5d3362dac252678d17da8c68f07560be70818cace6590cb1a",
  ],
  [
    runtime,
    "https://github.com/ggml-org/llama.cpp/releases/download/b13171/" + runtime,
    "5d91f747a77f5418ba825ec7f6b7a51c31fdbada720a51ad6ba3c3982525fbef",
  ],
];
async function verify(file, sha) {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(file)) hash.update(chunk);
  if (hash.digest("hex") !== sha) throw Error("Unexpected SHA256 for " + file);
}
if (process.platform !== "win32" || process.arch !== "x64")
  throw Error("This installer supports local Windows x64 only.");
await mkdir(home, { recursive: true });
const install = process.argv.includes("--install");
for (const [name, url, digest] of files) {
  const file = join(home, name);
  if (install) {
    const exists = await access(file).then(
      () => true,
      () => false,
    );
    if (!exists) {
      const download = join(await mkdtemp(join(home, "download-")), name);
      execFileSync(
        "curl.exe",
        [
          "--fail",
          "--location",
          "--proto",
          "=https",
          "--retry",
          "2",
          "--output",
          download,
          url,
        ],
        { windowsHide: true, stdio: "inherit" },
      );
      await verify(download, digest);
      await rename(download, file);
    }
  }
  await verify(file, digest);
  console.log("Verified", name, digest);
}
if (install)
  await writeFile(
    join(home, "installed"),
    "cos-qwen3 local development only\n",
  );
if (install || process.argv.includes("--verify")) process.exit(0);
// Extract the verified archive into a new directory so stale DLLs cannot be loaded.
const runtimeDir = await mkdtemp(join(home, "runtime-"));
execFileSync(
  join(process.env.SystemRoot, "System32", "tar.exe"),
  ["-xf", join(home, runtime), "-C", runtimeDir],
  { windowsHide: true },
);
const server = spawn(
  join(runtimeDir, "llama-server.exe"),
  [
    "-m",
    join(home, model),
    "--alias",
    "cos-qwen3",
    "--host",
    "127.0.0.1",
    "--port",
    "18382",
    "--offline",
    "--no-webui",
    "--reasoning",
    "off",
    "--ctx-size",
    "4096",
    "--parallel",
    "1",
    "--threads",
    "4",
    "--log-disable",
  ],
  {
    windowsHide: true,
    stdio: "ignore",
    env: {
      SystemRoot: process.env.SystemRoot,
      PATH: process.env.PATH,
      TEMP: process.env.TEMP,
    },
  },
);
const stop = () => server.kill();
process.once("SIGINT", stop);
process.once("SIGTERM", stop);
process.once("exit", stop);
let ready = false;
for (let i = 0; i < 90 && server.exitCode === null; i++) {
  await delay(1000);
  try {
    const r = await fetch("http://127.0.0.1:18382/v1/models", {
      redirect: "error",
      signal: AbortSignal.timeout(1200),
    });
    if (
      r.ok &&
      (await r.json()).data.some((m) => m.id === "cos-qwen3") &&
      server.exitCode === null
    ) {
      ready = true;
      break;
    }
  } catch {}
}
if (!ready) {
  stop();
  throw Error("Model unavailable. Check memory and port 18382.");
}
console.log(
  "Local Qwen3 ready on 127.0.0.1:18382. Keep this process running while using the assistant.",
);
