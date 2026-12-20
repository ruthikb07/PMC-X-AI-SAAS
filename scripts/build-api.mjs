// Keep application code and the isolated PNG decoder together. Native packages,
// file-backed fonts and providers with dynamic runtime loading stay external.
import { build } from "esbuild";
import { copyFile } from "node:fs/promises";
const out = "apps/api/dist";
await build({
  entryPoints: ["apps/api/src/main.ts"],
  outfile: out + "/main.mjs",
  format: "esm",
  target: "node24",
  platform: "node",
  external: [
    "sharp",
    "pdfkit",
    "pg",
    "firebase-admin",
    "@aws-sdk/*",
    "@nestjs/microservices",
    "@nestjs/websockets",
    "class-transformer",
    "class-validator",
  ],
  banner: {
    js: 'import { createRequire as cosRequire } from "node:module"; const require = cosRequire(import.meta.url);',
  },
  bundle: true,
  keepNames: true,
  tsconfig: "tsconfig.json",
});
await copyFile("apps/api/src/validate-image.mjs", out + "/validate-image.mjs");
console.log("Built the API entry point and its image worker.");
