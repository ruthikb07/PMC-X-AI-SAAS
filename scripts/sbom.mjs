import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import yaml from "js-yaml";
const lock = yaml.load(fs.readFileSync("pnpm-lock.yaml", "utf8"));
const metadata = new Map(),
  noticeTexts = new Map();
function walk(dir) {
  if (!fs.existsSync(dir)) return;
  for (const item of fs.readdirSync(dir, { withFileTypes: true })) {
    if (
      item.name.startsWith(".") ||
      item.isSymbolicLink() ||
      !item.isDirectory()
    )
      continue;
    const d = path.join(dir, item.name);
    if (item.name.startsWith("@")) {
      walk(d);
      continue;
    }
    const manifest = path.join(d, "package.json");
    if (!fs.existsSync(manifest)) continue;
    const p = JSON.parse(fs.readFileSync(manifest, "utf8")),
      id = p.name + "@" + p.version;
    const notices = fs
      .readdirSync(d, { withFileTypes: true })
      .filter(
        (x) =>
          x.isFile() &&
          /^(license|licence|copying|notice|third.party.notices)([. _-]|$)/i.test(
            x.name,
          ),
      );
    for (const n of notices) {
      const txt = fs.readFileSync(path.join(d, n.name), "utf8").trim();
      const hash = createHash("sha256").update(txt).digest("hex");
      if (!noticeTexts.has(hash))
        noticeTexts.set(hash, { txt, files: new Set() });
      noticeTexts.get(hash).files.add(id + "/" + n.name);
    }
    metadata.set(id, {
      license: typeof p.license === "string" ? p.license : p.license?.type,
      repo: typeof p.repository === "string" ? p.repository : p.repository?.url,
      notices: notices.map((x) => x.name),
      hooks: Object.keys(p.scripts ?? {}).filter((s) =>
        ["preinstall", "install", "postinstall"].includes(s),
      ),
    });
    walk(path.join(d, "node_modules"));
  }
}
for (const d of [
  "node_modules",
  "apps/api/node_modules",
  "apps/mobile/node_modules",
  "apps/web/node_modules",
])
  walk(d);
const register = [],
  components = [];
for (const [id, r] of Object.entries(lock.packages)) {
  const split = id.lastIndexOf("@"),
    name = id.slice(0, split),
    version = id.slice(split + 1),
    meta = metadata.get(id);
  const purl = "pkg:npm/" + name.replace("@", "%40") + "@" + version;
  const component = { type: "library", name, version, purl, "bom-ref": purl };
  if (meta?.license) component.licenses = [{ expression: meta.license }];
  const integrity = r.resolution?.integrity;
  if (integrity?.startsWith("sha512-"))
    component.hashes = [
      {
        alg: "SHA-512",
        content: Buffer.from(integrity.slice(7), "base64").toString("hex"),
      },
    ];
  components.push(component);
  register.push({ id, ...meta, installedHere: !!meta });
}
const nativeCrypto = {
  type: "library",
  group: "io.github.ronickg",
  name: "openssl",
  version: "3.3.2-1",
  purl: "pkg:maven/io.github.ronickg/openssl@3.3.2-1?type=aar",
  licenses: [{ expression: "Apache-2.0" }],
  hashes: [
    {
      alg: "SHA-256",
      content:
        "bdd7fdc6d5534b0c3d1d1b233de4c7a688086aa8b13dcee70699a178a89ee298",
    },
  ],
};
components.push({ ...nativeCrypto, "bom-ref": nativeCrypto.purl });
for (const [name, digest] of Object.entries({
  "work-runtime":
    "e6a9d70a9357132e0823ba84e1692c38ee73abec173fca82842361fb7dcd61a412e2e962eca6da9a13609f12081777c87d1a284bd27e83ba1e1946bbcc5c7d24",
  "work-runtime-ktx":
    "48f4ca5a58675d34564266a07f4d7f76f18a71ac3add1c2883e763535f0e26a576dc2a5d3e61c3feb072013999c5444834566716666e3c8b12cf121c286aca1f",
})) {
  const version = "2.10.5";
  const purl = `pkg:maven/androidx.work/${name}@${version}?type=aar`;
  components.push({
    type: "library",
    group: "androidx.work",
    name,
    version,
    purl,
    "bom-ref": purl,
    licenses: [{ expression: "Apache-2.0" }],
    hashes: [{ alg: "SHA-512", content: digest }],
  });
}
components.push(
  ...JSON.parse(fs.readFileSync("tools/pdf-renderer/components.json", "utf8")),
);
fs.mkdirSync("docs/licenses", { recursive: true });
fs.writeFileSync(
  "docs/licenses/sbom.cdx.json",
  JSON.stringify(
    {
      bomFormat: "CycloneDX",
      specVersion: "1.5",
      version: 1,
      metadata: {
        component: {
          type: "application",
          name: "Construction OS",
          version: "0.1.0",
        },
      },
      components,
    },
    null,
    2,
  ) + "\n",
);
fs.writeFileSync(
  "docs/licenses/register.json",
  JSON.stringify(register, null, 2) + "\n",
);
fs.writeFileSync(
  "docs/licenses/THIRD_PARTY_NOTICES.txt",
  [...noticeTexts.values()]
    .map((v) => [...v.files].sort().join("\n") + "\n\n" + v.txt)
    .join("\n\n========================================\n\n") + "\n",
);
console.log(
  components.length +
    " locked components; " +
    register.filter((x) => x.installedHere).length +
    " inspected package manifests; " +
    noticeTexts.size +
    " distinct notice texts.",
);
console.log(
  "Review list:",
  register
    .filter(
      (x) =>
        x.license && /GPL|MPL|SEE LICENSE|BUSL|UNLICENSED/i.test(x.license),
    )
    .map((x) => x.id + " " + x.license)
    .join(", "),
);
