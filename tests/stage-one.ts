import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { IncomingMessage } from "node:http";
import type { TestContext } from "node:test";
import type { Pool } from "pg";
import { execFileSync } from "node:child_process";
import { auth, pool } from "../apps/api/src/config.ts";
import { transaction } from "../apps/api/src/access.ts";
import { budgetVariance } from "../apps/api/src/budget-variance.ts";
import { budgetCommitments } from "../apps/api/src/budget-commitments.ts";
import { CashFlowController } from "../apps/api/src/cash-flow.ts";
import { ControlTowerController } from "../apps/api/src/control-tower.ts";
import { CostForecastsController } from "../apps/api/src/cost-forecasts.ts";

export async function checkStageOne(
  t: TestContext,
  fixture: Pool,
  project: string,
  user: string,
) {
  const request = { headers: {} } as IncomingMessage;
  await t.test(
    "pool accepts environment overrides and rejects an unbounded connection wait",
    () => {
      const read = (timeout: string) =>
        JSON.parse(
          execFileSync(
            process.execPath,
            [
              "--import",
              "tsx",
              "--input-type=module",
              "-e",
              "import {pool} from './apps/api/src/config.ts'; console.log(JSON.stringify([pool.options.max,pool.options.idleTimeoutMillis,pool.options.connectionTimeoutMillis])); await pool.end();",
            ],
            {
              encoding: "utf8",
              env: {
                ...process.env,
                PG_POOL_MAX: "3",
                PG_POOL_IDLE_TIMEOUT_MS: "250",
                PG_POOL_CONNECTION_TIMEOUT_MS: timeout,
              },
            },
          ),
        );
      assert.deepEqual(read("400"), [3, 250, 400]);
      assert.deepEqual(read("0"), [3, 250, 5000]);
    },
  );
  await t.test("pool bounds and idle disconnect listener", () => {
    assert.deepEqual(
      [
        pool.options.max,
        pool.options.idleTimeoutMillis,
        pool.options.connectionTimeoutMillis,
        pool.listenerCount("error") > 0,
      ],
      [10, 10000, 5000, true],
    );
  });
  for (const broken of ["BEGIN", "ROLLBACK"]) {
    await t.test("evicts client on failed " + broken, async (s) => {
      const socket = Error("disconnected"),
        original = Error("work failed");
      let released: unknown;
      s.mock.method(pool, "connect", async () => ({
        query: async (sql: string) => {
          if (sql === broken) throw socket;
        },
        release: (err: unknown) => {
          released = err;
        },
      }));
      await assert.rejects(
        transaction(async () => {
          throw original;
        }),
        (err) => err === (broken === "BEGIN" ? socket : original),
      );
      assert.equal(released, socket);
    });
  }
  await t.test("exact signed decimal cents", async () => {
    const { toCents, fromCents } =
      await import("../packages/contracts/money.ts");
    for (const [s, n] of [
      ["-10.50", -1050n],
      ["-0.01", -1n],
      ["0.00", 0n],
      ["9007199254740993.19", 900719925474099319n],
    ] as const) {
      assert.equal(toCents(s), n);
      assert.equal(fromCents(n), s);
    }
    assert.throws(() => toCents("1.001"));
  });
  const db = await fixture.connect();
  try {
    t.mock.method(auth.api, "getSession", async () => ({
      user: { id: user },
      session: { id: "fixture" },
    }));
    t.mock.method(pool, "query", async () => ({ rows: [{ pending: false }] }));
    t.mock.method(pool, "connect", async () => ({
      query: db.query.bind(db),
      release() {},
    }));
    // Shadow only this session's report inputs. Current write rules reject mixed
    // approved currencies and duplicate dates, so these are read-model fixtures.
    for (const table of [
      "project_budget_proposals",
      "project_budget_reviews",
      "cost_code_revisions",
      "purchase_orders",
      "purchase_order_decisions",
      "supplier_offers",
      "supplier_offer_lines",
      "materials",
      "delivery_schedules",
    ]) {
      await db.query(
        `CREATE TEMP TABLE ${table} AS TABLE public.${table} WITH NO DATA`,
      );
    }
    await db.query(
      "INSERT INTO cost_code_revisions(project_id,code,revision,name) VALUES($1,'A',1,'Labor')",
      [project],
    );
    await db.query(
      `INSERT INTO project_budget_proposals(id,project_id,revision,currency,total,lines)
      SELECT gen_random_uuid(),$1,r,c,v,jsonb_build_array(jsonb_build_object('code','A','revision',1,'amount',v)) FROM (VALUES(1,'INR',10.00),(2,'USD',20.00),(3,'INR',30.00)) x(r,c,v)`,
      [project],
    );
    await db.query(
      "INSERT INTO project_budget_reviews(project_id,proposal_id,decision) SELECT project_id,id,'approved' FROM project_budget_proposals",
    );
    const cash = () => new CashFlowController().report(request, project, {});
    await t.test(
      "forecast snapshot adds signed actuals in exact cents",
      async (s) => {
        s.after(async () => {
          await db.query(
            "DROP TABLE IF EXISTS pg_temp.expenditure_register,pg_temp.cost_forecasts,pg_temp.documents,pg_temp.document_revisions,pg_temp.audit",
          );
        });
        for (const table of [
          "expenditure_register",
          "cost_forecasts",
          "documents",
          "document_revisions",
          "audit",
        ]) {
          await db.query(
            `CREATE TEMP TABLE ${table} AS TABLE public.${table} WITH NO DATA`,
          );
        }
        const doc = randomUUID();
        // The register groups by document ID and selects its dependent name.
        await db.query("ALTER TABLE documents ADD PRIMARY KEY (id)");
        await db.query(
          "INSERT INTO documents(id,project_id,name) VALUES($1,$2,'fixture')",
          [doc, project],
        );
        await db.query(
          "INSERT INTO document_revisions(document_id,project_id,revision) VALUES($1,$2,1)",
          [doc, project],
        );
        await db.query(
          "INSERT INTO expenditure_register(project_id,code,code_revision,currency,amount,status) VALUES($1,'A',1,'EUR',-10.50,'posted')",
          [project],
        );
        const forecasts = new CostForecastsController();
        const basis = (await forecasts.register(request, project)).bases.find(
          (r) => r.currency === "EUR",
        )!;
        await forecasts.submit(request, project, {
          operation: randomUUID(),
          currency: "EUR",
          expectedRevision: 0,
          basisKey: basis.basisKey,
          assumptions: "credit",
          document: doc,
          documentRevision: 1,
          lines: [
            { code: "A", revision: 1, etc: "1.00", assumption: "remaining" },
          ],
        });
        const snapshot = (await db.query("SELECT snapshot FROM cost_forecasts"))
          .rows[0].snapshot;
        assert.deepEqual(
          [snapshot.eac, snapshot.lines[0].eac],
          ["-9.50", "-9.50"],
        );
      },
    );
    const expected = [
      ["INR", "30.00"],
      ["USD", "20.00"],
    ];
    for (const [label, read] of [
      ["commitments", () => budgetCommitments(db, project)],
      ["variance", async () => (await budgetVariance(db, project)).currencies],
      ["cash flow", async () => (await cash()).currencies],
    ] as const) {
      await t.test(
        label + " retains the latest approved budget in each currency",
        async () => {
          assert.deepEqual(
            (await read()).map((r: { currency: string; budget: string }) => [
              r.currency,
              r.budget,
            ]),
            expected,
          );
        },
      );
    }
    await t.test("same-day tranches conserve rounded order value", async () => {
      const order = randomUUID(),
        offer = randomUUID(),
        material = randomUUID();
      await db.query(
        "INSERT INTO purchase_orders(project_id,id,number,offer_id,delivery_on) VALUES($1,$2,1,$3,'2026-01-01')",
        [project, order, offer],
      );
      await db.query(
        "INSERT INTO purchase_order_decisions(project_id,order_id,decision) VALUES($1,$2,'issued')",
        [project, order],
      );
      await db.query(
        "INSERT INTO supplier_offers(project_id,id,currency,tax,freight) VALUES($1,$2,'INR',0,0)",
        [project, offer],
      );
      await db.query(
        "INSERT INTO materials(project_id,id,code) VALUES($1,$2,'M')",
        [project, material],
      );
      await db.query(
        "INSERT INTO supplier_offer_lines(project_id,offer_id,material_id,quantity,rate) VALUES($1,$2,$3,1,0.01)",
        [project, offer, material],
      );
      await db.query(
        "INSERT INTO delivery_schedules(project_id,order_id,material_id,revision,tranches) VALUES($1,$2,$3,1,$4)",
        [
          project,
          order,
          material,
          JSON.stringify(
            Array(2).fill({ due: "2026-01-01", quantity: "0.500" }),
          ),
        ],
      );
      const report = await cash();
      assert.deepEqual(
        report.sources
          .filter((s: { kind: string }) => s.kind === "purchase_delivery")
          .map((s: { amount: string }) => s.amount)
          .sort(),
        ["0.00", "0.01"],
      );
    });
    await t.test(
      "tower queries leave no session prepared statements",
      async () => {
        await new ControlTowerController().overview(request, project, {});
        assert.deepEqual(
          (await db.query("SELECT name FROM pg_prepared_statements")).rows,
          [],
        );
      },
    );
    for (const self of [true, false]) {
      await t.test(
        self
          ? "forecast rejects its preparer before inserting a review"
          : "forecast review waits for the submission currency lock",
        async (s) => {
          const id = randomUUID(),
            blocker = await fixture.connect();
          try {
            await blocker.query("BEGIN");
            await blocker.query(
              "SELECT pg_advisory_xact_lock(hashtextextended($1::uuid::text || $2,74))",
              [project, "USD"],
            );
            await db.query("SET lock_timeout='200ms'");
            // Supply only the immutable forecast header. Inserts fail the test
            // if the API reaches them before the maker guard or currency lock.
            s.mock.method(pool, "connect", async () => ({
              query: (sql: string, args: unknown[]) =>
                sql.includes("SELECT * FROM cost_forecasts")
                  ? {
                      rows: [
                        {
                          actor: self ? user : "another-preparer",
                          currency: "USD",
                        },
                      ],
                    }
                  : sql.includes("INSERT INTO cost_forecast_reviews")
                    ? Promise.reject(Error("unexpected review insert"))
                    : db.query(sql, args),
              release() {},
            }));
            if (self) await blocker.query("ROLLBACK");
            await assert.rejects(
              new CostForecastsController().decide(request, project, id, {
                operation: randomUUID(),
                decision: "returned",
                reason: "Needs revision",
              }),
              self ? { status: 403 } : { code: "55P03" },
            );
          } finally {
            await blocker.query("ROLLBACK");
            blocker.release();
            await db.query("RESET lock_timeout");
          }
        },
      );
    }
  } finally {
    db.release(true);
  }
}
