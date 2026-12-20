import { createHash } from "node:crypto";
import {
  readFile,
  mkdir,
  writeFile,
  rename,
  rm,
  mkdtemp,
} from "node:fs/promises";
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join, resolve, delimiter } from "node:path";
import { fileURLToPath } from "node:url";
import components from "../tools/pdf-renderer/components.json" with { type: "json" };
const root = fileURLToPath(new URL("../", import.meta.url));
const target = join(root, ".local", "pdf-renderer");
const localJdk = join(root, ".local/toolchains/jdk-21");
const jdk =
  process.env.COS_PDF_JAVA_HOME ||
  (existsSync(localJdk) ? localJdk : process.env.JAVA_HOME);
if (!jdk) throw Error("Set COS_PDF_JAVA_HOME to a JDK 21 installation.");
await mkdir(target, { recursive: true });
const work = await mkdtemp(join(target, "setup-"));
try {
  const jars = [];
  for (const lib of components) {
    const file = lib.name + "-" + lib.version + ".jar",
      installed = join(target, file);
    let bytes;
    if (process.argv[2])
      bytes = await readFile(join(resolve(process.argv[2]), file));
    else if (existsSync(installed)) bytes = await readFile(installed);
    else {
      const uri =
        "https://repo.maven.apache.org/maven2/" +
        lib.group.replaceAll(".", "/") +
        "/" +
        lib.name +
        "/" +
        lib.version +
        "/" +
        file;
      const res = await fetch(uri, { signal: AbortSignal.timeout(60000) });
      if (!res.ok)
        throw Error("Could not download " + file + ", HTTP " + res.status);
      bytes = Buffer.from(await res.arrayBuffer());
    }
    if (
      createHash("sha512").update(bytes).digest("hex") !== lib.hashes[0].content
    )
      throw Error("SHA-512 mismatch for " + file);
    await writeFile(join(work, file), bytes);
    jars.push(file);
  }
  const compiler = join(
    jdk,
    "bin",
    process.platform === "win32" ? "javac.exe" : "javac",
  );
  const result = spawnSync(
    compiler,
    [
      "--release",
      "21",
      "-encoding",
      "UTF-8",
      "-cp",
      jars.map((f) => join(work, f)).join(delimiter),
      "-d",
      work,
      join(root, "tools/pdf-renderer/RenderPdf.java"),
    ],
    { windowsHide: true, stdio: "inherit", timeout: 60000 },
  );
  if (result.error || result.status !== 0)
    throw Error("PDF worker compilation failed.");
  for (const file of [...jars, "RenderPdf.class", "RenderPdf$Frames.class"])
    await rename(join(work, file), join(target, file));
  console.log(
    "Verified five rendering libraries and compiled the local PDF worker.",
  );
} finally {
  await rm(work, { recursive: true, force: true });
}
