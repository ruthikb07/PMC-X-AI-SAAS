import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID, createHash } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";
import { once } from "node:events";
import { createServer, type AddressInfo } from "node:net";
import { execFileSync, spawn } from "node:child_process";
import { setTimeout as wait } from "node:timers/promises";
import { Pool } from "pg";
import { imageFixture } from "./image.mjs";

test(
  "PMC project authorization on an upgraded database",
  { timeout: 120000 },
  async (t) => {
    const url = new URL(process.env.DATABASE_URL!);
    assert.ok(["127.0.0.1", "localhost"].includes(url.hostname));
    const admin = new Pool({ connectionString: url.href });
    const name = "cos_roles_" + randomUUID().replaceAll("-", "");
    await admin.query("CREATE DATABASE " + name);
    url.pathname = "/" + name;
    const db = new Pool({ connectionString: url.href });
    const reservation = createServer();
    reservation.listen(0, "127.0.0.1");
    await once(reservation, "listening");
    const port = (reservation.address() as AddressInfo).port;
    const origin = "http://127.0.0.1:" + port;
    const env = {
      ...process.env,
      DATABASE_URL: url.href,
      WEB_ORIGIN: origin,
      PORT: String(port),
      HOST: "127.0.0.1",
      RESEND_API_KEY: "",
      EMAIL_FROM: "",
      BETTER_AUTH_SECRET: randomUUID() + randomUUID(),
      EVIDENCE_DIR: ".local/test-evidence/" + name,
    };
    let api: ReturnType<typeof spawn> | undefined;
    t.after(async () => {
      if (reservation.listening) reservation.close();
      if (api && api.exitCode === null) {
        const ended = once(api, "exit");
        api.kill();
        await ended;
      }
      await db.end();
      await admin.query("DROP DATABASE " + name + " WITH (FORCE)");
      await admin.end();
    });
    const migrate = () =>
      execFileSync(
        process.execPath,
        ["--import", "tsx", "apps/api/src/migrate.ts"],
        { env },
      );
    // Reproduce the 099 database, including its Better Auth tables and exact migration ledger.
    execFileSync(
      process.execPath,
      [
        "--import",
        "tsx",
        "--input-type=module",
        "-e",
        "import {auth,pool} from './apps/api/src/config.ts'; import {getMigrations} from 'better-auth/db/migration'; await (await getMigrations(auth.options)).runMigrations();await pool.end();",
      ],
      { env },
    );
    const dir = new URL("../packages/database/migrations/", import.meta.url);
    await db.query(
      "CREATE TABLE schema_migrations(name text PRIMARY KEY,digest text NOT NULL,applied_at timestamptz DEFAULT now())",
    );
    for (const file of (await readdir(dir))
      .filter((file) => /^0\d\d_.*\.sql$/.test(file))
      .sort()) {
      const sql = (await readFile(new URL(file, dir), "utf8")).replace(
        /\r\n/g,
        "\n",
      );
      await db.query(sql);
      await db.query(
        "INSERT INTO schema_migrations(name,digest) VALUES($1,$2)",
        [file, createHash("sha256").update(sql).digest("hex")],
      );
    }
    const fixture = randomUUID();
    await db.query(
      'INSERT INTO "user"(id,name,email,"emailVerified","createdAt","updatedAt") VALUES($1,\'Legacy\',$2,true,now(),now())',
      [fixture, fixture + "@example.test"],
    );
    const company = (
      await db.query(
        "INSERT INTO companies(name,owner_id) VALUES('Legacy', $1) RETURNING id",
        [fixture],
      )
    ).rows[0].id;
    const p = (
      await db.query(
        "INSERT INTO projects(company_id,name) VALUES($1,'Legacy') RETURNING id",
        [company],
      )
    ).rows[0].id;
    await db.query(
      "INSERT INTO members(project_id,user_id,role) VALUES($1,$2,'manager')",
      [p, fixture],
    );
    await db.query(
      "INSERT INTO invitations(digest,project_id,email) VALUES('legacy',$1,'legacy@example.test')",
      [p],
    );
    await t.test(
      "099 membership and pending invitation survive migrations 100 to 102 and repeat migration",
      async () => {
        migrate();
        migrate();
        assert.equal(
          (await db.query("SELECT count(*)::int n FROM schema_migrations"))
            .rows[0].n,
          102,
        );
        assert.equal(
          (
            await db.query(
              "SELECT role FROM members WHERE project_id=$1 AND user_id=$2",
              [p, fixture],
            )
          ).rows[0].role,
          "manager",
        );
        assert.equal(
          (
            await db.query(
              "SELECT role FROM invitations WHERE digest='legacy' AND redeemed_at IS NULL",
            )
          ).rows[0].role,
          "engineer",
        );
      },
    );
    await new Promise<void>((resolve) => reservation.close(() => resolve()));
    api = spawn(process.execPath, ["--import", "tsx", "apps/api/src/main.ts"], {
      env,
      stdio: "ignore",
      windowsHide: true,
    });
    // Startup counts against the existing test deadline. Never fall through
    // to account creation if the upgraded database has not become ready.
    while (true) {
      t.signal.throwIfAborted();
      if (api.exitCode !== null || api.signalCode !== null)
        throw Error("Fixture API exited before readiness");
      const health = await fetch(origin + "/v1/health", {
        signal: t.signal,
        redirect: "error",
      }).catch((error: unknown) => {
        if (
          (error as { cause?: { code?: string } })?.cause?.code !==
          "ECONNREFUSED"
        )
          throw error;
        return null;
      });
      if (health?.ok) {
        assert.equal((await health.json()).status, "ready");
        break;
      }
      await health?.body?.cancel();
      await wait(100, undefined, { signal: t.signal });
    }
    async function call(
      path: string,
      token: string,
      body?: unknown,
      status = body === undefined ? 200 : 201,
    ) {
      const result = await fetch(origin + path, {
        method: body === undefined ? "GET" : "POST",
        headers: {
          authorization: "Bearer " + token,
          origin,
          "content-type": "application/json",
        },
        body: JSON.stringify(body),
      });
      assert.equal(result.status, status, path);
      return result.headers.get("content-type")?.includes("json")
        ? result.json()
        : result.arrayBuffer();
    }
    async function signup(label: string) {
      const email = label + "@example.test";
      const result = await fetch(origin + "/api/auth/sign-up/email", {
        method: "POST",
        headers: { "content-type": "application/json", origin },
        body: JSON.stringify({ email, name: label, password: randomUUID() }),
      });
      assert.equal(result.status, 200);
      return {
        token: result.headers.get("set-auth-token")!,
        id: (await result.json()).user.id,
        email,
      };
    }
    const owner = await signup("owner"),
      manager = await signup("checker"),
      user = await signup("specialist");
    const org = await call("/v1/companies", owner.token, { name: "Roles" });
    const project = await call(
      "/v1/companies/" + org.id + "/projects",
      owner.token,
      { name: "Role fixtures" },
    );
    const base = "/v1/projects/" + project.id;
    const invite = (token: string, email: string, role: string, status = 201) =>
      call(base + "/invitations", token, { email, role }, status);
    const grant = async (role: string) => {
      const i = await invite(manager.token, user.email, role);
      await call("/v1/join", user.token, { code: i.code });
    };
    await call("/v1/join", manager.token, {
      code: (await invite(owner.token, manager.email, "manager")).code,
    });
    const pkg = (
      await call(base + "/dimensions/packages", owner.token, {
        name: "Package",
      })
    ).id;
    const location = (
      await call(base + "/dimensions/locations", owner.token, { name: "Level" })
    ).id;
    const photo = imageFixture("png", 35);
    const roles = [
      "commercial_manager",
      "planner",
      "qa_hse",
      "procurement_store",
      "client_viewer",
    ];
    const boq = () => ({
      operation: randomUUID(),
      expectedRevision: 0,
      currency: "INR",
      items: [
        {
          code: "CUT",
          description: "Cut",
          unit: "m",
          quantity: "1",
          rate: "25",
        },
      ],
    });
    const calendar = {
      operation: randomUUID(),
      code: "SITE",
      name: "Site",
      expectedRevision: 0,
      timeZone: "UTC",
      workingDays: [1, 2, 3, 4, 5],
      exceptions: [],
      reason: "Working week",
    };
    const checklist = {
      operation: randomUUID(),
      code: "QA",
      name: "Quality",
      expectedRevision: 0,
      items: ["Surface"],
    };
    const defect = {
      operation: randomUUID(),
      title: "Surface crack",
      description: "Documented crack",
      severity: "major",
      day: "2026-01-01",
      location,
      package: pkg,
      photo,
    };
    const material = {
      operation: randomUUID(),
      expectedRevision: 0,
      code: "BRICK",
      unit: "each",
      name: "Brick",
      category: "Masonry",
      specification: "Red",
      active: true,
    };
    const review = "/" + randomUUID() + "/review";
    await t.test(
      "appointment and cancellation authority covers every PMC role",
      async () => {
        await invite(manager.token, user.email, "manager", 403);
        for (const role of ["engineer", ...roles]) {
          const id = (await invite(manager.token, user.email, role)).id;
          assert.ok(
            (await call(base, manager.token)).pendingInvitations.some(
              (r: { id: string }) => r.id === id,
            ),
          );
          await call(
            base + "/invitations/" + id + "/cancel",
            manager.token,
            {},
          );
        }
        for (const role of roles) {
          await grant(role);
          const pending = await invite(owner.token, user.email, "engineer");
          await invite(user.token, user.email, "engineer", 403);
          await call(
            base + "/invitations/" + pending.id + "/cancel",
            user.token,
            {},
            403,
          );
          await call(
            base + "/invitations/" + pending.id + "/cancel",
            owner.token,
            {},
          );
        }
      },
    );
    await t.test(
      "an independent manager approves a BOQ once and the preparer is denied",
      async () => {
        const version = await call(base + "/boq", owner.token, boq());
        const approve = base + "/boq/" + version.revision + "/approve";
        await call(approve, owner.token, {}, 403);
        await call(approve, manager.token, {});
        await call(approve, manager.token, {});
        await call(approve, owner.token, {}, 403);
        const audits = await db.query(
          "SELECT actor FROM audit WHERE entity=$1 AND action='boq.approved'",
          [version.id],
        );
        assert.deepEqual(audits.rows, [{ actor: manager.id }]);
      },
    );
    await t.test(
      "commercial role revises BOQ and reads cash flow within commercial authority",
      async () => {
        await grant("commercial_manager");
        const rows = await call(base + "/boq", user.token);
        const v = await call(base + "/boq", user.token, {
          ...boq(),
          expectedRevision: rows[0]?.revision ?? 0,
        });
        await call(
          base + "/boq/" + v.revision + "/approve",
          user.token,
          {},
          403,
        );
        await call(base + "/boq/" + v.revision + "/approve", manager.token, {});
        await call(base + "/cash-flow", user.token);
        await call(base + "/calendars", user.token, calendar, 403);
        await call(base + "/inspections/templates", user.token, checklist, 403);
        await call(base + "/materials", user.token, material, 403);
      },
    );
    await t.test(
      "planner edits calendars and activities and cannot approve bills or orders",
      async () => {
        await grant("planner");
        await call(base + "/calendars", user.token, calendar);
        await call(base + "/activity-network", user.token, {
          operation: randomUUID(),
          code: "A",
          name: "Set out",
          expectedRevision: 0,
          task: null,
          calendar: "SITE",
          calendarRevision: 1,
          earliestStart: "2027-01-01",
          duration: 2,
          predecessors: [],
          reason: "Initial schedule",
        });
        await call(base + "/boq", user.token, boq(), 403);
        await call(
          base + "/contractor-bills" + review,
          user.token,
          { decision: "accepted" },
          403,
        );
        await call(
          base + "/purchase-orders" + review,
          user.token,
          { decision: "issued", reason: "Test" },
          403,
        );
      },
    );
    await t.test(
      "QA issues checklists and opens an NCR without commercial or schedule authority",
      async () => {
        await grant("qa_hse");
        await call(base + "/inspections/templates", user.token, checklist);
        const found = await call(base + "/defects", user.token, defect);
        await call(base + "/nonconformances", user.token, {
          operation: randomUUID(),
          reference: "NCR",
          description: "Rectify",
          assignee: user.id,
          due: "2099-01-01",
          source: { kind: "defect", id: found.id },
        });
        await call(base + "/boq", user.token, boq(), 403);
        await call(
          base + "/purchase-orders" + review,
          user.token,
          { decision: "issued", reason: "Test" },
          403,
        );
        await call(
          base + "/activity-network/baselines/reviews",
          user.token,
          {
            operation: randomUUID(),
            version: 1,
            decision: "approved",
            reason: "Baseline",
          },
          403,
        );
      },
    );
    await t.test(
      "procurement registers demand and issues an RFQ without QA or planning authority",
      async () => {
        await grant("procurement_store");
        const m = await call(base + "/materials", user.token, material);
        const s = await call(base + "/suppliers", user.token, {
          operation: randomUUID(),
          expectedRevision: 0,
          code: "SUP",
          name: "Supplier",
          trade: "Masonry",
          active: true,
        });
        const q = await call(base + "/requisitions", user.token, {
          operation: randomUUID(),
          package: pkg,
          requiredBy: "2099-02-01",
          purpose: "Site",
          lines: [{ material: m.id, revision: 1, quantity: "2" }],
        });
        await call(base + "/requisitions/" + q.id + "/review", manager.token, {
          decision: "approved",
          reason: "Checked",
        });
        await call(base + "/rfqs", user.token, {
          operation: randomUUID(),
          requisition: q.id,
          closingDate: "2099-01-01",
          instructions: "Quote",
          recipients: [{ supplier: s.id, revision: 1 }],
        });
        await call(base + "/boq", user.token, boq(), 403);
        await call(base + "/calendars", user.token, calendar, 403);
        await call(
          base + "/nonconformances/" + randomUUID() + "/events",
          user.token,
          {
            operation: randomUUID(),
            expectedRevision: 0,
            action: "closed",
            reason: "Test",
          },
          403,
        );
      },
    );
    await t.test(
      "client reads project progress, schedule and issued drawings with no operational access",
      async () => {
        // A role change must hide the user's own pending field evidence too.
        await grant("engineer");
        const task = await call(base + "/tasks", owner.token, {
          name: "Progress fixture",
          assignee: user.id,
          location_id: location,
          package_id: pkg,
          unit: "m",
          planned: "10",
          due: "2099-01-01",
        });
        const report = {
          task_id: task.id,
          work_date: "2026-01-01",
          quantity: "2",
          notes: "Internal field notes",
          photo,
        };
        const approved = await call(base + "/reports", user.token, {
          ...report,
          operation: randomUUID(),
        });
        await call(base + "/reports/" + approved.id + "/review", owner.token, {
          decision: "approved",
          version: 1,
        });
        await call(base + "/reports", user.token, {
          ...report,
          operation: randomUUID(),
          work_date: "2026-01-02",
          quantity: "3",
        });
        await grant("client_viewer");
        const overview = await call(base, user.token);
        assert.equal(
          overview.tasks.find((row: { id: string }) => row.id === task.id)
            .approved,
          "2.000",
        );
        assert.ok(!JSON.stringify(overview).includes(report.notes));
        for (const key of [
          "members",
          "pendingInvitations",
          "reorderAlerts",
          "audit",
          "reports",
        ])
          assert.deepEqual(overview[key], []);
        assert.equal(overview.locations[0].id, location);
        assert.equal(overview.packages[0].id, pkg);
        const network = await call(base + "/activity-network", user.token);
        assert.ok(
          network.activities.some((a: { code: string }) => a.code === "A"),
        );
        assert.equal(network.recoveryPlans, undefined);
        await call(base + "/activity-network/field-progress", user.token);
        for (const audience of ["project", "procurement"]) {
          const doc = await call(base + "/documents", owner.token, {
            name: audience,
            expectedRevision: 0,
            image: photo,
            audience,
          });
          const list = await call(base + "/documents", user.token);
          assert.equal(
            list.some((d: { id: string }) => d.id === doc.id),
            audience === "project",
          );
          await call(
            base + "/documents/" + doc.id + "/1",
            user.token,
            undefined,
            audience === "project" ? 200 : 404,
          );
        }
        for (const endpoint of [
          "materials",
          "boq",
          "suppliers",
          "cash-flow",
          "contractor-bills",
          "intelligence/overview",
          "execution",
          "control-tower",
        ]) {
          await call(base + "/" + endpoint, user.token, undefined, 403);
        }
        await call(
          base + "/reports",
          user.token,
          {
            operation: randomUUID(),
            task_id: randomUUID(),
            work_date: "2026-01-01",
            quantity: "1",
            notes: "Field",
            photo,
          },
          403,
        );
        await call(base + "/defects", user.token, defect, 403);
        await call(base + "/boq", user.token, boq(), 403);
        await invite(user.token, user.email, "engineer", 403);
      },
    );
    await t.test(
      "read-only project membership rejects writes before input validation",
      async () => {
        await grant("client_viewer");
        await call(base + "/reports", user.token, {}, 403);
        await call(base + "/documents", user.token, {}, 403);
      },
    );
    await t.test(
      "project-only specialists cannot access the organization-wide operations register",
      async () => {
        await grant("planner");
        await call(
          "/v1/companies/" + org.id + "/enterprise",
          user.token,
          undefined,
          403,
        );
      },
    );
    await t.test(
      "manager can revoke a specialist grant immediately",
      async () => {
        await grant("qa_hse");
        await call(base + "/members/" + user.id + "/revoke", manager.token, {});
        await call(base + "/inspections", user.token, undefined, 404);
      },
    );
  },
);
test("fresh PostgreSQL database applies migrations 001 to 102 twice", async (t) => {
  const source = new URL(process.env.DATABASE_URL!);
  assert.ok(["127.0.0.1", "localhost"].includes(source.hostname));
  const admin = new Pool({ connectionString: source.href });
  const name = "cos_fresh_roles_" + randomUUID().replaceAll("-", "");
  await admin.query("CREATE DATABASE " + name);
  source.pathname = "/" + name;
  const db = new Pool({ connectionString: source.href });
  t.after(async () => {
    await db.end();
    await admin.query("DROP DATABASE " + name + " WITH (FORCE)");
    await admin.end();
  });
  const run = () =>
    execFileSync(
      process.execPath,
      ["--import", "tsx", "apps/api/src/migrate.ts"],
      { env: { ...process.env, DATABASE_URL: source.href } },
    );
  run();
  const ledger = async () =>
    (
      await db.query(
        "SELECT name,digest,applied_at FROM schema_migrations ORDER BY name",
      )
    ).rows;
  const first = await ledger();
  assert.equal(first.length, 102);
  assert.equal(first.at(-3)?.name, "100_granular_project_roles.sql");
  assert.equal(first.at(-2)?.name, "101_setup_receipts.sql");
  assert.equal(first.at(-1)?.name, "102_project_email.sql");
  run();
  assert.deepEqual(await ledger(), first);
});
