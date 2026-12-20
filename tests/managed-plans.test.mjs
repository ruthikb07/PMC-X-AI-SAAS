import assert from "node:assert/strict";
import test from "node:test";
import { Pool } from "pg";
import { spawn, execFileSync } from "node:child_process";
import {
  randomBytes,
  randomUUID,
  generateKeyPairSync,
  sign,
} from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:net";
import { setTimeout as pause } from "node:timers/promises";
import { readFileSync, writeFileSync, mkdirSync, rmSync } from "node:fs";

test("dependency readiness preserves database precision", () => {
  const source = readFileSync("apps/api/src/project-intelligence.ts", "utf8");
  assert.equal(
    source.includes("Number(predTask.approved)"),
    false,
    "Do not compare approved quantities as floating point",
  );
  assert.match(source, /coalesce\(a.approved,0\) < t.planned\) AS incomplete/);
});
test(
  "managed plans reject owner self-grants and preserve approval, quota, replay and audit history",
  { timeout: 120000 },
  async (t) => {
    const url = new URL(process.env.DATABASE_URL);
    assert.ok(["localhost", "127.0.0.1"].includes(url.hostname));
    const admin = new Pool({ connectionString: url.href });
    const name = "cos_plan_" + randomBytes(8).toString("hex");
    await admin.query("CREATE DATABASE " + name);
    url.pathname = "/" + name;
    const db = new Pool({ connectionString: url.href });
    const socket = createServer();
    let api;
    t.after(async () => {
      if (socket.listening) socket.close();
      if (api && api.exitCode === null && api.signalCode === null) {
        const ended = once(api, "exit");
        api.kill();
        await ended;
      }
      await db.end();
      await admin.query("DROP DATABASE " + name + " WITH (FORCE)");
      await admin.end();
    });
    socket.listen(0, "127.0.0.1");
    await once(socket, "listening");
    const port = String(socket.address().port);
    const web = "http://127.0.0.1:" + port;
    const { publicKey, privateKey } = generateKeyPairSync("ed25519");
    const env = {
      ...process.env,
      DATABASE_URL: url.href,
      MIGRATION_DATABASE_URL: "",
      WEB_ORIGIN: web,
      HOST: "127.0.0.1",
      PORT: port,
      API_PORT: port,
      API_LISTEN: "127.0.0.1",
      BETTER_AUTH_SECRET: randomBytes(48).toString("hex"),
      S3_BUCKET: "",
      COS_FIREBASE_BUCKET: "",
      EVIDENCE_DIR: ".local/test-evidence/" + name,
      COS_PLAN_PUBLIC_KEY: publicKey
        .export({ type: "spki", format: "der" })
        .toString("base64"),
    };
    execFileSync(
      process.execPath,
      ["--import", "tsx", "apps/api/src/migrate.ts"],
      { env },
    );
    await new Promise((resolve) => socket.close(resolve));
    api = spawn(process.execPath, ["--import", "tsx", "apps/api/src/main.ts"], {
      env,
      windowsHide: true,
      stdio: "ignore",
    });
    for (let i = 0; i < 100; i++) {
      assert.equal(api.exitCode, null);
      if (
        await fetch(web + "/v1/health")
          .then((r) => r.ok)
          .catch(() => false)
      )
        break;
      await pause(250);
    }
    const register = async () => {
      const res = await fetch(web + "/api/auth/sign-up/email", {
        method: "POST",
        headers: { Origin: web, "content-type": "application/json" },
        body: JSON.stringify({
          name: "Plan QA",
          email: randomUUID() + "@example.test",
          password: randomBytes(20).toString("hex"),
        }),
      });
      assert.ok(res.ok, "Registration " + res.status);
      return res.headers.get("set-auth-token");
    };
    const owner = await register(),
      other = await register();
    async function post(path, value, status = 201, user = owner) {
      const res = await fetch(web + "/v1/companies" + path, {
        method: "POST",
        headers: {
          Origin: web,
          Authorization: "Bearer " + user,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(value),
      });
      assert.equal(res.status, status, path);
      return res.json();
    }
    const c = (await post("", { name: "Managed" })).id;
    const d = (await post("", { name: "Independent" })).id;
    const route = (id) => "/" + id + "/enterprise/entitlements";
    const plan = {
      operation: randomUUID(),
      planName: "Pilot",
      status: "active",
      effectiveFrom: "2020-01-01",
      expiresOn: "2099-12-31",
      enabledModules: ["core", "handover"],
      maxActiveProjects: 1,
      reason: "Pilot approval",
    };
    await post(route(c), plan, 403);
    await post("/" + c + "/projects", { name: "No plan" }, 403);
    function grant(data, expectedRevision) {
      const bytes = Buffer.from(
        JSON.stringify(["construction-os/plan/v1", c, expectedRevision, data]),
      );
      return {
        ...data,
        vendorGrant: {
          expectedRevision,
          signature: sign(null, bytes, privateKey).toString("base64"),
        },
      };
    }
    mkdirSync(env.EVIDENCE_DIR, { recursive: true });
    const input = env.EVIDENCE_DIR + "/plan.json";
    writeFileSync(
      input,
      JSON.stringify({ company: c, expectedRevision: 0, plan }),
      { flag: "wx" },
    );
    const issued = JSON.parse(
      execFileSync(
        process.execPath,
        ["--import", "tsx", "scripts/issue-plan.mjs", input],
        {
          encoding: "utf8",
          input: privateKey.export({ type: "pkcs8", format: "pem" }),
        },
      ),
    );
    rmSync(input);
    const initial = grant(plan, 0);
    assert.deepEqual(issued, { company: c, plan: initial });
    const workspace = await fetch(web + "/v1/workspace", {
      headers: { Authorization: "Bearer " + owner },
    });
    assert.equal((await workspace.json()).managedPlans, true);
    await post(route(d), initial, 403);
    await post(route(c), initial, 403, other);
    await post(route(c), { ...initial, maxActiveProjects: 500 }, 403);
    const row = await post(route(c), initial);
    assert.equal(row.revision, 1);
    assert.equal((await post(route(c), initial)).id, row.id);
    const project = await post("/" + c + "/projects", {
      name: "First",
      reportingTimezone: "Pacific/Kiritimati",
    });
    const overview = await fetch(web + "/v1/projects/" + project.id, {
      headers: { Authorization: "Bearer " + owner },
    });
    assert.equal(overview.status, 200);
    const details = await overview.json();
    assert.equal(details.reportingTimezone, "Pacific/Kiritimati");
    assert.match(details.projectDate, /^\d{4}-\d{2}-\d{2}$/);
    await post("/" + c + "/projects", { name: "Second" }, 403);
    const renewal = { ...plan, operation: randomUUID(), maxActiveProjects: 2 };
    await post(route(c), grant(renewal, 0), 409);
    await post(
      route(c),
      grant({ ...renewal, operation: plan.operation }, 1),
      409,
    );
    const next = await Promise.all(
      [renewal, { ...renewal, operation: randomUUID() }].map(async (data) => {
        const r = await fetch(web + "/v1/companies" + route(c), {
          method: "POST",
          headers: {
            Origin: web,
            Authorization: "Bearer " + owner,
            "Content-Type": "application/json",
          },
          body: JSON.stringify(grant(data, 1)),
        });
        return r.status;
      }),
    );
    assert.deepEqual(next.sort(), [201, 409]);
    assert.equal((await post(route(c), initial)).id, row.id);
    await post("/" + c + "/projects", { name: "Second" });
    // A future renewal must not replace a paid current term early. An
    // already lapsed active grant cannot restore service either.
    const renew = (diff, revision) =>
      grant({ ...renewal, operation: randomUUID(), ...diff }, revision);
    await post(route(c), renew({ effectiveFrom: "2098-01-01" }, 2), 409);
    await post(route(c), renew({ expiresOn: "2020-01-02" }, 2), 409);
    await post(route(c), renew({ maxActiveProjects: 1 }, 2), 409);
    const third = "/" + c + "/projects";
    for (const [rev, status] of [
      [3, "suspended"],
      [4, "expired"],
    ]) {
      const change = renew({ status, maxActiveProjects: 3 }, rev - 1);
      const updated = await post(route(c), change);
      assert.equal(updated.revision, rev);
      assert.equal((await post(route(c), change)).id, updated.id);
      await post(third, { name: "Blocked" }, 403);
      const archive = web + "/v1/projects/" + project.id + "/export";
      assert.equal(
        (
          await fetch(archive, {
            headers: { Authorization: "Bearer " + owner },
          })
        ).status,
        200,
      );
      const outsider = await fetch(archive, {
        headers: { Authorization: "Bearer " + other },
      });
      assert.ok([403, 404].includes(outsider.status));
    }
    const restore = renew({ maxActiveProjects: 3 }, 4);
    assert.equal((await post(route(c), restore)).revision, 5);
    await post(third, { name: "Restored" });
    await post(third, { name: "Above restored quota" }, 403);

    assert.deepEqual(
      (
        await db.query(
          "SELECT revision FROM audit WHERE company_id=$1 AND action='organization.entitlement.updated' ORDER BY revision",
          [c],
        )
      ).rows.map((x) => x.revision),
      [1, 2, 3, 4, 5],
    );
    assert.equal(
      (
        await db.query(
          "SELECT revision FROM current_organization_entitlements WHERE company_id=$1",
          [c],
        )
      ).rows[0].revision,
      5,
    );
  },
);

test("a demo Functions emulator can use local fixtures while hosted and signed environments stay managed", async () => {
  const { managedPlans } = await import("../apps/api/src/plan-grant.ts");
  const demo = {
    K_SERVICE: "construction",
    WEB_ORIGIN: "http://127.0.0.1:3210",
    FUNCTIONS_EMULATOR: "true",
    GCLOUD_PROJECT: "demo-construction-os",
    FIREBASE_STORAGE_EMULATOR_HOST: "127.0.0.1:9199",
  };
  assert.equal(managedPlans(demo), false);
  for (const override of [
    { NODE_ENV: "production" },
    { WEB_ORIGIN: "https://qa.cos-qa.in" },
    { GCLOUD_PROJECT: "cos-qa" },
    { FIREBASE_STORAGE_EMULATOR_HOST: undefined },
    { FUNCTIONS_EMULATOR: "false" },
    { COS_PLAN_PUBLIC_KEY: "configured" },
  ])
    assert.equal(managedPlans({ ...demo, ...override }), true);
});
