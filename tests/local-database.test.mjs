import assert from "node:assert/strict";
import { test } from "node:test";
import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { pathToFileURL } from "node:url";

// pg_ctl may not see a process owned by the interactive Windows account.
// Simulate it in a subprocess without touching the actual cluster.
for (const scenario of ["running", "different", "refused", "unauthorized"]) {
  test("invisible local database process: " + scenario, () => {
    const root = mkdtempSync(resolve(tmpdir(), "cos-db-check-"));
    const data = resolve(root, ".local/postgres");
    mkdirSync(data, { recursive: true });
    writeFileSync(resolve(data, "PG_VERSION"), "18");
    writeFileSync(
      resolve(root, ".env"),
      "DATABASE_URL=postgresql://construction@127.0.0.1:55438/postgres\n",
    );
    const body = [
      'import {syncBuiltinESMExports} from "node:module";',
      'import child from "node:child_process";',
      'import pg from "pg";',
      'import {resolve} from "node:path";',
      "process.chdir(" + JSON.stringify(root) + ");",
      'Object.defineProperty(process,"platform",{value:"win32"});',
      "const scenario=" + JSON.stringify(scenario) + ";",
      "const calls=[];let ended=false;",
      'child.spawnSync=(_name,args)=>{calls.push(args.at(-1));return {status:args.at(-1)==="status"?3:0}};',
      "syncBuiltinESMExports();",
      'pg.Client.prototype.connect=async()=>{if(["refused","unauthorized"].includes(scenario))throw Object.assign(Error("connect"),{code:scenario==="refused"?"ECONNREFUSED":"28P01"})};',
      'pg.Client.prototype.query=async()=>({rows:[{data_directory:resolve(scenario==="different"?"other":".local/postgres")}]});',
      "pg.Client.prototype.end=async()=>{ended=true};",
      "let failed=false;try {await import(" +
        JSON.stringify(pathToFileURL(resolve("scripts/postgres.mjs")).href) +
        ")}catch{failed=true}",
      "console.log(JSON.stringify({calls,failed,ended}));",
    ].join("\n");
    try {
      const text = execFileSync(
        process.execPath,
        ["--input-type=module", "-e", body],
        { encoding: "utf8" },
      );
      const got = JSON.parse(text.trim().split("\n").at(-1));
      assert.deepEqual(got, {
        calls: scenario === "refused" ? ["status", "start"] : ["status"],
        failed: ["different", "unauthorized"].includes(scenario),
        ended: true,
      });
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
}
