import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID, randomBytes } from "node:crypto";
import { request } from "playwright-core";
import { origin } from "./office-browser.mjs";
import { Pool } from "pg";

let ip = 190;
async function client(t) {
  const ctx = await request.newContext({
    baseURL: origin,
    extraHTTPHeaders: {
      Origin: origin,
      "x-gcp-connecting-ip": "198.51.100." + ip++,
    },
  });
  t.after(() => ctx.dispose());
  const reg = await ctx.post("/api/auth/sign-up/email", {
    data: {
      name: "Pilot tester",
      email: randomUUID() + "@example.test",
      password: randomBytes(20).toString("hex"),
    },
  });
  assert.equal(reg.ok(), true, "Sign-up " + reg.status());
  return async (path, data, status = 201) => {
    const res = await ctx.post("/v1/" + path, { data });
    const body = await res.json();
    if (status)
      assert.equal(
        res.status(),
        status,
        path + " " + (body.message ?? res.status()),
      );
    return { ...body, http: res.status() };
  };
}
async function setup(t) {
  const call = await client(t);
  const company = await call("companies", { name: "Pilot" });
  const projects = "companies/" + company.id + "/projects";
  const plan = (maxActiveProjects, status = 201, state = "active") =>
    call(
      "companies/" + company.id + "/enterprise/entitlements",
      {
        operation: randomUUID(),
        planName: "Pilot",
        status: state,
        effectiveFrom: "2020-01-01",
        expiresOn: "2099-01-01",
        enabledModules: ["core", "handover"],
        maxActiveProjects,
        reason: "Test project limit",
      },
      status,
    );
  const archive = (project, action, status = 201, operation = randomUUID()) =>
    call(
      "projects/" + project.id + "/handover-packages/archive",
      { operation, action, reason: "Storage schedule" },
      status,
    );
  return { call, company, projects, plan, archive };
}
test("legacy duplicate company and project submits resolve to one identity", async (t) => {
  const { call, company, projects } = await setup(t);
  assert.equal((await call("companies", { name: " Pilot " })).id, company.id);
  const p = await call(projects, { name: "Tower" });
  assert.equal((await call(projects, { name: "Tower" })).id, p.id);
});
test("setup retries survive quota, reject changed facts and isolate users", async (t) => {
  const call = await client(t),
    outsider = await client(t);
  const c = { name: "Atlas", operation: randomUUID() };
  const [a, b] = await Promise.all([
    call("companies", c),
    call("companies", c),
  ]);
  assert.equal(a.id, b.id);
  await call("companies", { ...c, name: "Other" }, 409);
  assert.notEqual((await outsider("companies", c)).id, a.id);
  const projects = "companies/" + a.id + "/projects";
  const p = {
    name: "North",
    operation: randomUUID(),
    reportingTimezone: "Asia/Kolkata",
  };
  await outsider(projects, p, 404);
  const [x, y] = await Promise.all([call(projects, p), call(projects, p)]);
  assert.equal(x.id, y.id);
  await call(projects, { ...p, reportingTimezone: "UTC" }, 409);
  await call("companies/" + a.id + "/enterprise/entitlements", {
    operation: randomUUID(),
    planName: "Pilot",
    status: "active",
    effectiveFrom: "2020-01-01",
    expiresOn: "2099-01-01",
    enabledModules: ["core"],
    maxActiveProjects: 1,
    reason: "One active job",
  });
  assert.deepEqual(await call(projects, p), x);
  await call(projects, { ...p, operation: randomUUID() }, 403);
  const dbName = process.env.PILOT_QA_DB;
  if (dbName) {
    assert.match(dbName, /^cos_pilot_[a-f0-9]{16}$/);
    const url = new URL(process.env.DATABASE_URL);
    assert.equal(url.hostname, "127.0.0.1");
    url.pathname = "/" + dbName;
    const db = new Pool({ connectionString: url.href });
    t.after(() => db.end());
    const r = await db.query(
      "select action,count(*)::int as n from audit where company_id=$1 and action in ('company.created','project.created') group by action order by action",
      [a.id],
    );
    assert.deepEqual(r.rows, [
      { action: "company.created", n: 1 },
      { action: "project.created", n: 1 },
    ]);
    console.log("One company and project creation audit event each.");
  }
});
test("parallel requests cannot claim the last project slot twice", async (t) => {
  const { call, projects, plan } = await setup(t);
  await plan(1);
  const items = await Promise.all(
    Array.from({ length: 8 }, (_, i) =>
      call(projects, { name: "Block " + i }, 0),
    ),
  );
  assert.deepEqual(
    items.map((r) => r.http).sort(),
    [201, 403, 403, 403, 403, 403, 403, 403],
  );
});
test("restoring a project obeys limits and the current entitlement", async (t) => {
  const { call, projects, plan, archive } = await setup(t);
  const a = await call(projects, { name: "A" });
  await archive(a, "archived");
  await plan(1);
  const b = await call(projects, { name: "B" });
  await archive(a, "restored_active", 403);
  await archive(b, "archived");
  await plan(1, 201, "suspended");
  await archive(a, "restored_active", 403);
  await plan(1);
  const op = randomUUID();
  const restored = await archive(a, "restored_active", 201, op);
  assert.equal(
    (await archive(a, "restored_active", 201, op)).revision,
    restored.revision,
  );
});
test("a smaller plan cannot strand active projects", async (t) => {
  const { call, projects, plan, archive } = await setup(t);
  await call(projects, { name: "East" });
  const west = await call(projects, { name: "West" });
  await plan(1, 409);
  await archive(west, "archived");
  await plan(1);
});
test("restore and create share a single available place", async (t) => {
  const { call, projects, plan, archive } = await setup(t);
  const p = await call(projects, { name: "First" });
  await archive(p, "archived");
  await plan(1);
  const replies = await Promise.all([
    archive(p, "restored_active", 0),
    call(projects, { name: "Last" }, 0),
  ]);
  assert.deepEqual(replies.map((r) => r.http).sort(), [201, 403]);
});

test("new creation cannot race a plan reduction below current usage", async (t) => {
  const { call, projects, plan } = await setup(t);
  await plan(2);
  await call(projects, { name: "West" });
  const [addition, change] = await Promise.all([
    call(projects, { name: "East" }, 0),
    plan(1, 0),
  ]);
  assert.ok(
    (addition.http === 201 && change.http === 409) ||
      (addition.http === 403 && change.http === 201),
    JSON.stringify([addition.http, change.http]),
  );
});
test("failed setup rolls back its receipt and explicit new operations permit identical names", async (t) => {
  const { call, projects } = await setup(t);
  const data = { operation: randomUUID(), name: "Block 3" };
  await call(projects, { ...data, reportingTimezone: "No/Such_Timezone" }, 400);
  const a = await call(projects, { ...data, reportingTimezone: "UTC" });
  const b = await call(projects, {
    ...data,
    operation: randomUUID(),
    reportingTimezone: "UTC",
  });
  assert.notEqual(a.id, b.id);
});
