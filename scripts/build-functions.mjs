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
    },
    null,
    2,
  ) + "\n",
);
