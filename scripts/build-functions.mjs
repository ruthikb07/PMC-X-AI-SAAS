import { execFileSync } from "node:child_process";
import { build } from "esbuild";
import { mkdir, copyFile, readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
const dir = resolve(".local/firebase-functions");
await mkdir(dir, { recursive: true });
await build({
  entryPoints: ["apps/api/src/firebase.ts"],
  bundle: true,
  platform: "node",
  target: "node24",
  format: "esm",
  packages: "external",
  outfile: dir + "/index.mjs",
  tsconfig: "tsconfig.json",
});
await copyFile("apps/api/src/validate-image.mjs", dir + "/validate-image.mjs");
const manifest = JSON.parse(await readFile("apps/api/package.json", "utf8"));
// The generated Functions directory is also an npm package root. Cloud build
// tooling resolving it separately cannot inherit pnpm workspace overrides.
const workspace = JSON.parse(await readFile("package.json", "utf8"));
const overrides = {};
for (const [rule, version] of Object.entries(workspace.pnpm.overrides)) {
  const [parent, child] = rule.split(">");
  if (parent.startsWith("exceljs@") || parent.startsWith("archiver-utils@")) {
    (overrides[parent] ??= {})[child] = version;
  }
}
await writeFile(
  dir + "/package.json",
  JSON.stringify(
    {
      name: "construction-os-functions",
      version: "0.1.0",
      private: true,
      type: "module",
      main: "index.mjs",
      engines: { node: "24" },
      dependencies: manifest.dependencies,
      overrides,
    },
    null,
    2,
  ) + "\n",
);

// The SDK derives the emulator manifest from the compiled exports. Producing it here
// avoids a transient HTTP discovery listener during startup on Windows.
execFileSync(
  process.execPath,
  [resolve("node_modules/firebase-functions/lib/bin/firebase-functions.js")],
  {
    cwd: dir,
    windowsHide: true,
    stdio: "inherit",
    env: {
      ...process.env,
      FUNCTIONS_MANIFEST_OUTPUT_PATH: resolve(dir, "functions.yaml"),
    },
  },
);
const discovered = JSON.parse(
  await readFile(resolve(dir, "functions.yaml"), "utf8"),
);
if (!discovered.endpoints?.construction?.httpsTrigger)
  throw Error("Missing Construction OS HTTP function in generated manifest.");
