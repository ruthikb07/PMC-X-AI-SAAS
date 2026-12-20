import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import type { IncomingMessage } from "node:http";
import type { TestContext } from "node:test";
import type { Pool, QueryConfig } from "pg";
import { auth, pool } from "../apps/api/src/config.ts";
import { PilotController } from "../apps/api/src/controller.ts";
import { ControlTowerController } from "../apps/api/src/control-tower.ts";

export async function checkCloudPublishing(
  t: TestContext,
  db: Pool,
  origin: string,
  user: string,
  token: string,
  company: string,
) {
  await t.test(
    "credentialed origin preflight and actual response",
    async () => {
      const options = (site: string) =>
        fetch(origin + "/api/auth/sign-in/email", {
          method: "OPTIONS",
          headers: {
            Origin: site,
            "Access-Control-Request-Method": "POST",
            "Access-Control-Request-Headers": "authorization,content-type",
          },
        });
      const foreign = await options("https://foreign.example");
      assert.equal(foreign.status, 403);
      assert.equal(foreign.headers.get("access-control-allow-origin"), null);
      const result = await options(origin);
      assert.equal(result.status, 204);
      assert.equal(await result.text(), "");
      for (const response of [
        result,
        await fetch(origin + "/v1/health", { headers: { Origin: origin } }),
      ]) {
        assert.equal(
          response.headers.get("access-control-allow-origin"),
          origin,
        );
        assert.equal(
          response.headers.get("access-control-allow-credentials"),
          "true",
        );
        assert.match(response.headers.get("vary") ?? "", /origin/i);
      }
      assert.match(
        result.headers.get("access-control-allow-methods") ?? "",
        /POST/i,
      );
      for (const name of ["authorization", "content-type"])
        assert.ok(
          result.headers
            .get("access-control-allow-headers")
            ?.toLowerCase()
            .includes(name),
        );
    },
  );
  await t.test(
    "auth requests persist separate proxy client counters",
    async () => {
      for (const ip of ["192.0.2.41", "192.0.2.41", "192.0.2.42"]) {
        const res = await fetch(origin + "/api/auth/sign-out", {
          method: "POST",
          headers: {
            Origin: origin,
            "X-GCP-Connecting-IP": ip,
            "X-Forwarded-For": "192.0.2.99",
            "Content-Type": "application/json",
          },
          body: "{}",
        });
        assert.equal(res.status, 200);
      }
      const rows = await db.query(
        `SELECT key,count::int FROM "rateLimit" WHERE key IN ('192.0.2.41|/sign-out','192.0.2.42|/sign-out') ORDER BY key`,
      );
      assert.deepEqual(
        rows.rows.map((r) => r.count),
        [2, 1],
      );
    },
  );
  await t.test("pool uses verified TLS unless no-verify is explicit", () => {
    for (const [value, expected] of [
      ["", false],
      ["require", true],
      ["true", true],
      ["no-verify", false],
    ] as const) {
      const actual = execFileSync(
        process.execPath,
        [
          "--import",
          "tsx",
          "--input-type=module",
          "-e",
          `import {pool} from './apps/api/src/config.ts';import pg from 'pg';const ssl=new pg.Client(pool.options).ssl;console.log(JSON.stringify([!!ssl, ssl === true || (ssl && ssl.rejectUnauthorized !== false)]));await pool.end()`,
        ],
        { env: { ...process.env, DATABASE_SSL: value }, encoding: "utf8" },
      );
      assert.deepEqual(JSON.parse(actual), [Boolean(value), expected], value);
    }
  });
  await t.test("Cloud Run PORT and HOST select the listener", () => {
    const output = execFileSync(
      process.execPath,
      [
        "--import",
        "tsx",
        "--input-type=module",
        "-e",
        `import {NestApplication} from '@nestjs/core';NestApplication.prototype.listen=async function(...args){console.log('listen='+JSON.stringify(args));await this.close()};await import('./apps/api/src/main.ts');`,
      ],
      {
        env: {
          ...process.env,
          PORT: "8080",
          API_PORT: "4210",
          HOST: "0.0.0.0",
          API_LISTEN: "127.0.0.1",
        },
        encoding: "utf8",
      },
    );
    assert.equal(
      output.split(/\r?\n/).find((s) => s.startsWith("listen=")),
      'listen=[8080,"0.0.0.0"]',
    );
  });
  await t.test(
    "legacy calendars, current organization zone and UTC backfill",
    async () => {
      const client = await db.connect();
      try {
        await client.query("BEGIN");
        await client.query(
          "CREATE SCHEMA timezone_upgrade; SET LOCAL search_path=timezone_upgrade,pg_catalog",
        );
        await client.query(`CREATE TABLE projects(id int PRIMARY KEY,company_id int);
        CREATE TABLE project_calendars(project_id int,time_zone text);
        CREATE TABLE current_organization_settings(company_id int,timezone text);
        INSERT INTO projects VALUES(1,1),(2,1),(3,2),(4,3),(5,1),(6,1);
        INSERT INTO project_calendars VALUES(1,'Asia/Kolkata'),(1,'Asia/Kolkata'),(2,'UTC'),(2,'Asia/Kolkata'),(6,'Invalid/Zone');
        INSERT INTO current_organization_settings VALUES(1,'America/Los_Angeles'),(3,'Invalid/Zone')`);
        await client.query(
          await readFile(
            "packages/database/migrations/099_project_reporting_timezone.sql",
            "utf8",
          ),
        );
        await client.query("INSERT INTO projects(id,company_id) VALUES(7,1)");
        assert.deepEqual(
          (
            await client.query(
              "SELECT reporting_timezone FROM projects ORDER BY id",
            )
          ).rows.map((r) => r.reporting_timezone),
          [
            "Asia/Kolkata",
            "America/Los_Angeles",
            "UTC",
            "UTC",
            "America/Los_Angeles",
            "America/Los_Angeles",
            "UTC",
          ],
        );
        await assert.rejects(
          client.query(
            "UPDATE projects SET reporting_timezone='Invalid/Zone' WHERE id=1",
          ),
          { code: "23514" },
        );
      } finally {
        await client.query("ROLLBACK");
        client.release();
      }
    },
  );
  await t.test(
    "project creation persists optional and inherited zones",
    async () => {
      const post = async (path: string, body: unknown) =>
        fetch(origin + path, {
          method: "POST",
          headers: {
            Origin: origin,
            Authorization: "Bearer " + token,
            "Content-Type": "application/json",
          },
          body: JSON.stringify(body),
        });
      const org = await post("/v1/companies", { name: "Time zone fixtures" });
      assert.equal(org.status, 201);
      const id = (await org.json()).id;
      await db.query(
        `INSERT INTO organization_settings_revisions(company_id,revision,default_currency,timezone,code_prefix,fiscal_year_start_month,retention_days,export_watermark,reason,actor,operation,fingerprint)
      VALUES($1,1,'USD','America/Los_Angeles','FIX',1,365,'','test',$2,gen_random_uuid(),'test')`,
        [id, user],
      );
      for (const [fields, expected] of [
        [{ reportingTimezone: "Asia/Kolkata" }, "Asia/Kolkata"],
        [{}, "America/Los_Angeles"],
      ] as const) {
        const result = await post("/v1/companies/" + id + "/projects", {
          name: "Site",
          ...fields,
        });
        assert.equal(result.status, 201);
        const project = (await result.json()).id;
        assert.equal(
          (
            await db.query(
              "SELECT reporting_timezone FROM projects WHERE id=$1",
              [project],
            )
          ).rows[0].reporting_timezone,
          expected,
        );
      }
      assert.equal(
        (
          await post("/v1/companies/" + id + "/projects", {
            name: "Invalid",
            reportingTimezone: "Bad/Zone",
          })
        ).status,
        400,
      );
      assert.equal(
        (
          await db.query(
            "SELECT count(*)::int n FROM projects WHERE company_id=$1",
            [id],
          )
        ).rows[0].n,
        2,
      );
    },
  );
  await t.test(
    "all four reports follow project midnight across the DST change",
    async (s) => {
      const client = await db.connect(),
        east = randomUUID(),
        west = randomUUID();
      try {
        // Shadow only report inputs on a dedicated connection. Execute the real report SQL
        // against a frozen transaction clock in a deliberately different session zone.
        await client.query("SET TIME ZONE 'UTC'");
        await client.query(
          "CREATE TEMP TABLE projects(id uuid PRIMARY KEY, company_id uuid, name text, reporting_timezone text)",
        );
        for (const name of [
          "members",
          "tasks",
          "locations",
          "packages",
          "payment_disbursement_register",
        ])
          await client.query(
            `CREATE TEMP TABLE ${name} AS TABLE public.${name} WITH NO DATA`,
          );
        await client.query("ALTER TABLE tasks ADD PRIMARY KEY (id)");
        for (const [id, zone] of [
          [east, "Asia/Kolkata"],
          [west, "America/Los_Angeles"],
        ]) {
          await client.query("INSERT INTO projects VALUES($1,$2,$3,$3)", [
            id,
            company,
            zone,
          ]);
          await client.query(
            "INSERT INTO members(project_id,user_id,role) VALUES($1,$2,'manager')",
            [id, user],
          );
          for (const table of ["locations", "packages"])
            await client.query(
              `INSERT INTO ${table}(id,project_id,name) VALUES($1,$1,'Test')`,
              [id],
            );
          await client.query(
            "INSERT INTO tasks(id,project_id,location_id,package_id,name,planned) VALUES($1,$1,$1,$1,'Test',1)",
            [id],
          );
          await client.query(
            "INSERT INTO payment_disbursement_register(project_id,status) VALUES($1,'recorded')",
            [id],
          );
        }
        let instant = "";
        s.mock.method(auth.api, "getSession", async () => ({
          user: { id: user },
          session: { id: "fixture" },
        }));
        s.mock.method(pool, "query", async () => ({
          rows: [{ pending: false }],
        }));
        s.mock.method(pool, "connect", async () => ({
          release() {},
          query: (query: string | QueryConfig, values?: unknown[]) => {
            const sql = typeof query === "string" ? query : query.text;
            const clock = `TIMESTAMPTZ '${instant}'`;
            return client.query(
              sql
                .replace(/\bCURRENT_TIMESTAMP\b/gi, clock)
                .replace(/\bCURRENT_DATE\b/gi, `(${clock})::date`),
              typeof query === "string" ? values : query.values,
            );
          },
        }));
        const request = { headers: {} } as IncomingMessage;
        const pilot = new PilotController(),
          tower = new ControlTowerController();
        for (const [time, due, expected] of [
          ["2026-03-08T07:59:59Z", "2026-03-07", [1, 0]],
          ["2026-03-08T08:00:00Z", "2026-03-07", [1, 1]],
          ["2026-03-09T06:59:59Z", "2026-03-08", [1, 0]],
          ["2026-03-09T07:00:00Z", "2026-03-08", [1, 1]],
        ] as const) {
          instant = time;
          await client.query("UPDATE tasks SET due=$1", [due]);
          await client.query(
            "UPDATE payment_disbursement_register SET due_date=$1",
            [due],
          );
          const projects = (await tower.overview(request, east, {})).projects,
            portfolio = await pilot.portfolio(request, east);
          for (const [i, id] of [east, west].entries()) {
            const row = projects.find((p) => p.id === id)!;
            const overview = await pilot.overview(request, id);
            assert.deepEqual(
              [
                row.overdueTasks,
                row.pastDueDisbursements,
                portfolio.find((p) => p.id === id)?.overdue,
                Number(overview.tasks[0].overdue),
              ],
              Array(4).fill(expected[i]),
              time + " " + id,
            );
          }
        }
      } finally {
        client.release(true);
      }
    },
  );
  for (const [file, patterns] of [
    [
      "Dockerfile.api",
      [
        /node:24-bookworm-slim/,
        /eclipse-temurin:21-jre/,
        /scripts\/setup-pdf\.mjs/,
        /USER node/,
        /^RUN node scripts\/build-api\.mjs$/m,
        /^CMD \["node", "apps\/api\/dist\/main\.mjs"\]$/m,
      ],
    ],
    [
      "Dockerfile.web",
      [
        /node:24-bookworm-slim/,
        /--frozen-lockfile/,
        /USER node/,
        /next start -H 0.0.0.0 -p/,
      ],
    ],
    [
      ".dockerignore",
      [/^\.git$/m, /^\.local$/m, /^\.env\.\*$/m, /^!\.env\.example$/m],
    ],
  ] as const)
    await t.test(file + " meets the Cloud Run build contract", async () => {
      const source = await readFile(file, "utf8");
      for (const pattern of patterns) assert.match(source, pattern);
      if (file === "Dockerfile.api") {
        const build = await readFile("scripts/build-api.mjs", "utf8");
        assert.match(build, /entryPoints: \["apps\/api\/src\/main\.ts"\]/);
      }
    });
}
