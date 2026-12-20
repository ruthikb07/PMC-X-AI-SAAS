import "./rbac-roles.ts";
import { checkStageOne } from "./stage-one.ts";
import { checkCloudPublishing } from "./cloud-publishing.ts";
import { checkScheduledOrderCashFlow } from "./cash-flow.ts";
import { checkCashLedgerReconciliation } from "./cash-ledger-reconciliation.ts";
import { checkPhase4CommercialLifecycle } from "./phase4-commercial.ts";
import { checkPhase5ProcurementLifecycle } from "./phase5-procurement.ts";
import { checkPhase6SchedulingLifecycle } from "./phase6-scheduling.ts";
import { checkPhase9DocumentsWorkflowLifecycle } from "./phase9-documents-workflow.ts";
import { checkPhase10ControlTower } from "./phase10-control-tower.ts";
import { checkPhase11Intelligence } from "./phase11-ai-intelligence.ts";
import { checkPhase12HandoverEnterprise } from "./phase12-handover-enterprise.ts";
import { checkPhase13SecurityOps } from "./phase13-security-ops.ts";
import { checkPhase15Execution } from "./phase15-execution.ts";
import { checkContractorVariations } from "./contractor-variations.ts";
import { checkPaymentCertificates } from "./payment-certificates.ts";
import { checkPaymentDisbursements } from "./payment-disbursements.ts";
import { checkExports } from "./exports.ts";
import { checkPdf } from "./pdf-documents.ts";
import { checkWarranties } from "./handover-warranties.ts";
import { checkCertificates } from "./certificates.ts";
import { checkCostCodes } from "./cost-codes.ts";
import { checkRateAnalyses } from "./rate-analyses.ts";
import { checkReceivables } from "./receivables.ts";
import { checkProjectBudgets } from "./project-budgets.ts";
import { checkBudgetVariance } from "./budget-variance.ts";
import { checkCostForecasts } from "./cost-forecasts.ts";
import {
  checkContractorExpenditure,
  checkExpenditures,
} from "./expenditures.ts";
import { checkCloseout } from "./handover-checklists.ts";
import { checkFinalInspections } from "./final-inspections.ts";
import { companyPortfolio } from "../apps/api/src/company-portfolio.ts";
import { materialRiskBrief } from "../apps/api/src/material-risk.ts";
import { fieldHistory } from "../apps/api/src/field-history.ts";
import { checkPortfolio } from "./company-portfolio.ts";
import { prepareEscalations } from "./review-escalations.ts";
import {
  checkConditionalRoutes,
  checkDocumentApprovals,
  checkDocumentChains,
} from "./document-approvals.ts";
import { checkDocumentSearch } from "./document-search.ts";
import { checkMeetings } from "./meetings.ts";
import { checkTransmittals } from "./transmittals.ts";
import { checkSubmittals } from "./submittals.ts";
import { checkInformationRequests } from "./information-requests.ts";
import { workPermitAcceptance } from "./work-permits.ts";
import test, { type TestContext } from "node:test";
import assert from "node:assert/strict";
import { randomUUID, randomBytes, createHash } from "node:crypto";
import { spawn, execFileSync } from "node:child_process";
import { once } from "node:events";
import { createServer, type AddressInfo } from "node:net";
import { mkdir } from "node:fs/promises";
import { join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { Pool } from "pg";
import { imageFixture } from "./image.mjs";

test(
  "field submission, project authorization, immutable review and isolation",
  { timeout: 600000 },
  async (t) => {
    // The outer limit covers fixture setup and all sequential workflows. Each workflow keeps its own deadline.
    const runCase = (
      name: string,
      run: (context: TestContext) => Promise<void>,
    ) => t.test(name, { timeout: 120000 }, run);
    const root = new URL(process.env.DATABASE_URL!);
    if (!["localhost", "127.0.0.1"].includes(root.hostname))
      throw Error(
        "Integration tests require a disposable local database server.",
      );
    const admin = new Pool({ connectionString: root.href });
    const name = "cos_test_" + randomBytes(8).toString("hex");
    await admin.query("CREATE DATABASE " + name);
    root.pathname = "/" + name;
    const evidence = resolve(".local/test-evidence", name);
    await mkdir(evidence, { recursive: true });
    const reservation = createServer();
    reservation.listen(0, "127.0.0.1");
    await once(reservation, "listening");
    const port = (reservation.address() as AddressInfo).port;
    const env = {
      ...process.env,
      DATABASE_URL: root.href,
      WEB_ORIGIN: `http://127.0.0.1:${port}`,
      API_PORT: String(port),
      HOST: "127.0.0.1",
      PORT: String(port),
      TRUSTED_IP_HEADERS: " X-GCP-Connecting-IP ",
      API_LISTEN: "127.0.0.1",
      S3_BUCKET: "",
      COS_FIREBASE_BUCKET: "",
      EVIDENCE_DIR: evidence,
      BETTER_AUTH_SECRET: randomBytes(48).toString("hex"),
    };
    const db = new Pool({ connectionString: root.href });
    let child: ReturnType<typeof spawn> | undefined;
    t.after(async () => {
      if (reservation.listening) reservation.close();
      if (child && child.exitCode === null) {
        const ended = once(child, "exit");
        child.kill();
        await ended;
      }
      await db.end();
      await admin.query("DROP DATABASE " + name + " WITH (FORCE)");
      await admin.end();
    });
    await runCase(
      "apply migrations twice to a fresh PostgreSQL database",
      async () => {
        for (let i = 0; i < 2; i++)
          execFileSync(
            process.execPath,
            ["--import", "tsx", "apps/api/src/migrate.ts"],
            { env },
          );
        assert.equal(
          (
            await db.query(
              "SELECT count(*) FROM schema_migrations WHERE name < '099'",
            )
          ).rows[0].count,
          "98",
        );
        assert.equal(
          (await db.query("SELECT count(*) FROM schema_migrations")).rows[0]
            .count,
          "102",
        );
      },
    );
    await new Promise<void>((resolve, reject) =>
      reservation.close((error) => (error ? reject(error) : resolve())),
    );
    child = spawn(
      process.execPath,
      ["--import", "tsx", "apps/api/src/main.ts"],
      { env, stdio: "pipe", windowsHide: true },
    );
    let log = "";
    child.stderr!.on("data", (x) => {
      log += x;
    });
    child.stdout!.resume();
    const startupDeadline = Date.now() + 45000;
    let ready = false;
    while (Date.now() < startupDeadline) {
      if (child.exitCode !== null) throw Error(log);
      try {
        if ((await fetch(env.WEB_ORIGIN + "/v1/health")).ok) {
          ready = true;
          break;
        }
      } catch {}
      await delay(100);
    }
    assert.ok(ready, "Test API did not reach its database health check.");
    async function call(
      path: string,
      token = "",
      body?: unknown,
      expected = body === undefined ? 200 : 201,
    ) {
      const res = await fetch(env.WEB_ORIGIN + path, {
        method: body === undefined ? "GET" : "POST",
        headers: {
          Origin: env.WEB_ORIGIN,
          "Content-Type": "application/json",
          Authorization: "Bearer " + token,
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      const text = await res.text();
      assert.equal(res.status, expected, path + " " + text.slice(0, 280));
      return text ? JSON.parse(text) : {};
    }
    async function account(label: string) {
      const email = label + "-" + name + "@example.test";
      const password = randomBytes(24).toString("hex");
      const registration = {
        method: "POST",
        headers: { Origin: env.WEB_ORIGIN, "Content-Type": "application/json" },
        body: JSON.stringify({
          name: label,
          email,
          password,
        }),
      };
      const signup = () =>
        fetch(env.WEB_ORIGIN + "/api/auth/sign-up/email", registration);
      let res = await signup();
      for (let attempt = 0; attempt < 3 && res.status === 429; attempt++) {
        const seconds = Number(
          res.headers.get("retry-after") ?? res.headers.get("x-retry-after"),
        );
        assert.ok(
          seconds > 0 && seconds <= 60,
          "Expected a bounded registration retry interval",
        );
        await res.arrayBuffer();
        await delay(seconds * 1000 + 250);
        res = await signup();
      }
      assert.equal(res.status, 200, await res.clone().text());
      const token = res.headers.get("set-auth-token")!;
      assert.ok(token);
      return { token, email, password, id: (await res.json()).user.id };
    }
    const a = await account("manager"),
      b = await account("engineer"),
      c = await account("other-manager");
    const company = (
      await call("/v1/companies", a.token, { name: "Test construction" })
    ).id;
    const p = (
      await call("/v1/companies/" + company + "/projects", a.token, {
        name: "Site A",
      })
    ).id;
    const base = "/v1/projects/" + p;
    await runCase("Stage 1 cloud publishing", (context) =>
      checkCloudPublishing(context, db, env.WEB_ORIGIN, a.id, a.token, company),
    );
    await runCase("Stage 1 financial and pool regressions", (context) =>
      checkStageOne(context, db, p, a.id),
    );
    let coordinator: Awaited<ReturnType<typeof account>>;
    await runCase(
      "tenant and project isolation, invitations and replay",
      async () => {
        await call("/v1/workspace", "", undefined, 401);
        const foreign = (
          await call("/v1/companies", c.token, { name: "Other tenant" })
        ).id;
        await call(
          "/v1/companies/" + foreign + "/projects",
          a.token,
          { name: "Denied" },
          404,
        );
        await call(base, c.token, undefined, 404);
        assert.equal((await call("/v1/workspace", c.token)).projects.length, 0);
        const { code } = await call(base + "/invitations", a.token, {
          email: b.email,
        });
        await call("/v1/join", c.token, { code }, 404);
        await call("/v1/join", b.token, { code });
        await call("/v1/join", b.token, { code }, 404);
        await call(base + "/invitations", b.token, { email: c.email }, 403);
      },
    );
    await runCase(
      "company portfolio follows current manager grants and approved project facts",
      () => checkPortfolio(call, a, b, c),
    );
    const verifyEscalations = await prepareEscalations(
      call,
      db,
      company,
      a,
      b,
      c,
    );
    await runCase(
      "working calendars preserve historical weeks, localized civil dates, holidays and exceptional workdays",
      async () => {
        const url = base + "/calendars",
          rule = {
            code: "site",
            name: "Site calendar",
            timeZone: "America/New_York",
            expectedRevision: 0,
            workingDays: [1, 2, 3, 4, 5],
            exceptions: [
              { date: "2027-03-14", working: true, reason: "Sunday access" },
              { date: "2027-03-15", working: false, reason: "Site closure" },
            ],
            reason: "Site shift pattern",
            operation: randomUUID(),
          };
        await call(url, c.token, undefined, 404);
        await call(url, b.token, rule, 403);
        await call(url, a.token, { ...rule, timeZone: "Unknown/Zone" }, 400);
        await call(url, a.token, { ...rule, workingDays: [1, 1] }, 400);
        await call(
          url,
          a.token,
          { ...rule, exceptions: [rule.exceptions[0], rule.exceptions[0]] },
          400,
        );
        const [first, retry] = await Promise.all([
          call(url, a.token, rule),
          call(url, a.token, {
            ...rule,
            workingDays: [5, 4, 3, 2, 1],
            exceptions: [...rule.exceptions].reverse(),
          }),
        ]);
        assert.deepEqual(first, retry);
        assert.equal(first.code, "SITE");
        assert.equal(first.revision, 1);
        await call(url, a.token, { ...rule, reason: "Changed retry" }, 409);
        const preview = (revision: number) =>
          url +
          "/SITE/days?revision=" +
          revision +
          "&from=2027-03-12&to=2027-03-15";
        const days = await call(preview(1), b.token);
        assert.equal(days.workingDays, 2);
        assert.deepEqual(
          days.days.map((r: { working: boolean }) => r.working),
          [true, false, true, false],
        );
        assert.equal(days.days[3].exception_reason, "Site closure");
        await call(
          url + "/SITE/days?revision=1&from=2027-01-01&to=2028-02-01",
          b.token,
          undefined,
          400,
        );
        await call(preview(3), a.token, undefined, 404);
        await call(preview(1), c.token, undefined, 404);
        const leap = await call(
          url + "/SITE/days?revision=1&from=2028-02-28&to=2028-03-01",
          b.token,
        );
        assert.deepEqual(
          leap.days.map((r: { day: string }) => r.day),
          ["2028-02-28", "2028-02-29", "2028-03-01"],
        );
        const change = {
          ...rule,
          operation: randomUUID(),
          expectedRevision: 1,
          exceptions: [],
          workingDays: [1, 2, 3, 4, 5, 6],
          reason: "Enable Saturday",
        };
        await call(url, a.token, change);
        await call(url, a.token, { ...change, operation: randomUUID() }, 409);
        assert.equal((await call(preview(2), b.token)).workingDays, 3);
        assert.deepEqual(await call(preview(1), b.token), days);
        const book = await call(url, b.token);
        assert.equal(book.manager, false);
        assert.equal(book.calendars.length, 2);
        assert.equal(book.calendars[1].time_zone, "America/New_York");
        assert.match(book.calendars[0].local_today, /^\d{4}-\d{2}-\d{2}$/);
        await assert.rejects(
          db.query(
            "UPDATE project_calendars SET name='altered' WHERE project_id=$1",
            [p],
          ),
        );
        assert.equal(
          (await call(base + "/export", a.token)).project_calendars.length,
          2,
        );
      },
    );
    await runCase(
      "material register preserves stock units, project isolation and historical revisions",
      async () => {
        const path = base + "/materials";
        const material = {
          code: "cem-53",
          unit: "bag",
          name: "Cement",
          category: "Binders",
          specification: "50 kg bag",
          active: true,
          operation: randomUUID(),
          expectedRevision: 0,
        };
        await call(path, b.token, material, 403);
        await call(path, c.token, undefined, 404);
        const [one, retry] = await Promise.all([
          call(path, a.token, material),
          call(path, a.token, material),
        ]);
        assert.deepEqual(one, retry);
        await call(path, a.token, { ...material, unit: "kg" }, 409);
        await call(
          path,
          a.token,
          { ...material, operation: randomUUID() },
          409,
        );
        const update = {
          ...material,
          material: one.id,
          expectedRevision: 1,
          operation: randomUUID(),
          active: false,
          name: "53-grade cement",
        };
        await call(path, a.token, { ...update, unit: "kg" }, 409);
        await call(path, a.token, { ...update, code: "OTHER" }, 409);
        await call(path, a.token, update);
        await call(
          path,
          a.token,
          { ...update, active: true, operation: randomUUID() },
          409,
        );
        assert.deepEqual(await call(path + "?active=true", b.token), []);
        const history = await call(path + "/" + one.id + "/history", b.token);
        assert.deepEqual(
          history.map(
            (r: {
              revision: number;
              code: string;
              unit: string;
              active: boolean;
            }) => [r.revision, r.code, r.unit, r.active],
          ),
          [
            [2, "CEM-53", "bag", false],
            [1, "CEM-53", "bag", true],
          ],
        );
        const other = (
          await call("/v1/companies/" + company + "/projects", a.token, {
            name: "Separate material register",
          })
        ).id;
        const foreign = "/v1/projects/" + other + "/materials";
        await call(
          foreign + "/" + one.id + "/history",
          a.token,
          undefined,
          404,
        );
        const separate = await call(foreign, a.token, {
          ...material,
          unit: "kg",
        });
        assert.notEqual(separate.id, one.id);
        await call(path, a.token, {
          ...update,
          expectedRevision: 2,
          active: true,
          operation: randomUUID(),
        });
        assert.equal(
          (await call(path + "?active=true", b.token))[0].revision,
          3,
        );
        assert.equal(
          (await call(base + "/export", a.token)).material_revisions.length,
          3,
        );
        await assert.rejects(
          db.query("UPDATE materials SET unit='kg' WHERE id=$1", [one.id]),
          /Immutable/,
        );
        await assert.rejects(
          db.query("DELETE FROM material_revisions WHERE material_id=$1", [
            one.id,
          ]),
          /Immutable/,
        );
      },
    );
    await runCase(
      "field requisitions freeze multiple material revisions and require independent live review",
      async () => {
        const root = base + "/requisitions",
          materials = base + "/materials";
        const make = (code: string) => ({
          code,
          name: code,
          unit: "each",
          category: "Fixings",
          specification: "Type A",
          expectedRevision: 0,
          operation: randomUUID(),
          active: true,
        });
        const bolt = make("BOLT"),
          nut = make("NUT"),
          first = await call(materials, a.token, bolt),
          second = await call(materials, a.token, nut);
        const pack = await call(base + "/dimensions/packages", a.token, {
          name: "Request package",
        });
        const body = {
          operation: randomUUID(),
          package: pack.id,
          requiredBy: "2027-02-12",
          purpose: "Anchor installation",
          lines: [
            { material: first.id, revision: 1, quantity: "5.125" },
            { material: second.id, revision: 1, quantity: "7" },
          ],
        };
        await call(root, c.token, undefined, 404);
        await call(root, b.token, { ...body, package: randomUUID() }, 400);
        await call(
          root,
          b.token,
          { ...body, lines: [body.lines[0], body.lines[0]] },
          400,
        );
        await call(
          root,
          b.token,
          {
            ...body,
            lines: [
              body.lines[0],
              { ...body.lines[1], material: randomUUID() },
            ],
          },
          409,
        );
        await call(
          root,
          b.token,
          { ...body, lines: [{ ...body.lines[0], quantity: "0.000" }] },
          400,
        );
        assert.equal((await call(root, b.token)).records.length, 0);
        const [one, retry] = await Promise.all([
          call(root, b.token, body),
          call(root, b.token, body),
        ]);
        assert.deepEqual(one, retry);
        await call(root, b.token, { ...body, purpose: "Changed" }, 409);
        const managerOwn = await call(root, a.token, {
          ...body,
          operation: randomUUID(),
        });
        const approve = {
          decision: "approved",
          reason: "Checked package requirements",
        };
        const review = (id: string) => root + "/" + id + "/review";
        await call(review(managerOwn.id), a.token, approve, 403);
        await call(review(one.id), b.token, approve, 403);
        assert.equal((await call(root, b.token)).records.length, 1);
        await call(materials, a.token, {
          ...bolt,
          material: first.id,
          expectedRevision: 1,
          operation: randomUUID(),
          specification: "Type B",
        });
        await call(review(one.id), a.token, approve, 409);
        await call(root, b.token, { ...body, operation: randomUUID() }, 409);
        await call(
          review(one.id),
          a.token,
          { decision: "returned", reason: "" },
          400,
        );
        await call(review(one.id), a.token, {
          decision: "returned",
          reason: "Check updated bolt specification",
        });
        const revised = {
          ...body,
          replaces: one.id,
          operation: randomUUID(),
          lines: [{ ...body.lines[0], revision: 2 }, body.lines[1]],
        };
        await call(root, a.token, { ...revised, operation: randomUUID() }, 404);
        const result = await call(root, b.token, revised);
        assert.equal(result.number, one.number);
        assert.equal(result.revision, 2);
        await call(root, b.token, { ...revised, operation: randomUUID() }, 409);
        await Promise.all([
          call(review(result.id), a.token, approve),
          call(review(result.id), a.token, approve),
        ]);
        await call(
          review(result.id),
          a.token,
          { decision: "returned", reason: "Change" },
          409,
        );
        await call(materials, a.token, {
          ...bolt,
          material: first.id,
          expectedRevision: 2,
          operation: randomUUID(),
          active: false,
        });
        const history = (await call(root, b.token)).records;
        assert.equal(history.length, 2);
        assert.equal(history[0].status, "approved");
        assert.equal(history[1].replaced, true);
        assert.deepEqual(
          history.map(
            (r: { lines: { specification: string; quantity: string }[] }) => [
              r.lines[0].specification,
              r.lines[0].quantity,
            ],
          ),
          [
            ["Type B", "5.125"],
            ["Type A", "5.125"],
          ],
        );
        await assert.rejects(
          db.query(
            "UPDATE requisition_lines SET quantity=10 WHERE requisition_id=$1",
            [result.id],
          ),
          /Immutable/,
        );
        await assert.rejects(
          db.query(
            "INSERT INTO requisition_lines(project_id,requisition_id,material_id,material_revision,quantity) VALUES($1,$2,$3,1,2)",
            [p, result.id, first.id],
          ),
          /immutable/i,
        );
        const exported = await call(base + "/export", a.token);
        assert.equal(exported.requisition_lines.length, 6);
        assert.equal(exported.requisition_reviews.length, 2);
      },
    );
    for (const directory of ["contractor", "supplier"] as const)
      await runCase(
        directory +
          " directory revisions, project scope and concurrent retries",
        async () => {
          const path = base + "/" + directory + "s";
          const first = {
            operation: randomUUID(),
            expectedRevision: 0,
            code: "cw-01",
            name: "North Civil",
            trade: "Concrete",
            contact_email: "dispatch@example.test",
            active: true,
          };
          await call(path, b.token, first, 403);
          await call(path, c.token, undefined, 404);
          await call(
            path,
            a.token,
            { ...first, contact_email: "invalid" },
            400,
          );
          const [created, replay] = await Promise.all([
            call(path, a.token, first),
            call(path, a.token, first),
          ]);
          assert.deepEqual(created, replay);
          await call(path, a.token, { ...first, name: "Changed" }, 409);
          await call(path, a.token, { ...first, operation: randomUUID() }, 409);
          const second = {
            ...first,
            operation: randomUUID(),
            expectedRevision: 1,
            name: "North Civil Works",
            active: false,
          };
          await call(path, a.token, second);
          const rows = await call(path, a.token);
          assert.deepEqual(
            rows.map((r: { code: string; name: string; active: boolean }) => [
              r.code,
              r.name,
              r.active,
            ]),
            [["CW-01", "North Civil Works", false]],
          );
          const history = path + "/" + created.id + "/history";
          const versions = await call(history, a.token);
          assert.deepEqual(
            versions.map((r: { revision: number; name: string }) => [
              r.revision,
              r.name,
            ]),
            [
              [2, second.name],
              [1, first.name],
            ],
          );
          await call(history, b.token, undefined, 403);
          await call(history, c.token, undefined, 404);
          assert.equal(
            (await call(base + "/export", a.token))[directory + "_revisions"]
              .length,
            2,
          );
          await assert.rejects(
            db.query(
              `UPDATE ${directory}_revisions SET trade='Other' WHERE ${directory}_id=$1`,
              [created.id],
            ),
          );
          assert.equal(
            (
              await db.query(
                `SELECT count(*) FROM audit WHERE project_id=$1 AND action='${directory}.recorded'`,
                [p],
              )
            ).rows[0].count,
            "2",
          );
        },
      );
    await runCase(
      "issued quotation freezes approved demand and the selected recipient revisions",
      async (enquiryTests) => {
        const root = base + "/rfqs",
          suppliers = base + "/suppliers",
          materialPath = base + "/materials";
        const material = {
          code: "RF-BAR",
          name: "Starter bar",
          category: "Steel",
          specification: "T12 bar",
          unit: "ea",
          operation: randomUUID(),
          expectedRevision: 0,
          active: true,
        };
        const m = await call(materialPath, a.token, material);
        const pack = await call(base + "/dimensions/packages", a.token, {
          name: "RFQ base slab",
        });
        const mr = await call(base + "/requisitions", b.token, {
          operation: randomUUID(),
          package: pack.id,
          requiredBy: "2099-01-31",
          purpose: "Base slab bars",
          lines: [{ material: m.id, revision: 1, quantity: "12.345" }],
        });
        const profile = {
          code: "R-S1",
          name: "Steel Supply",
          trade: "Steel",
          contact_email: "first@example.test",
          active: true,
          expectedRevision: 0,
          operation: randomUUID(),
        };
        const one = await call(suppliers, a.token, profile),
          two = await call(suppliers, a.token, {
            ...profile,
            code: "R-S2",
            name: "Mill supply",
            operation: randomUUID(),
          });
        const payload = {
          operation: randomUUID(),
          requisition: mr.id,
          closingDate: "2099-01-01",
          instructions: "Include delivery and bar certificates.",
          recipients: [
            { supplier: one.id, revision: 1 },
            { supplier: two.id, revision: 1 },
          ],
        };
        await call(root, c.token, undefined, 404);
        await call(root, b.token, payload, 403);
        await call(root, a.token, payload, 409);
        await call(base + "/requisitions/" + mr.id + "/review", a.token, {
          decision: "approved",
          reason: "Checked schedule",
        });
        await call(
          root,
          a.token,
          { ...payload, closingDate: "2000-01-01" },
          409,
        );
        await call(
          root,
          a.token,
          {
            ...payload,
            recipients: [payload.recipients[0], payload.recipients[0]],
          },
          400,
        );
        await call(
          root,
          a.token,
          {
            ...payload,
            recipients: [
              payload.recipients[0],
              { supplier: randomUUID(), revision: 1 },
            ],
          },
          409,
        );
        assert.equal((await call(root, a.token)).issued.length, 0);
        const [issued, replay] = await Promise.all([
          call(root, a.token, payload),
          call(root, a.token, {
            ...payload,
            recipients: [...payload.recipients].reverse(),
          }),
        ]);
        assert.deepEqual(issued, replay);
        await call(
          root,
          a.token,
          { ...payload, instructions: "Different" },
          409,
        );
        await call(suppliers, a.token, {
          ...profile,
          operation: randomUUID(),
          expectedRevision: 1,
          active: false,
          contact_email: "new@example.test",
        });
        await call(root, a.token, { ...payload, operation: randomUUID() }, 409);
        await call(materialPath, a.token, {
          ...material,
          material: m.id,
          operation: randomUUID(),
          expectedRevision: 1,
          specification: "T16 bar",
        });
        await call(
          root,
          a.token,
          {
            ...payload,
            operation: randomUUID(),
            recipients: [payload.recipients[1]],
          },
          409,
        );
        const register = await call(root, a.token);
        assert.equal(
          register.demand.some((v: { id: string }) => v.id === mr.id),
          false,
        );
        const saved = register.issued[0];
        assert.equal(saved.lines[0].specification, "T12 bar");
        assert.equal(saved.lines[0].quantity, "12.345");
        assert.equal(saved.recipients.length, 2);
        assert.equal(saved.recipients[0].contact, "first@example.test");
        assert.equal(saved.recipients[0].revision, 1);
        assert.deepEqual(await call(root, a.token, payload), issued);
        await assert.rejects(
          db.query("DELETE FROM quotation_requests WHERE id=$1", [issued.id]),
        );
        await assert.rejects(
          db.query(
            "INSERT INTO quotation_recipients(project_id,enquiry_id,supplier_id,supplier_revision) VALUES($1,$2,$3,2)",
            [p, issued.id, one.id],
          ),
          /sealed/,
        );
        const exportData = await call(base + "/export", a.token);
        assert.equal(exportData.quotation_requests.length, 1);
        assert.equal(exportData.quotation_recipients.length, 2);
        await enquiryTests.test(
          "supplier offers protect evidence, compute comparable quantities and retain response history",
          async () => {
            const path = root + "/" + issued.id + "/offers",
              docs = base + "/documents";
            const stamp = new Date().toISOString().slice(0, 10);
            const publicDoc = await call(docs, a.token, {
              name: "Supplier evidence",
              image: imageFixture("png", 85),
              expectedRevision: 0,
            });
            const source = await call(docs, a.token, {
              name: "Supplier evidence",
              audience: "procurement",
              image: imageFixture("png", 86),
              expectedRevision: 0,
            });
            assert.notEqual(source.id, publicDoc.id);
            const fieldDocs = await call(docs, b.token);
            assert.ok(
              fieldDocs.some((d: { id: string }) => d.id === publicDoc.id),
            );
            assert.ok(
              !fieldDocs.some((d: { id: string }) => d.id === source.id),
            );
            await call(docs + "/" + source.id + "/1", b.token, undefined, 404);
            await call(path, c.token, undefined, 404);
            await call(path, b.token, undefined, 403);
            const payload = {
              supplier: one.id,
              operation: randomUUID(),
              expectedRevision: 0,
              reference: "BARS/15",
              currency: "INR",
              receivedOn: stamp,
              validUntil: "2099-02-01",
              terms: "Delivery in seven days; thirty days credit",
              document: source.id,
              documentRevision: 1,
              freight: "1.11",
              tax: "0.25",
              lines: [{ material: m.id, quantity: "4.125", rate: "2.1250" }],
            };
            await call(path, b.token, payload, 403);
            await call(
              path,
              a.token,
              { ...payload, supplier: randomUUID() },
              409,
            );
            await call(
              path,
              a.token,
              { ...payload, document: publicDoc.id },
              400,
            );
            await call(path, a.token, { ...payload, documentRevision: 7 }, 400);
            await call(
              path,
              a.token,
              { ...payload, validUntil: "2000-01-01" },
              400,
            );
            await call(
              path,
              a.token,
              {
                ...payload,
                lines: [{ ...payload.lines[0], quantity: "12.346" }],
              },
              400,
            );
            assert.equal((await call(path, a.token)).offers.length, 0);
            const [created, again] = await Promise.all([
              call(path, a.token, payload),
              call(path, a.token, payload),
            ]);
            assert.deepEqual(created, again);
            await call(path, a.token, { ...payload, freight: "1.12" }, 409);
            await call(
              path,
              a.token,
              { ...payload, operation: randomUUID() },
              409,
            );
            await call(path, a.token, {
              ...payload,
              supplier: two.id,
              operation: randomUUID(),
              reference: "EU/2",
              currency: "EUR",
            });
            const revised = await call(path, a.token, {
              ...payload,
              expectedRevision: 1,
              operation: randomUUID(),
              lines: [{ material: m.id, quantity: "12.345", rate: "2.3200" }],
            });
            assert.equal(revised.revision, 2);
            await call(docs, a.token, {
              name: "Supplier evidence",
              audience: "procurement",
              image: imageFixture("png", 87),
              expectedRevision: 1,
            });
            const list = (await call(path, a.token)).offers,
              history = list.filter(
                (o: { supplier_id: string }) => o.supplier_id === one.id,
              );
            assert.equal(list.length, 3);
            assert.equal(history[0].reference, "BARS/15");
            assert.equal(history[0].subtotal, "28.64");
            assert.equal(history[0].total, "30.00");
            assert.equal(history[0].complete, true);
            assert.equal(history[0].document_revision, 1);
            assert.equal(history[1].subtotal, "8.77");
            assert.equal(history[1].total, "10.13");
            assert.equal(history[1].complete, false);
            assert.equal(
              list.find(
                (o: { supplier_id: string }) => o.supplier_id === two.id,
              ).currency,
              "EUR",
            );
            const bytes = await fetch(
              env.WEB_ORIGIN + docs + "/" + source.id + "/1",
              { headers: { Authorization: "Bearer " + a.token } },
            );
            assert.equal(
              Buffer.from(await bytes.arrayBuffer()).toString("base64"),
              imageFixture("png", 86),
            );
            await assert.rejects(
              db.query("UPDATE supplier_offers SET tax=0 WHERE id=$1", [
                revised.id,
              ]),
            );
            await assert.rejects(
              db.query(
                "INSERT INTO supplier_offer_lines(project_id,offer_id,material_id,quantity,rate) VALUES($1,$2,$3,1,0)",
                [p, revised.id, m.id],
              ),
              /immutable/,
            );
            const snapshot = await call(base + "/export", a.token);
            assert.equal(snapshot.supplier_offers.length, 3);
            assert.equal(snapshot.supplier_offer_lines.length, 3);
            assert.equal(
              snapshot.audit.filter(
                (v: { action: string }) =>
                  v.action === "supplier.offer.recorded",
              ).length,
              3,
            );
          },
        );
        assert.equal(
          exportData.audit.filter(
            (v: { action: string }) => v.action === "rfq.issued",
          ).length,
          1,
        );
      },
    );
    await runCase(
      "purchase authority, immutable terms and remaining demand survive concurrent order review",
      async (orderTests) => {
        const project = (
          await call("/v1/companies/" + company + "/projects", a.token, {
            name: "Purchasing controls",
          })
        ).id;
        const site = "/v1/projects/" + project,
          orders = site + "/purchase-orders";
        const invite = async (role: string) => {
          const i = await call(site + "/invitations", a.token, {
            email: b.email,
            role,
          });
          await call("/v1/join", b.token, { code: i.code });
        };
        await invite("engineer");
        const material = await call(site + "/materials", a.token, {
          operation: randomUUID(),
          expectedRevision: 0,
          code: "CLAY",
          name: "Facing brick",
          unit: "each",
          category: "Masonry",
          specification: "Red",
          active: true,
        });
        const pack = await call(site + "/dimensions/packages", a.token, {
          name: "Boundary",
        });
        const demand = await call(site + "/requisitions", b.token, {
          operation: randomUUID(),
          package: pack.id,
          requiredBy: "2099-05-12",
          purpose: "Boundary wall",
          lines: [{ material: material.id, revision: 1, quantity: "10" }],
        });
        await call(site + "/requisitions/" + demand.id + "/review", a.token, {
          decision: "approved",
          reason: "Checked boundary wall",
        });
        const supplier = await call(site + "/suppliers", a.token, {
          operation: randomUUID(),
          expectedRevision: 0,
          code: "S1",
          name: "Brick supplier",
          trade: "Masonry",
          active: true,
        });
        const doc = await call(site + "/documents", a.token, {
          audience: "procurement",
          name: "Quotation 1",
          expectedRevision: 0,
          image: imageFixture("png", 80),
        });
        const makeQuote = async (ref: string, qty: string) => {
          const rfq = await call(site + "/rfqs", a.token, {
            operation: randomUUID(),
            requisition: demand.id,
            closingDate: "2099-01-01",
            instructions: "Quote brick supply",
            recipients: [{ supplier: supplier.id, revision: 1 }],
          });
          const path = site + "/rfqs/" + rfq.id + "/offers",
            body = {
              operation: randomUUID(),
              expectedRevision: 0,
              supplier: supplier.id,
              reference: ref,
              currency: "INR",
              receivedOn: new Date().toISOString().slice(0, 10),
              validUntil: "2099-01-30",
              freight: "3.10",
              tax: "2.25",
              terms: "Deliver at gate",
              document: doc.id,
              documentRevision: 1,
              lines: [{ material: material.id, quantity: qty, rate: "2.1250" }],
            };
          return { offer: (await call(path, a.token, body)).id, path, body };
        };
        const quote = await makeQuote("A", "7"),
          competing = await makeQuote("B", "8"),
          remaining = await makeQuote("C", "2"),
          stale = await makeQuote("D", "1");
        const draft = (offer: string) => ({
          operation: randomUUID(),
          offer,
          deliveryOn: "2099-02-01",
          destination: "North gate",
          basis: "Price and delivery reviewed",
        });
        const issue = {
            decision: "issued",
            reason: "Confirmed delivery and quoted terms",
          },
          approve = (id: string) => orders + "/" + id + "/review";
        const first = draft(quote.offer);
        await call(orders, c.token, undefined, 404);
        await call(orders, b.token, first, 403);
        const [one, again] = await Promise.all([
          call(orders, a.token, first),
          call(orders, a.token, first),
        ]);
        assert.deepEqual(one, again);
        await call(orders, a.token, { ...first, destination: "Changed" }, 409);
        const two = await call(orders, a.token, draft(competing.offer));
        const old = await call(orders, a.token, draft(stale.offer));
        await call(stale.path, a.token, {
          ...stale.body,
          operation: randomUUID(),
          expectedRevision: 1,
        });
        assert.equal((await call(orders, a.token)).commitments.length, 0);
        const budgetUrl = site + "/budgets";
        const beforeIssue = (await call(budgetUrl, a.token)).commitments;
        assert.ok(
          beforeIssue.every((group: { orders: { kind: string }[] }) =>
            group.orders.every((order) => order.kind !== "purchase_order"),
          ),
        );
        await call(approve(one.id), a.token, issue, 403);
        await invite("manager");
        await call(approve(one.id), b.token, issue, 403);
        const policy = {
          operation: randomUUID(),
          expectedRevision: 0,
          currency: "INR",
          ceiling: "5.00",
          reason: "Initial authority",
        };
        await call(orders + "/limits", b.token, policy, 403);
        const lim = await call(orders + "/limits", a.token, policy);
        assert.deepEqual(await call(orders + "/limits", a.token, policy), lim);
        await call(approve(one.id), b.token, issue, 403);
        await call(orders + "/limits", a.token, {
          ...policy,
          operation: randomUUID(),
          expectedRevision: 1,
          ceiling: "30.00",
          reason: "Reviewed per order cap",
        });
        await call(approve(old.id), b.token, issue, 409);
        await call(approve(old.id), b.token, {
          decision: "returned",
          reason: "Supplier revised terms",
        });
        const result = await Promise.all(
          [one, two].map((o) =>
            fetch(env.WEB_ORIGIN + approve(o.id), {
              method: "POST",
              headers: {
                Origin: env.WEB_ORIGIN,
                Authorization: "Bearer " + b.token,
                "Content-Type": "application/json",
              },
              body: JSON.stringify(issue),
            }),
          ),
        );
        assert.deepEqual(result.map((r) => r.status).sort(), [201, 409]);
        const winner = result[0].status === 201 ? one : two,
          loser = winner === one ? two : one;
        await call(approve(winner.id), b.token, issue);
        await call(
          approve(winner.id),
          b.token,
          { ...issue, reason: "Changed" },
          409,
        );
        await call(approve(loser.id), b.token, {
          decision: "returned",
          reason: "Remaining demand is too low",
        });
        const last = await call(orders, a.token, draft(remaining.offer));
        const summary = (await call(budgetUrl, a.token)).commitments;
        const inr = summary.find(
          (group: { currency: string }) => group.currency === "INR",
        );
        assert.ok(inr);
        assert.equal(inr.budget, null);
        assert.equal(inr.balance, null);
        const issuedPurchase = inr.orders.filter(
          (order: { kind: string }) => order.kind === "purchase_order",
        );
        assert.equal(issuedPurchase.length, 1);
        assert.equal(issuedPurchase[0].id, winner.id);
        const original = (await call(orders, a.token)).orders.find(
          (order: { id: string }) => order.id === winner.id,
        );
        assert.equal(issuedPurchase[0].amount, original.total);
        assert.equal(issuedPurchase[0].counterparty, original.supplier);
        await orderTests.test(
          "dated purchase records distinguish overdue, on-time and late accepted quantities",
          async () => {
            const client = await db.connect();
            try {
              await client.query("BEGIN");
              // Model an earlier issue and arrival in disposable history. The live review below uses the API.
              await client.query(
                `INSERT INTO purchase_order_decisions(project_id,order_id,author,reviewer,decision,reason,limit_id,reviewed_at)
             SELECT $1,$2,$3,$4,'issued','Earlier issue for delivery history',id,now()-interval '7 days' FROM purchase_approval_limits
             WHERE project_id=$1 AND currency='INR' ORDER BY revision DESC LIMIT 1`,
                [project, last.id, a.id, b.id],
              );
              await client.query(
                `INSERT INTO warehouse_revisions(project_id,code,revision,name,location,active,actor,operation,fingerprint)
              VALUES($1,'HIST',1,'Historic gate','Site',true,$2,gen_random_uuid(),'fixture')`,
                [project, a.id],
              );
              await client.query(
                `INSERT INTO delivery_schedules(project_id,order_id,material_id,revision,tranches,reason,actor,operation,fingerprint)
             VALUES($1,$2,$3,1,jsonb_build_array(jsonb_build_object('due',(now() AT TIME ZONE 'UTC')::date-3,'quantity','1.000'),jsonb_build_object('due',(now() AT TIME ZONE 'UTC')::date-2,'quantity','1.000')),'Staged delivery',$4,gen_random_uuid(),'fixture')`,
                [project, last.id, material.id, a.id],
              );
              for (const [number, days, accepted, rejected] of [
                [1, 4, "0.400", "0.100"],
                [2, 1, "1.100", "0.200"],
              ] as const) {
                const id = randomUUID();
                await client.query(
                  "INSERT INTO goods_receipt_lines(project_id,receipt_id,material_id,batch,accepted,rejected,reason) VALUES($1,$2,$3,'TEST',$4,$5,'Damaged')",
                  [project, id, material.id, accepted, rejected],
                );
                await client.query(
                  `INSERT INTO goods_receipts(id,project_id,number,order_id,reference,warehouse_code,warehouse_revision,delivery_on,actor,operation,fingerprint)
               VALUES($1,$2,$3,$4,$5,'HIST',1,(now() AT TIME ZONE 'UTC')::date-$6::int,$7,gen_random_uuid(),'fixture')`,
                  [id, project, number, last.id, "HIST-" + number, days, a.id],
                );
              }
              const result = await client.query(
                "SELECT status,accepted_by_due,late_accepted,outstanding FROM purchase_delivery_schedule_status WHERE project_id=$1 AND order_id=$2 ORDER BY due",
                [project, last.id],
              );
              assert.deepEqual(result.rows, [
                {
                  status: "fulfilled",
                  accepted_by_due: "0.400",
                  late_accepted: "0.600",
                  outstanding: "0.000",
                },
                {
                  status: "overdue",
                  accepted_by_due: "0.000",
                  late_accepted: "0.500",
                  outstanding: "0.500",
                },
              ]);
              const counts = async () => {
                const portfolio = await companyPortfolio(client, company, a.id);
                const row = portfolio.find((r) => r.id === project);
                assert.ok(row);
                return [row.overdue_lines, row.completed_late_lines];
              };
              assert.deepEqual(await counts(), [1, 0]);
              await client.query(
                `INSERT INTO warehouse_reorder_levels(id,project_id,warehouse_code,warehouse_revision,material_id,revision,minimum,target,enabled,reason,actor,operation,fingerprint)
                VALUES(gen_random_uuid(),$1,'HIST',1,$2,1,1.500,5,true,'Delivery buffer',$3,gen_random_uuid(),'fixture')`,
                [project, material.id, a.id],
              );
              const brief = await materialRiskBrief(client, project);
              assert.equal(brief.findings.length, 1);
              const [finding] = brief.findings;
              assert.equal(finding.signal, "overdue_supply");
              assert.equal(finding.material_id, material.id);
              assert.deepEqual(
                [finding.warehouses[0].on_hand, finding.warehouses[0].minimum],
                ["1.500", "1.500"],
              );
              const overdue = finding.deliveries.find(
                (d: { order_id: string }) => d.order_id === last.id,
              );
              assert.deepEqual(
                [overdue.status, overdue.outstanding, overdue.revision],
                ["overdue", "0.500", 1],
              );
              await client.query("SAVEPOINT revised_delivery");
              await client.query(
                `INSERT INTO delivery_schedules(project_id,order_id,material_id,revision,tranches,reason,actor,operation,fingerprint)
                VALUES($1,$2,$3,2,jsonb_build_array(jsonb_build_object('due',(now() AT TIME ZONE 'UTC')::date+1,'quantity','2.000')),'Supplier revised the delivery date',$4,gen_random_uuid(),'fixture')`,
                [project, last.id, material.id, a.id],
              );
              const [rescheduled] = (await materialRiskBrief(client, project))
                .findings;
              assert.equal(rescheduled.signal, "scheduled_supply");
              const outstanding = rescheduled.deliveries.find(
                (d: { order_id: string }) => d.order_id === last.id,
              );
              assert.deepEqual(
                [
                  outstanding.status,
                  outstanding.outstanding,
                  outstanding.revision,
                ],
                ["upcoming", "0.500", 2],
              );
              await client.query("ROLLBACK TO SAVEPOINT revised_delivery");
              const completion = randomUUID();
              await client.query(
                "INSERT INTO goods_receipt_lines(project_id,receipt_id,material_id,batch,accepted,rejected,reason) VALUES($1,$2,$3,'TEST',0.500,0,'')",
                [project, completion, material.id],
              );
              await client.query(
                `INSERT INTO goods_receipts(id,project_id,number,order_id,reference,warehouse_code,warehouse_revision,delivery_on,actor,operation,fingerprint)
                VALUES($1,$2,3,$3,'HIST-FINAL','HIST',1,(now() AT TIME ZONE 'UTC')::date,$4,gen_random_uuid(),'fixture')`,
                [completion, project, last.id, a.id],
              );
              assert.deepEqual(await counts(), [0, 1]);
              assert.deepEqual(
                (await materialRiskBrief(client, project)).findings,
                [],
              );
            } finally {
              await client.query("ROLLBACK");
              client.release();
            }
          },
        );
        await call(approve(last.id), b.token, issue);
        const snapshot = await call(orders, a.token);
        assert.equal(snapshot.commitments.length, 1);
        assert.equal(snapshot.commitments[0].currency, "INR");
        assert.equal(
          snapshot.commitments[0].amount,
          winner === one ? "29.83" : "31.95",
        );
        const record = snapshot.orders.find(
          (o: { id: string }) => o.id === winner.id,
        );
        assert.equal(record.approval_ceiling, "30.00");
        assert.equal(record.status, "issued");
        assert.equal(record.limit_revision, 2);
        assert.equal(record.lines[0].rate, "2.1250");
        assert.deepEqual(
          snapshot.offers
            .map((o: { offer: string }) => o.offer)
            .includes(quote.offer),
          false,
        );
        await call(orders, a.token, draft(quote.offer), 409);
        await call(orders, a.token, first);
        await assert.rejects(
          db.query(
            "UPDATE purchase_orders SET destination='Revised' WHERE id=$1",
            [winner.id],
          ),
        );
        const x = await call(site + "/export", a.token);
        assert.equal(x.purchase_orders.length, 4);
        assert.equal(x.purchase_order_decisions.length, 4);
        assert.equal(x.purchase_approval_limits.length, 2);
        assert.equal(
          x.audit.filter(
            (r: { action: string }) => r.action === "purchase.issued",
          ).length,
          2,
        );
        await orderTests.test(
          "warehouse receipts preserve lot balances, rejection history and outstanding deliveries",
          async (receiptTests) => {
            const path = site + "/receiving",
              wh = path + "/warehouses",
              date = new Date().toISOString().slice(0, 10);
            await call(path, c.token, undefined, 404);
            const invitation = await call(site + "/invitations", a.token, {
              email: c.email,
              role: "engineer",
            });
            await call(site + "/material-tests", c.token, undefined, 404);
            await call("/v1/join", c.token, { code: invitation.code });
            const warehouse = {
              operation: randomUUID(),
              code: "GATE",
              expectedRevision: 0,
              name: "Main store",
              location: "North gate",
              active: true,
            };
            await call(wh, c.token, warehouse, 403);
            const [w, wRetry] = await Promise.all([
              call(wh, a.token, warehouse),
              call(wh, a.token, warehouse),
            ]);
            assert.deepEqual(w, wRetry);
            const reg = await call(path, c.token);
            assert.equal(reg.manager, false);
            assert.equal(reg.orders.length, 2);
            assert.ok(!JSON.stringify(reg).includes("ceiling"));
            assert.ok(!JSON.stringify(reg).includes("2.1250"));
            const body = {
              operation: randomUUID(),
              reference: "DN 10",
              deliveryOn: date,
              warehouse: "GATE",
              warehouseRevision: 1,
              order: last.id,
              lines: [
                {
                  material: material.id,
                  batch: "a",
                  accepted: "0.500",
                  rejected: "0.200",
                  reason: "Broken",
                },
                {
                  material: material.id,
                  batch: "b",
                  accepted: "0.250",
                  rejected: "0",
                  reason: "",
                },
              ],
            };
            await call(path, c.token, { ...body, order: loser.id }, 409);
            await call(
              path,
              c.token,
              { ...body, deliveryOn: "2000-01-01" },
              409,
            );
            await call(
              path,
              c.token,
              { ...body, lines: [{ ...body.lines[0], reason: "" }] },
              400,
            );
            await call(
              path,
              c.token,
              {
                ...body,
                lines: [body.lines[0], { ...body.lines[1], batch: "A" }],
              },
              400,
            );
            await call(
              path,
              c.token,
              {
                ...body,
                lines: [{ ...body.lines[0], accepted: "1.700" }, body.lines[1]],
              },
              409,
            );
            const [first, retry] = await Promise.all([
              call(path, c.token, body),
              call(path, c.token, {
                ...body,
                lines: [...body.lines].reverse(),
              }),
            ]);
            assert.deepEqual(first, retry);
            await call(path, c.token, { ...body, reference: "different" }, 409);
            const dated = site + "/delivery-schedules";
            assert.equal((await call(dated, c.token)).receipts, undefined);
            const sources = (
              await call(dated + "?includeReceipts=true", c.token)
            ).receipts;
            assert.equal(sources.length, 2);
            assert.ok(
              sources.every(
                (r: { order_id: string; id: string; reference: string }) =>
                  r.id === first.id &&
                  r.order_id === last.id &&
                  r.reference === body.reference,
              ),
            );
            const wrongProject = await call(
              base + "/delivery-schedules?includeReceipts=true",
              a.token,
            );
            assert.equal(
              wrongProject.receipts.some(
                (r: { id: string }) => r.id === first.id,
              ),
              false,
            );
            await receiptTests.test(
              "material tests pin a delivered specification, preserve failed lab results and require independent review",
              async () => {
                const url = site + "/material-tests",
                  register = await call(url, c.token);
                const lot = register.lots.find(
                  (l: { receipt_id: string; batch: string }) =>
                    l.receipt_id === first.id && l.batch === "A",
                );
                assert.ok(lot);
                const sample = {
                  receipt: first.id,
                  material: material.id,
                  batch: lot.batch,
                  reference: "SPECIMEN-42",
                  sampledOn: date,
                  method: "Laboratory property A",
                  unit: "MPa",
                  criteriaSource: "Issued project specification, clause 4",
                  lower: "30.000001",
                  upper: null,
                  operation: randomUUID(),
                };
                await call(
                  url + "/samples",
                  c.token,
                  { ...sample, sampledOn: "2000-01-01" },
                  400,
                );
                await call(
                  url + "/samples",
                  c.token,
                  { ...sample, batch: "Missing" },
                  400,
                );
                await call(
                  url + "/samples",
                  c.token,
                  { ...sample, upper: "30" },
                  400,
                );
                const [saved, again] = await Promise.all([
                  call(url + "/samples", c.token, sample),
                  call(url + "/samples", c.token, sample),
                ]);
                assert.deepEqual(saved, again);
                await call(
                  url + "/samples",
                  c.token,
                  { ...sample, unit: "psi" },
                  409,
                );
                const report = {
                  name: "Sample 42 lab sheet",
                  expectedRevision: 0,
                  image: imageFixture("png", 119),
                };
                const doc = await call(site + "/documents", a.token, report);
                const hidden = await call(site + "/documents", a.token, {
                  ...report,
                  audience: "procurement",
                });
                const resultUrl = url + "/samples/" + saved.id + "/results";
                const result = {
                  operation: randomUUID(),
                  expectedRevision: 0,
                  measured: "30",
                  testedOn: date,
                  laboratory: "Project laboratory",
                  document: doc.id,
                  documentRevision: 1,
                };
                await call(resultUrl, "", result, 401);
                await call(
                  base + "/material-tests/samples/" + saved.id + "/results",
                  a.token,
                  result,
                  404,
                );
                await call(
                  resultUrl,
                  a.token,
                  { ...result, document: hidden.id },
                  400,
                );
                await call(
                  resultUrl,
                  a.token,
                  { ...result, testedOn: "2001-01-01" },
                  400,
                );
                const initial = await call(resultUrl, a.token, result);
                assert.deepEqual(
                  initial,
                  await call(resultUrl, a.token, result),
                );
                const decision = {
                  decision: "returned",
                  reason: "Confirm transcribed digits against the original.",
                };
                const review = url + "/results/" + initial.id + "/review";
                await call(review, a.token, decision, 403);
                await call(review, c.token, decision, 403);
                await call(review, b.token, decision);
                assert.deepEqual(await call(review, b.token, decision), {
                  id: initial.id,
                });
                await call(
                  review,
                  b.token,
                  { ...decision, decision: "recorded" },
                  409,
                );
                await call(site + "/documents", a.token, {
                  ...report,
                  image: imageFixture("png", 120),
                  expectedRevision: 1,
                });
                const corrected = {
                  ...result,
                  operation: randomUUID(),
                  expectedRevision: 1,
                  measured: "30.000001",
                  documentRevision: 2,
                };
                const next = await call(resultUrl, c.token, corrected);
                await call(
                  resultUrl,
                  c.token,
                  { ...corrected, operation: randomUUID() },
                  409,
                );
                await call(url + "/results/" + next.id + "/review", b.token, {
                  decision: "recorded",
                  reason: "Reviewed the corrected laboratory sheet.",
                });
                const history = await call(url, c.token);
                const ncr = site + "/nonconformances";
                const failure = {
                  source: { kind: "laboratory", id: initial.id },
                  reference: "NCR-LAB-42",
                  description: "Investigate the first laboratory reading",
                  due: date,
                  assignee: c.id,
                  operation: randomUUID(),
                };
                await call(
                  ncr,
                  a.token,
                  { ...failure, source: { kind: "laboratory", id: next.id } },
                  400,
                );
                await call(ncr, a.token, failure);
                assert.equal(
                  (await call(ncr, c.token)).records[0].source_path,
                  "/documents/" + doc.id + "/1",
                );
                assert.equal(
                  history.samples[0].material_revision,
                  lot.revision,
                );
                assert.deepEqual(
                  history.results.map(
                    (r: {
                      finding: string;
                      decision: string;
                      document_revision: number;
                    }) => [r.finding, r.decision, r.document_revision],
                  ),
                  [
                    ["within", "recorded", 2],
                    ["outside", "returned", 1],
                  ],
                );
                assert.equal(
                  history.results[1].digest,
                  createHash("sha256")
                    .update(Buffer.from(report.image, "base64"))
                    .digest("hex"),
                );
                await assert.rejects(
                  db.query("DELETE FROM material_lab_results WHERE id=$1", [
                    initial.id,
                  ]),
                );
                assert.equal(
                  (await call(site + "/export", a.token)).material_lab_reviews
                    .length,
                  2,
                );
              },
            );
            await receiptTests.test(
              "split delivery schedules preserve the issued date, accepted quantities and previous revisions",
              async () => {
                const url = site + "/delivery-schedules",
                  snapshot = await call(url, c.token),
                  future = "2099-03-01";
                const baseline = snapshot.rows.find(
                  (r: { order_id: string }) => r.order_id === last.id,
                );
                assert.equal(baseline.revision, 0);
                assert.equal(baseline.due, "2099-02-01");
                assert.equal(baseline.quantity, "2.000");
                assert.equal(baseline.fulfilled, "0.750");
                const change = {
                  operation: randomUUID(),
                  expectedRevision: 0,
                  order: last.id,
                  material: material.id,
                  reason: "Stagger gate unloading",
                  tranches: [
                    { due: date, quantity: "0.500" },
                    { due: future, quantity: "1.500" },
                  ],
                };
                await call(url, c.token, change, 403);
                await call(url, a.token, { ...change, order: loser.id }, 400);
                await call(
                  url,
                  a.token,
                  { ...change, tranches: [{ due: future, quantity: "1.999" }] },
                  400,
                );
                await call(
                  url,
                  a.token,
                  {
                    ...change,
                    tranches: [{ due: "2000-01-01", quantity: "2" }],
                  },
                  400,
                );
                await call(
                  url,
                  a.token,
                  {
                    ...change,
                    tranches: change.tranches.map((t) => ({ ...t, due: date })),
                  },
                  400,
                );
                const [one, again] = await Promise.all([
                  call(url, a.token, change),
                  call(url, a.token, {
                    ...change,
                    tranches: [...change.tranches].reverse(),
                  }),
                ]);
                assert.deepEqual(one, again);
                await call(
                  url,
                  a.token,
                  { ...change, reason: "Changed on retry" },
                  409,
                );
                await call(
                  url,
                  b.token,
                  { ...change, operation: randomUUID() },
                  409,
                );
                const revised = await call(url, c.token),
                  rows = revised.rows.filter(
                    (r: { order_id: string }) => r.order_id === last.id,
                  );
                assert.equal(revised.manager, false);
                const field = await call(path, c.token);
                assert.ok(Number.isFinite(Date.parse(field.schedule.asOf)));
                assert.deepEqual(field.schedule.rows, revised.rows);
                assert.ok(!JSON.stringify(field.schedule).includes("2.1250"));
                assert.equal(rows.length, 2);
                assert.deepEqual(
                  rows.map(
                    (r: {
                      status: string;
                      fulfilled: string;
                      outstanding: string;
                      original_due: string;
                    }) => [
                      r.status,
                      r.fulfilled,
                      r.outstanding,
                      r.original_due,
                    ],
                  ),
                  [
                    ["fulfilled", "0.500", "0.000", "2099-02-01"],
                    ["upcoming", "0.250", "1.250", "2099-02-01"],
                  ],
                );
                assert.ok(!JSON.stringify(revised).includes("2.1250"));
                const amended = await call(url, b.token, {
                  ...change,
                  expectedRevision: 1,
                  operation: randomUUID(),
                  reason: "Revised unloading capacity",
                  tranches: [
                    { due: date, quantity: "1.000" },
                    { due: future, quantity: "1.000" },
                  ],
                });
                assert.equal(amended.revision, 2);
                await checkScheduledOrderCashFlow(
                  call,
                  site,
                  a.token,
                  last.id,
                  date,
                  future,
                );
                const history = await call(url, c.token);
                assert.equal(history.revisions.length, 2);
                assert.equal(history.revisions[1].reason, change.reason);
                assert.equal(
                  history.rows.find(
                    (r: { order_id: string; due: string }) =>
                      r.order_id === last.id && r.due === date,
                  ).status,
                  "due today",
                );
                await assert.rejects(
                  db.query(
                    "UPDATE delivery_schedules SET reason='edited' WHERE id=$1",
                    [one.id],
                  ),
                );
                assert.equal(
                  (await call(site + "/export", a.token)).delivery_schedules
                    .length,
                  2,
                );
              },
            );
            await receiptTests.test(
              "supplier invoices compare captured charges and lots under independent concurrent review",
              async () => {
                const endpoint = site + "/supplier-invoices",
                  evidence = await call(site + "/documents", a.token, {
                    audience: "procurement",
                    name: "Original invoice",
                    expectedRevision: 0,
                    image: imageFixture("png", 57),
                  });
                const row = {
                  material: material.id,
                  quantity: "0.600",
                  rate: "2.1250",
                  allocations: [
                    { receipt: first.id, batch: "A", quantity: "0.400" },
                    { receipt: first.id, batch: "B", quantity: "0.200" },
                  ],
                };
                const data = {
                  operation: randomUUID(),
                  expectedRevision: 0,
                  order: last.id,
                  reference: "INV-51",
                  issuedOn: date,
                  currency: "INR",
                  tax: "1.00",
                  freight: "0.20",
                  statedTotal: "2.48",
                  document: evidence.id,
                  documentRevision: 1,
                  lines: [row],
                };
                const match = {
                    decision: "matched",
                    reason: "Verified original and delivered quantities",
                  },
                  returned = {
                    decision: "returned",
                    reason: "Supplier correction required",
                  };
                await call(endpoint, c.token, undefined, 403);
                await call(endpoint, c.token, data, 403);
                await call(
                  endpoint,
                  a.token,
                  { ...data, order: loser.id },
                  409,
                );
                await call(
                  endpoint,
                  a.token,
                  { ...data, order: winner.id },
                  400,
                );
                const publicDoc = await call(site + "/documents", a.token, {
                  name: "General sheet",
                  expectedRevision: 0,
                  image: imageFixture("png", 58),
                });
                await call(
                  endpoint,
                  a.token,
                  { ...data, document: publicDoc.id },
                  400,
                );
                const initial = await call(endpoint, a.token, data),
                  review = (id: string) => endpoint + "/" + id + "/review";
                assert.deepEqual(await call(endpoint, a.token, data), initial);
                await call(
                  endpoint,
                  a.token,
                  { ...data, reference: "changed" },
                  409,
                );
                await call(
                  endpoint,
                  a.token,
                  { ...data, operation: randomUUID(), reference: " inv-51 " },
                  409,
                );
                await call(review(initial.id), a.token, match, 403);
                const evidenceCopy = await call(site + "/documents", a.token, {
                  audience: "procurement",
                  name: "Delivery desk copy",
                  expectedRevision: 0,
                  image: imageFixture("png", 57),
                });
                assert.notEqual(evidenceCopy.id, evidence.id);
                const rival = await call(endpoint, a.token, {
                  ...data,
                  document: evidenceCopy.id,
                  operation: randomUUID(),
                  reference: "INV-52",
                });
                await call(site + "/documents", a.token, {
                  audience: "procurement",
                  name: "Delivery desk copy",
                  expectedRevision: 1,
                  image: imageFixture("png", 59),
                });
                const controls = [
                  {
                    reference: "INV-DIFFERENT-FILE",
                    document: evidenceCopy.id,
                    documentRevision: 2,
                  },
                  { reference: "INV-DIFFERENT-CURRENCY", currency: "USD" },
                  { reference: "INV-DIFFERENT-CENT", statedTotal: "2.49" },
                  { reference: "INV-ZERO-A", statedTotal: "0.00" },
                  { reference: "INV-ZERO-B", statedTotal: "0.00" },
                ];
                for (const control of controls)
                  await call(endpoint, a.token, {
                    ...data,
                    ...control,
                    operation: randomUUID(),
                  });
                const groups = (await call(endpoint, b.token))
                  .duplicateEvidence;
                assert.equal(groups.length, 1);
                assert.ok(Number.isFinite(Date.parse(groups[0].evaluated_at)));
                assert.equal(groups[0].amount, "2.48");
                assert.equal(groups[0].currency, "INR");
                assert.equal(
                  groups[0].digest,
                  createHash("sha256")
                    .update(Buffer.from(imageFixture("png", 57), "base64"))
                    .digest("hex"),
                );
                assert.deepEqual(
                  groups[0].claims.map((claim: { id: string }) => claim.id),
                  [initial.id, rival.id],
                );
                assert.deepEqual(
                  (await call(base + "/supplier-invoices", a.token))
                    .duplicateEvidence,
                  [],
                );
                const responses = await Promise.all(
                  [initial, rival].map((i) =>
                    fetch(env.WEB_ORIGIN + review(i.id), {
                      method: "POST",
                      headers: {
                        Origin: env.WEB_ORIGIN,
                        Authorization: "Bearer " + b.token,
                        "Content-Type": "application/json",
                      },
                      body: JSON.stringify(match),
                    }),
                  ),
                );
                assert.deepEqual(
                  responses.map((r) => r.status).sort(),
                  [201, 409],
                );
                const posted = responses[0].status === 201 ? initial : rival,
                  blocked = posted === initial ? rival : initial;
                await call(review(posted.id), b.token, match);
                let view = await call(endpoint, b.token);
                assert.equal(
                  view.invoices.find((i: { id: string }) => i.id === posted.id)
                    .lines[0].amount,
                  "1.28",
                );
                assert.equal(
                  view.invoices.find((i: { id: string }) => i.id === blocked.id)
                    .receipt_shortage,
                  true,
                );
                assert.equal(
                  view.receipts.find((r: { batch: string }) => r.batch === "A")
                    .available,
                  "0.100",
                );
                await call(review(blocked.id), b.token, returned);
                assert.deepEqual(
                  (await call(endpoint, b.token)).duplicateEvidence,
                  [],
                );
                const correction = await call(endpoint, a.token, {
                  ...data,
                  reference: blocked === initial ? "INV-51" : "INV-52",
                  expectedRevision: 1,
                  operation: randomUUID(),
                  currency: "USD",
                  tax: "2.26",
                  statedTotal: "9.00",
                  lines: [
                    {
                      ...row,
                      quantity: "0.300",
                      rate: "2.5000",
                      allocations: [
                        { receipt: first.id, batch: "B", quantity: "0.050" },
                      ],
                    },
                  ],
                });
                await call(review(correction.id), b.token, match, 409);
                view = await call(endpoint, b.token);
                const diff = view.invoices.find(
                  (i: { id: string }) => i.id === correction.id,
                );
                assert.equal(diff.revision, 2);
                assert.deepEqual(view.duplicateEvidence, []);
                assert.equal(diff.total_difference, "5.79");
                assert.equal(diff.lines[0].unallocated, "0.250");
                assert.equal(diff.excess_tax, "1.01");
                assert.equal(diff.line_variance, true);
                await assert.rejects(
                  db.query(
                    "UPDATE supplier_invoice_lines SET rate=0 WHERE invoice_id=$1",
                    [posted.id],
                  ),
                );
                await assert.rejects(
                  db.query(
                    "INSERT INTO supplier_invoice_allocations VALUES($1,$2,$3,$4,'A',0.010)",
                    [project, posted.id, material.id, first.id],
                  ),
                );
              },
            );
            await call(
              path,
              b.token,
              { ...body, operation: randomUUID(), reference: "dn 10" },
              409,
            );
            await call(wh, a.token, {
              ...warehouse,
              operation: randomUUID(),
              expectedRevision: 1,
              name: "Renamed store",
              active: false,
            });
            await call(
              path,
              c.token,
              { ...body, operation: randomUUID(), reference: "Replacement" },
              409,
            );
            assert.deepEqual(await call(path, c.token, body), first);
            const second = await call(wh, a.token, {
              ...warehouse,
              code: "EAST",
              location: "East yard",
              operation: randomUUID(),
            });
            assert.equal(second.revision, 1);
            const replacement = {
              ...body,
              warehouse: "EAST",
              reference: "DN repl",
              lines: [
                {
                  ...body.lines[0],
                  batch: "B",
                  accepted: "1.250",
                  rejected: "0",
                  reason: "",
                },
              ],
            };
            const race = await Promise.all(
              ["1", "2"].map((v) =>
                fetch(env.WEB_ORIGIN + path, {
                  method: "POST",
                  headers: {
                    Origin: env.WEB_ORIGIN,
                    Authorization: "Bearer " + c.token,
                    "Content-Type": "application/json",
                  },
                  body: JSON.stringify({
                    ...replacement,
                    operation: randomUUID(),
                    reference: "Replacement " + v,
                  }),
                }),
              ),
            );
            assert.deepEqual(race.map((r) => r.status).sort(), [201, 409]);
            const end = await call(path, c.token);
            const line = end.orders.find(
              (o: { id: string }) => o.id === last.id,
            ).lines[0];
            assert.equal(line.remaining, "0.000");
            assert.equal(line.accepted, "2.000");
            assert.equal(line.rejected, "0.200");
            await receiptTests.test(
              "order reconciliation preserves signed rounding and prevents cumulative line overbilling",
              async () => {
                const url = site + "/supplier-invoices",
                  register = await call(url, a.token),
                  order = register.reconciliation.find(
                    (o: { order_id: string }) => o.order_id === last.id,
                  ),
                  reconciled = register.reconciledLines.find(
                    (l: { order_id: string }) => l.order_id === last.id,
                  );
                assert.equal(order.committed_total, "9.60");
                assert.equal(order.matched_total, "2.48");
                assert.equal(order.open_commitment, "7.12");
                assert.equal(order.accepted_goods, "4.25");
                assert.equal(order.unbilled_goods, "2.98");
                assert.equal(reconciled.matched_quantity, "0.600");
                assert.equal(reconciled.unbilled_quantity, "1.400");
                assert.equal(reconciled.rejected, "0.200");
                const lots = register.receipts.filter(
                  (r: { order_id: string }) => r.order_id === last.id,
                );
                const entry = {
                  operation: randomUUID(),
                  expectedRevision: 0,
                  order: last.id,
                  reference: "INV-FINAL",
                  issuedOn: date,
                  currency: "INR",
                  tax: "0",
                  freight: "0",
                  statedTotal: "2.98",
                  document: doc.id,
                  documentRevision: 1,
                  lines: [
                    {
                      material: material.id,
                      quantity: "1.400",
                      rate: "2.1250",
                      allocations: lots.map(
                        (r: {
                          receipt_id: string;
                          batch: string;
                          available: string;
                        }) => ({
                          receipt: r.receipt_id,
                          batch: r.batch,
                          quantity: r.available,
                        }),
                      ),
                    },
                  ],
                };
                const saved = await call(url, a.token, entry);
                const snapshot = await call(url, b.token);
                const captured = snapshot.invoices.find(
                  (i: { id: string }) => i.id === saved.id,
                );
                assert.equal(captured.lines[0].excess_goods, "0.01");
                assert.equal(captured.lines[0].unallocated, "0.000");
                assert.equal(captured.receipt_shortage, false);
                await call(
                  url + "/" + saved.id + "/review",
                  b.token,
                  { decision: "matched", reason: "Check whole order ceiling" },
                  409,
                );
                await assert.rejects(
                  db.query(
                    "INSERT INTO supplier_invoice_reviews(project_id,invoice_id,decision,reason,reviewer) VALUES($1,$2,'matched','Check direct guard',$3)",
                    [project, saved.id, b.id],
                  ),
                  /exceed an issued purchase line/,
                );
                const unchanged = (
                  await call(url, b.token)
                ).reconciliation.find(
                  (o: { order_id: string }) => o.order_id === last.id,
                );
                assert.deepEqual(unchanged, order);
              },
            );
            assert.deepEqual(
              end.stock.map(
                (s: {
                  warehouse_code: string;
                  batch: string;
                  balance: string;
                }) => [s.warehouse_code, s.batch, s.balance],
              ),
              [
                ["EAST", "B", "1.250"],
                ["GATE", "A", "0.500"],
                ["GATE", "B", "0.250"],
              ],
            );
            assert.equal(end.receipts[1].warehouse_name, "Main store");
            await call(path, c.token, {
              ...body,
              order: winner.id,
              warehouse: "EAST",
              operation: randomUUID(),
              lines: [{ ...body.lines[0], accepted: "0", rejected: "1" }],
            });
            assert.equal((await call(path, c.token)).stock.length, 3);
            const exported = await call(site + "/export", a.token);
            assert.equal(exported.goods_receipts.length, 3);
            assert.equal(exported.goods_receipt_lines.length, 4);
            assert.equal(exported.warehouse_revisions.length, 3);
            await assert.rejects(
              db.query(
                "UPDATE goods_receipts SET reference='changed' WHERE id=$1",
                [first.id],
              ),
            );
            await assert.rejects(
              db.query(
                "INSERT INTO goods_receipt_lines(project_id,receipt_id,material_id,batch,accepted,rejected,reason) VALUES($1,$2,$3,'EXTRA',1,0,'')",
                [project, first.id, material.id],
              ),
              /sealed/,
            );
            await receiptTests.test(
              "lot transfers conserve stock and competing package issues cannot overdraw it",
              async (dispatchTests) => {
                const moves = site + "/stock-dispatches";
                const register = await call(moves, c.token);
                const transfer = {
                  operation: randomUUID(),
                  kind: "transfer",
                  material: material.id,
                  batch: "b",
                  quantity: "0.750",
                  source: { code: "EAST", revision: 1 },
                  destination: { code: "GATE", revision: 2 },
                  reference: "Transfer slip 1",
                };
                await call(moves, c.token, transfer, 409);
                await call(wh, a.token, {
                  ...warehouse,
                  expectedRevision: 2,
                  operation: randomUUID(),
                });
                await call(moves, c.token, transfer, 409);
                transfer.destination.revision = 3;
                await call(
                  moves,
                  c.token,
                  { ...transfer, destination: transfer.source },
                  409,
                );
                const [m, r] = await Promise.all([
                  call(moves, c.token, transfer),
                  call(moves, c.token, transfer),
                ]);
                assert.deepEqual(m, r);
                await call(
                  moves,
                  c.token,
                  { ...transfer, quantity: "0.500" },
                  409,
                );
                const issue = {
                  operation: randomUUID(),
                  kind: "issue",
                  material: material.id,
                  batch: "B",
                  quantity: "0.750",
                  source: transfer.destination,
                  package: register.packages[0].id,
                  reference: "Work package issue",
                };
                await call(moves, c.token, { ...issue, batch: "UNKNOWN" }, 409);
                await call(
                  moves,
                  c.token,
                  { ...issue, package: randomUUID() },
                  400,
                );
                const race = await Promise.all(
                  [1, 2].map((n) =>
                    fetch(env.WEB_ORIGIN + moves, {
                      method: "POST",
                      headers: {
                        Origin: env.WEB_ORIGIN,
                        Authorization: "Bearer " + c.token,
                        "Content-Type": "application/json",
                      },
                      body: JSON.stringify({
                        ...issue,
                        operation: randomUUID(),
                        reference: "Issue " + n,
                      }),
                    }),
                  ),
                );
                assert.deepEqual(race.map((r) => r.status).sort(), [201, 409]);
                const history = await call(moves, c.token);
                assert.equal(history.postings.length, 2);
                assert.deepEqual(
                  history.lots.map(
                    (l: {
                      warehouse_code: string;
                      batch: string;
                      balance: string;
                    }) => [l.warehouse_code, l.batch, l.balance],
                  ),
                  [
                    ["EAST", "B", "0.500"],
                    ["GATE", "A", "0.500"],
                    ["GATE", "B", "0.250"],
                  ],
                );
                assert.equal(
                  history.postings[0].package_name,
                  register.packages[0].name,
                );
                assert.equal(
                  (await call(site + "/export", a.token)).stock_dispatches
                    .length,
                  2,
                );
                await assert.rejects(
                  db.query("DELETE FROM stock_dispatches WHERE id=$1", [m.id]),
                );
                await dispatchTests.test(
                  "package use conserves issued stock and authorized reversals retain batch history",
                  async (useTests) => {
                    const use = site + "/material-use";
                    const initial = await call(use, c.token);
                    assert.equal(initial.issues.length, 1);
                    const issue = initial.issues[0];
                    assert.equal(issue.remaining, "0.750");
                    assert.equal(issue.batch, "B");
                    const entry = {
                      operation: randomUUID(),
                      issue: issue.issue_id,
                      workDate: issue.issued_on,
                      reference: "SL-3",
                      particulars: "Placed in north wall",
                      installed: "0.300",
                      wasted: "0.050",
                      wasteReason: "Chipped units",
                    };
                    await call(
                      use,
                      c.token,
                      { ...entry, wasteReason: " " },
                      400,
                    );
                    await call(
                      use,
                      c.token,
                      { ...entry, installed: "0", wasted: "0" },
                      400,
                    );
                    await call(use, c.token, { ...entry, issue: m.id }, 409);
                    await call(
                      use,
                      c.token,
                      { ...entry, workDate: "2000-01-01" },
                      409,
                    );
                    await call(
                      use,
                      c.token,
                      { ...entry, workDate: "2099-12-31" },
                      409,
                    );
                    await call(
                      use,
                      c.token,
                      { ...entry, installed: "0.701" },
                      409,
                    );
                    const [first, retry] = await Promise.all([
                      call(use, c.token, entry),
                      call(use, c.token, entry),
                    ]);
                    assert.deepEqual(retry, first);
                    await call(
                      use,
                      c.token,
                      { ...entry, wasted: "0.001" },
                      409,
                    );
                    await call(
                      use,
                      b.token,
                      {
                        ...entry,
                        operation: randomUUID(),
                        reference: " sl-3 ",
                      },
                      409,
                    );
                    const race = await Promise.all(
                      [1, 2].map((n) =>
                        fetch(env.WEB_ORIGIN + use, {
                          method: "POST",
                          headers: {
                            Origin: env.WEB_ORIGIN,
                            Authorization: "Bearer " + c.token,
                            "Content-Type": "application/json",
                          },
                          body: JSON.stringify({
                            ...entry,
                            operation: randomUUID(),
                            reference: "Site " + n,
                            installed: "0.400",
                            wasted: "0",
                            wasteReason: "",
                          }),
                        }),
                      ),
                    );
                    assert.deepEqual(
                      race.map((r) => r.status).sort(),
                      [201, 409],
                    );
                    assert.equal(
                      (await call(use, a.token)).issues[0].remaining,
                      "0.000",
                    );
                    const reverse = use + "/" + first.id + "/reverse",
                      reason = { reason: "Wrong work area" };
                    await call(reverse, c.token, reason, 403);
                    assert.deepEqual(
                      await call(reverse, a.token, reason),
                      await call(reverse, a.token, reason),
                    );
                    await call(reverse, a.token, { reason: "Changed" }, 409);
                    const ledger = await call(use, c.token);
                    assert.deepEqual(
                      [
                        ledger.issues[0].installed,
                        ledger.issues[0].wasted,
                        ledger.issues[0].remaining,
                      ],
                      ["0.400", "0.000", "0.350"],
                    );
                    assert.equal(ledger.entries.length, 2);
                    assert.equal(
                      ledger.entries.find(
                        (v: { id: string }) => v.id === first.id,
                      ).reversal_reason,
                      reason.reason,
                    );
                    assert.deepEqual(
                      (await call(moves, c.token)).lots,
                      history.lots,
                    );
                    const exported = await call(site + "/export", a.token);
                    assert.equal(exported.package_material_use.length, 2);
                    assert.equal(exported.material_use_reversals.length, 1);
                    await assert.rejects(
                      db.query(
                        "UPDATE package_material_use SET installed=0 WHERE id=$1",
                        [first.id],
                      ),
                    );
                    await useTests.test(
                      "unused material returns reconcile both sides and compete with field consumption",
                      async () => {
                        const route = use + "/returns",
                          body = {
                            issue: issue.issue_id,
                            operation: randomUUID(),
                            warehouse: "EAST",
                            warehouseRevision: 1,
                            quantity: "0.125",
                            reference: "RET-1",
                            reason: "Unopened surplus",
                          };
                        await call(
                          route,
                          c.token,
                          { ...body, warehouseRevision: 2 },
                          409,
                        );
                        await call(
                          route,
                          c.token,
                          { ...body, quantity: "0.351" },
                          409,
                        );
                        await call(
                          route,
                          c.token,
                          { ...body, issue: m.id },
                          409,
                        );
                        await call(
                          route,
                          c.token,
                          { ...body, reason: "" },
                          400,
                        );
                        await call(
                          base + "/material-use/returns",
                          a.token,
                          body,
                          409,
                        );
                        const [posted, retry] = await Promise.all([
                          call(route, c.token, body),
                          call(route, c.token, body),
                        ]);
                        assert.deepEqual(posted, retry);
                        await call(
                          route,
                          c.token,
                          { ...body, quantity: "0.126" },
                          409,
                        );
                        await call(
                          route,
                          a.token,
                          {
                            ...body,
                            operation: randomUUID(),
                            reference: " ret-1 ",
                          },
                          409,
                        );
                        const after = await call(use, c.token);
                        assert.deepEqual(
                          [after.issues[0].returned, after.issues[0].remaining],
                          ["0.125", "0.225"],
                        );
                        assert.equal(after.returns[0].issue_id, issue.issue_id);
                        assert.equal(after.returns[0].warehouse_revision, 1);
                        const raced = await Promise.all(
                          [
                            [
                              route,
                              {
                                ...body,
                                quantity: "0.225",
                                reference: "RET-2",
                                operation: randomUUID(),
                              },
                            ],
                            [
                              use,
                              {
                                ...entry,
                                installed: "0.225",
                                wasted: "0",
                                reference: "USE-2",
                                operation: randomUUID(),
                              },
                            ],
                          ].map(([route, body]) =>
                            fetch(env.WEB_ORIGIN + route, {
                              method: "POST",
                              headers: {
                                Origin: env.WEB_ORIGIN,
                                Authorization: "Bearer " + c.token,
                                "Content-Type": "application/json",
                              },
                              body: JSON.stringify(body),
                            }),
                          ),
                        );
                        assert.deepEqual(
                          raced.map((r) => r.status).sort(),
                          [201, 409],
                        );
                        const final = await call(use, a.token),
                          wonReturn = raced[0].status === 201;
                        assert.equal(final.issues[0].remaining, "0.000");
                        assert.equal(
                          final.issues[0].returned,
                          wonReturn ? "0.350" : "0.125",
                        );
                        assert.equal(
                          (await call(moves, c.token)).lots.find(
                            (l: { warehouse_code: string; batch: string }) =>
                              l.warehouse_code === "EAST" && l.batch === "B",
                          ).balance,
                          wonReturn ? "0.850" : "0.625",
                        );
                        assert.equal(
                          (await call(site + "/export", a.token))
                            .package_material_returns.length,
                          wonReturn ? 2 : 1,
                        );
                        await assert.rejects(
                          db.query(
                            "DELETE FROM package_material_returns WHERE id=$1",
                            [posted.id],
                          ),
                        );
                      },
                    );
                  },
                );
              },
            );
            await receiptTests.test(
              "independently reviewed physical counts detect intervening movements even when balances return to the same quantity",
              async () => {
                const counts = site + "/stock-counts",
                  moves = site + "/stock-dispatches",
                  batch = "FOUND";
                const sheet = {
                  operation: randomUUID(),
                  warehouse: "EAST",
                  warehouseRevision: 1,
                  material: material.id,
                  batch,
                  observed: "5.125",
                  expectedMovements: "0",
                  reference: "CS-01",
                  notes: "Opened and counted sealed packs",
                };
                const approve = {
                  decision: "approved",
                  reason: "Verified with second site record",
                };
                await call(counts, c.token, { ...sheet, observed: "-1" }, 400);
                await call(
                  counts,
                  c.token,
                  { ...sheet, warehouseRevision: 99 },
                  409,
                );
                await call(base + "/stock-counts", a.token, sheet, 409);
                const [first, replay] = await Promise.all([
                  call(counts, a.token, sheet),
                  call(counts, a.token, sheet),
                ]);
                assert.deepEqual(first, replay);
                const decide = (id: string) => counts + "/" + id + "/review";
                await call(counts, a.token, { ...sheet, observed: "1" }, 409);
                await call(
                  counts,
                  c.token,
                  { ...sheet, operation: randomUUID(), reference: " cs-01 " },
                  409,
                );
                await call(decide(first.id), a.token, approve, 403);
                await call(decide(first.id), c.token, approve, 403);
                await call(
                  base + "/stock-counts/" + first.id + "/review",
                  a.token,
                  approve,
                  404,
                );
                const balance = async () =>
                  (await call(counts, c.token)).lots.find(
                    (l: { warehouse_code: string; batch: string }) =>
                      l.warehouse_code === "EAST" && l.batch === batch,
                  );
                assert.equal(await balance(), undefined);
                const [review, retry] = await Promise.all([
                  call(decide(first.id), b.token, approve),
                  call(decide(first.id), b.token, approve),
                ]);
                assert.deepEqual(review, retry);
                await call(
                  decide(first.id),
                  b.token,
                  { ...approve, reason: "Different" },
                  409,
                );
                assert.equal((await balance()).balance, "5.125");
                const pending = {
                  ...sheet,
                  operation: randomUUID(),
                  reference: "CS-02",
                  expectedMovements: "1",
                  observed: "4.000",
                };
                const stale = await call(counts, c.token, pending);
                for (const [from, to, sourceRevision, destRevision] of [
                  ["EAST", "GATE", 1, 3],
                  ["GATE", "EAST", 3, 1],
                ]) {
                  await call(moves, c.token, {
                    kind: "transfer",
                    operation: randomUUID(),
                    material: material.id,
                    batch,
                    quantity: "1.000",
                    reference: "Round trip " + from,
                    source: { code: from, revision: sourceRevision },
                    destination: { code: to, revision: destRevision },
                  });
                }
                assert.deepEqual(
                  [(await balance()).balance, (await balance()).movements],
                  ["5.125", "3"],
                );
                await call(
                  counts,
                  c.token,
                  {
                    ...pending,
                    operation: randomUUID(),
                    reference: "Before refresh",
                  },
                  409,
                );
                await call(decide(stale.id), a.token, approve, 409);
                await call(
                  decide(stale.id),
                  a.token,
                  { decision: "rejected", reason: "Recount after transfer" },
                  201,
                );
                const competing = await Promise.all(
                  ["CS-03", "CS-04"].map((reference) =>
                    call(counts, c.token, {
                      ...pending,
                      reference,
                      operation: randomUUID(),
                      expectedMovements: "3",
                      observed: "0",
                    }),
                  ),
                );
                const race = await Promise.all(
                  competing.map((v) =>
                    fetch(env.WEB_ORIGIN + decide(v.id), {
                      method: "POST",
                      headers: {
                        Origin: env.WEB_ORIGIN,
                        Authorization: "Bearer " + a.token,
                        "Content-Type": "application/json",
                      },
                      body: JSON.stringify(approve),
                    }),
                  ),
                );
                assert.deepEqual(race.map((r) => r.status).sort(), [201, 409]);
                assert.deepEqual(
                  [(await balance()).balance, (await balance()).movements],
                  ["0.000", "4"],
                );
                const match = await call(counts, c.token, {
                  ...pending,
                  reference: "CS-05",
                  operation: randomUUID(),
                  expectedMovements: "4",
                  observed: "0",
                });
                await call(decide(match.id), a.token, approve);
                assert.equal((await balance()).movements, "4");
                const exportData = await call(site + "/export", a.token);
                assert.equal(exportData.physical_stock_counts.length, 5);
                assert.equal(exportData.stock_count_reviews.length, 4);
                await assert.rejects(
                  db.query(
                    "UPDATE physical_stock_counts SET observed=99 WHERE id=$1",
                    [first.id],
                  ),
                );
                await assert.rejects(
                  db.query(
                    "DELETE FROM stock_count_reviews WHERE count_id=$1",
                    [first.id],
                  ),
                );
              },
            );
            await receiptTests.test(
              "batch lookup traces immutable sources and current custody across project boundaries and pages",
              async () => {
                const route = site + "/batch-history",
                  index = await call(route, c.token);
                assert.ok(
                  index.some(
                    (b: { material_id: string; batch: string }) =>
                      b.material_id === material.id && b.batch === "B",
                  ),
                );
                const lookup = route + "/" + material.id + "?batch=b";
                const result = await call(lookup, c.token);
                assert.equal(result.batch, "B");
                assert.equal(result.packages.length, 1);
                assert.equal(result.packages[0].remaining, "0.000");
                const kinds = result.events.map(
                  (e: { kind: string }) => e.kind,
                );
                for (const kind of [
                  "receipt",
                  "transfer",
                  "issue",
                  "use",
                  "use_reversal",
                  "return",
                ])
                  assert.ok(kinds.includes(kind), kind);
                assert.ok(
                  result.events
                    .filter((e: { kind: string }) => e.kind === "receipt")
                    .every(
                      (e: {
                        details: { purchaseOrder: string };
                        origin: string;
                      }) => e.origin && /^PO-/.test(e.details.purchaseOrder),
                    ),
                );
                const keys = (rows: { kind: string; event_id: string }[]) =>
                  rows.map((e) => e.kind + "/" + e.event_id);
                const paged: string[] = [];
                let next: string | null = null;
                do {
                  const page = await call(
                    lookup +
                      "&limit=2" +
                      (next ? "&after=" + encodeURIComponent(next) : ""),
                    c.token,
                  );
                  paged.push(...keys(page.events));
                  next = page.next;
                  assert.ok(paged.length <= result.events.length);
                } while (next);
                assert.deepEqual(paged, keys(result.events));
                assert.deepEqual(
                  result.positions,
                  (await call(site + "/stock-dispatches", c.token)).lots
                    .filter(
                      (l: { batch: string; material_id: string }) =>
                        l.material_id === material.id && l.batch === "B",
                    )
                    .map((l: { warehouse_code: string; balance: string }) => ({
                      warehouse_code: l.warehouse_code,
                      balance: l.balance,
                    })),
                );
                const found = await call(
                  route + "/" + material.id + "?batch=FOUND",
                  c.token,
                );
                assert.equal(
                  found.events.filter(
                    (e: { kind: string }) => e.kind === "count_review",
                  ).length,
                  4,
                );
                assert.ok(
                  found.events.some(
                    (e: { details: { adjustment?: string } }) =>
                      e.details.adjustment === "-5.125",
                  ),
                );
                await call(
                  route + "/" + material.id + "?batch=OTHER",
                  c.token,
                  undefined,
                  404,
                );
                await call(
                  base + "/batch-history/" + material.id + "?batch=B",
                  a.token,
                  undefined,
                  404,
                );
                await call(lookup + "&after=broken", c.token, undefined, 400);
              },
            );
            await receiptTests.test(
              "warehouse reorder levels respond to pooled lot balances and preserve manager revisions",
              async () => {
                const path = site + "/reorder",
                  warehouse = "RESERVE";
                await call(wh, a.token, {
                  code: warehouse,
                  expectedRevision: 0,
                  name: "Reserve store",
                  location: "South",
                  active: true,
                  operation: randomUUID(),
                });
                const setting = {
                  warehouse,
                  warehouseRevision: 1,
                  material: material.id,
                  expectedRevision: 0,
                  minimum: "1.000",
                  target: "2.500",
                  enabled: true,
                  reason: "Maintain site buffer",
                  operation: randomUUID(),
                };
                await call(path, c.token, setting, 403);
                await call(path, a.token, { ...setting, target: "1.000" }, 400);
                await call(base + "/reorder", a.token, setting, 409);
                const [first, retry] = await Promise.all([
                  call(path, a.token, setting),
                  call(path, a.token, setting),
                ]);
                assert.deepEqual(first, retry);
                await call(
                  path,
                  a.token,
                  { ...setting, reason: "Changed retry" },
                  409,
                );
                await call(
                  path,
                  a.token,
                  { ...setting, operation: randomUUID() },
                  409,
                );
                const level = async () =>
                  (await call(path, c.token)).rules.find(
                    (r: { warehouse_code: string }) =>
                      r.warehouse_code === warehouse,
                  );
                assert.equal((await level()).suggested, "2.500");
                const portfolioAlertCount = async () =>
                  (await call(site + "/portfolio", a.token)).find(
                    (row: { id: string }) => site === "/v1/projects/" + row.id,
                  ).shortages;
                assert.equal(await portfolioAlertCount(), 1);
                assert.equal((await call(path, c.token)).history.length, 0);
                assert.equal(
                  (await call(site, c.token)).reorderAlerts.length,
                  1,
                );
                const seed = async (batch: string, observed: string) => {
                  const count = await call(site + "/stock-counts", c.token, {
                    warehouse,
                    warehouseRevision: 1,
                    material: material.id,
                    batch,
                    expectedMovements: "0",
                    observed,
                    reference: "Opening " + batch,
                    notes: "Verified sealed packs",
                    operation: randomUUID(),
                  });
                  await call(
                    site + "/stock-counts/" + count.id + "/review",
                    a.token,
                    { decision: "approved", reason: "Independently counted" },
                  );
                };
                await seed("X", "0.400");
                await seed("Y", "0.600");
                let r = await level();
                assert.deepEqual(
                  [r.on_hand, r.alert, r.suggested],
                  ["1.000", true, "1.500"],
                );
                await seed("Z", "0.001");
                assert.equal(await portfolioAlertCount(), 0);
                r = await level();
                assert.deepEqual(
                  [r.on_hand, r.alert, r.suggested],
                  ["1.001", false, "0.000"],
                );
                assert.equal(
                  (await call(site, c.token)).reorderAlerts.length,
                  0,
                );
                await call(path, a.token, {
                  ...setting,
                  expectedRevision: 1,
                  minimum: "1.001",
                  operation: randomUUID(),
                });
                assert.equal((await level()).alert, true);
                await call(wh, a.token, {
                  code: warehouse,
                  expectedRevision: 1,
                  name: "Reserve store",
                  location: "South",
                  active: false,
                  operation: randomUUID(),
                });
                assert.equal((await level()).alert, false);
                await call(
                  path,
                  a.token,
                  {
                    ...setting,
                    expectedRevision: 2,
                    warehouseRevision: 2,
                    operation: randomUUID(),
                  },
                  409,
                );
                await call(path, a.token, {
                  ...setting,
                  expectedRevision: 2,
                  warehouseRevision: 2,
                  enabled: false,
                  reason: "Store closed",
                  operation: randomUUID(),
                });
                assert.equal((await call(path, a.token)).history.length, 3);
                assert.equal(
                  (await call(site + "/export", a.token))
                    .warehouse_reorder_levels.length,
                  3,
                );
                await assert.rejects(
                  db.query("DELETE FROM warehouse_reorder_levels WHERE id=$1", [
                    first.id,
                  ]),
                );
              },
            );
            await call(site + "/members/" + c.id + "/revoke", a.token, {});
            await call(site + "/reorder", c.token, undefined, 404);
            await call(site + "/batch-history", c.token, undefined, 404);
            await call(site + "/stock-counts", c.token, undefined, 404);
            await call(site + "/stock-dispatches", c.token, undefined, 404);
            await call(site + "/material-use", c.token, undefined, 404);
            await call(path, c.token, undefined, 404);
          },
        );
        await call(site + "/members/" + b.id + "/revoke", a.token, {});
        await call(orders, b.token, undefined, 404);
        await call(approve(winner.id), b.token, issue, 404);
      },
    );
    await runCase(
      "BOQ exact decimal totals, revision concurrency, baseline immutability and manager scope",
      async () => {
        const path = base + "/boq";
        const line = {
          code: "F-01",
          description: "Foundation excavation",
          unit: "m³",
          quantity: "1.375",
          rate: "100.0400",
        };
        const draft = {
          operation: randomUUID(),
          expectedRevision: 0,
          currency: "INR",
          items: [line],
        };
        await call(path, b.token, undefined, 403);
        await call(path, c.token, draft, 404);
        await call(path, a.token, { ...draft, items: [line, line] }, 400);
        const [first, replay] = await Promise.all([
          call(path, a.token, draft),
          call(path, a.token, draft),
        ]);
        assert.deepEqual(first, replay);
        assert.equal(
          (await call(path + "/1", a.token)).items[0].amount,
          "137.56",
        );
        await call(
          path,
          a.token,
          { ...draft, items: [{ ...line, rate: "0" }] },
          409,
        );
        await call(path + "/1/approve", b.token, {}, 403);
        const approvalGrant = await call(base + "/invitations", a.token, {
          role: "manager",
          email: c.email,
        });
        await call("/v1/join", c.token, { code: approvalGrant.code });
        await call(path + "/1/approve", c.token, {});
        await call(path + "/1/approve", c.token, {});
        await call(base + "/members/" + c.id + "/revoke", a.token, {});
        const next = {
          ...draft,
          expectedRevision: 1,
          operation: randomUUID(),
          items: [{ ...line, quantity: "2.000" }],
        };
        await call(path, a.token, { ...next, currency: "USD" }, 409);
        await call(path, a.token, next);
        await call(path, a.token, { ...next, operation: randomUUID() }, 409);
        const [current, baseline] = await call(path, a.token);
        assert.equal(current.total, "200.08");
        assert.equal(current.approved_by, null);
        assert.equal(baseline.total, "137.56");
        assert.equal(baseline.approved_by, c.id);
        assert.equal(
          (await call(path + "/1", a.token)).items[0].quantity,
          "1.375",
        );
        await assert.rejects(
          db.query("UPDATE boq_versions SET total=0 WHERE id=$1", [first.id]),
        );
        await assert.rejects(
          db.query("DELETE FROM boq_approvals WHERE project_id=$1", [p]),
        );
        assert.equal(
          (await call(base, a.token)).audit.filter(
            (e: { action: string }) => e.action === "boq.approved",
          ).length,
          1,
        );
      },
    );
    await runCase(
      "BOQ CSV preview, atomic imports, source audit and safe retries",
      async () => {
        const path = base + "/boq";
        const header = "description,rate,code,quantity,unit\r\n";
        const file = {
          filename: "foundation.csv",
          csv:
            "\uFEFF" +
            header +
            '"Pads, north",10.0400,F-01,1.375,m³\r\n"Fix ""A""\r\nbars",2.50,S-02,2,kg\r\n',
        };
        const revision = {
          ...file,
          operation: randomUUID(),
          expectedRevision: 2,
          currency: "INR",
        };
        await call(path + "/import-preview", b.token, file, 403);
        await call(path + "/imports", c.token, revision, 404);
        const preview = await call(path + "/import-preview", a.token, file);
        assert.equal(preview.total, "18.81");
        assert.equal(preview.count, 2);
        assert.equal(preview.sample[1].description, 'Fix "A"\r\nbars');
        for (const [csv, message] of [
          [header + "One,1,abc,1,m\r\nTwo,2,ABC,2,m", "line 3: duplicate"],
          [header + "One,1,A,1,m\r\nTwo,1,B,0,m", "line 3: check quantity"],
          [header + 'Unclosed,"1,A,1,m', "CSV line"],
          ["code,code,rate,unit,quantity\n", "CSV header"],
          [header, "at least one"],
        ]) {
          const error = await call(
            path + "/imports",
            a.token,
            { ...revision, csv },
            400,
          );
          assert.ok(error.message.includes(message), error.message);
        }
        assert.equal((await call(path, a.token)).length, 2);
        const imported = await Promise.all([
          call(path + "/imports", a.token, revision),
          call(path + "/imports", a.token, revision),
        ]);
        assert.deepEqual(imported[0], imported[1]);
        const saved = await call(path + "/3", a.token);
        assert.equal(saved.total, preview.total);
        assert.deepEqual(
          saved.items.map((l: { code: string }) => l.code),
          ["F-01", "S-02"],
        );
        const events = (
          await db.query(
            "SELECT details FROM audit WHERE project_id=$1 AND action='boq.imported'",
            [p],
          )
        ).rows;
        assert.deepEqual(events, [
          {
            details: {
              filename: file.filename,
              sha256: createHash("sha256").update(file.csv).digest("hex"),
              rows: "2",
            },
          },
        ]);
        await call(
          path + "/imports",
          a.token,
          { ...revision, filename: "changed.csv" },
          409,
        );
        await call(
          path + "/imports",
          a.token,
          { ...revision, operation: randomUUID() },
          409,
        );
        assert.equal((await call(path + "/1", a.token)).total, "137.56");
      },
    );
    const location_id = (
      await call(base + "/dimensions/locations", a.token, {
        name: "East block",
      })
    ).id;
    const package_id = (
      await call(base + "/dimensions/packages", a.token, { name: "Envelope" })
    ).id;
    const task = {
      name: "Install panels",
      assignee: b.id,
      location_id,
      package_id,
      unit: "m²",
      planned: "12.325",
      due: "2026-12-12",
    };
    const task_id = (await call(base + "/tasks", a.token, task)).id;
    await runCase(
      "safety observations retain field evidence and require independent, versioned follow-up",
      async () => {
        const site =
          "/v1/projects/" +
          (
            await call("/v1/companies/" + company + "/projects", a.token, {
              name: "Safety observation acceptance",
            })
          ).id;
        const invite = await call(site + "/invitations", a.token, {
          email: b.email,
        });
        await call("/v1/join", b.token, { code: invite.code });
        const location = (
          await call(site + "/dimensions/locations", a.token, {
            name: "East access",
          })
        ).id;
        const pkg = (
          await call(site + "/dimensions/packages", a.token, {
            name: "Access works",
          })
        ).id;
        const url = site + "/safety-observations",
          photo = imageFixture("png", 139);
        const input = {
          operation: randomUUID(),
          hazard: "Loose access gate",
          immediateAction: "Reported to shift supervisor",
          severity: "high",
          observedAt: "2025-10-04T00:10:00+05:30",
          location,
          package: pkg,
          photo,
        };
        const [original, replay] = await Promise.all([
          call(url, b.token, input),
          call(url, b.token, input),
        ]);
        assert.deepEqual(original, replay);
        await call(url, b.token, { ...input, severity: "low" }, 409);
        await call(
          url,
          b.token,
          { ...input, operation: randomUUID(), location: location_id },
          400,
        );
        await call(
          url,
          b.token,
          {
            ...input,
            operation: randomUUID(),
            observedAt: "2099-01-01T00:00:00Z",
          },
          400,
        );
        const report = await call(url, b.token, {
          ...input,
          photo: undefined,
          operation: randomUUID(),
          hazard: "Lighting unavailable",
        });
        const read = (token: string, item: string) =>
          fetch(env.WEB_ORIGIN + url + "/" + item + "/photo", {
            headers: { Authorization: "Bearer " + token },
          });
        assert.equal((await read(b.token, report.id)).status, 404);
        assert.equal((await read(c.token, original.id)).status, 404);
        const bytes = await read(b.token, original.id);
        assert.equal(bytes.status, 200);
        assert.deepEqual(
          Buffer.from(await bytes.arrayBuffer()),
          Buffer.from(photo, "base64"),
        );
        const reg = await call(url, a.token);
        assert.equal(reg.records.length, 2);
        assert.ok(
          reg.records.every((row: { own: boolean }) => row.own === false),
        );
        assert.ok(
          (await call(url, b.token)).records.every(
            (row: { own: boolean }) => row.own,
          ),
        );
        await call(
          url,
          b.token,
          {
            ...input,
            operation: randomUUID(),
            observedAt: "2025-10-04T00:10:00+16:00",
          },
          400,
        );
        assert.equal(
          reg.records.find((r: { id: string }) => r.id === original.id)
            .observed_offset_minutes,
          330,
        );
        const events = url + "/" + original.id + "/events";
        const assign = {
          operation: randomUUID(),
          action: "assigned",
          expectedRevision: 0,
          note: "Inspect reported gate",
          assignee: b.id,
          due: "2025-10-04",
        };
        await call(events, b.token, assign, 403);
        await call(events, a.token, { ...assign, due: "2025-10-03" }, 400);
        await call(events, a.token, assign);
        const doc = await call(site + "/documents", a.token, {
          name: "Response record",
          image: photo,
          expectedRevision: 0,
        });
        const respond = {
          operation: randomUUID(),
          action: "responded",
          expectedRevision: 1,
          note: "Submitted supervisor follow-up",
          document: doc.id,
          documentRevision: 1,
        };
        await call(events, a.token, respond, 403);
        await call(events, b.token, { ...respond, documentRevision: 2 }, 400);
        await call(events, b.token, respond);
        await call(events, a.token, {
          operation: randomUUID(),
          action: "returned",
          expectedRevision: 2,
          note: "Record the second access point",
        });
        await call(events, b.token, {
          ...respond,
          operation: randomUUID(),
          expectedRevision: 3,
          note: "Both access points documented",
        });
        const review = {
          operation: randomUUID(),
          action: "reviewed",
          expectedRevision: 4,
          note: "Follow-up reviewed with supervisor",
        };
        await call(events, b.token, review, 403);
        const decisions = await Promise.all(
          [
            review,
            { ...review, action: "returned", operation: randomUUID() },
          ].map((body) =>
            fetch(env.WEB_ORIGIN + events, {
              method: "POST",
              headers: {
                Origin: env.WEB_ORIGIN,
                "Content-Type": "application/json",
                Authorization: "Bearer " + a.token,
              },
              body: JSON.stringify(body),
            }),
          ),
        );
        assert.deepEqual(decisions.map((r) => r.status).sort(), [201, 409]);
        const history = (await call(url, b.token)).events;
        assert.deepEqual(
          history.map((e: { revision: number }) => e.revision),
          [1, 2, 3, 4, 5],
        );
        assert.equal(history[3].document_revision, 1);
        const ownEvent = url + "/" + report.id + "/events";
        await call(ownEvent, a.token, {
          ...assign,
          assignee: a.id,
          operation: randomUUID(),
        });
        await call(ownEvent, a.token, { ...respond, operation: randomUUID() });
        await call(
          ownEvent,
          a.token,
          { ...review, expectedRevision: 2, operation: randomUUID() },
          403,
        );
        await assert.rejects(
          db.query(
            "DELETE FROM safety_observation_events WHERE observation_id=$1",
            [original.id],
          ),
        );
        const exported = await call(site + "/export", a.token);
        assert.equal(exported.safety_observations.length, 2);
        assert.ok(!("photo_key" in exported.safety_observations[0]));
        assert.equal(exported.safety_observation_events.length, 7);
        await call(site + "/members/" + b.id + "/revoke", a.token, {});
        await call(url, b.token, undefined, 404);
        assert.equal((await read(b.token, original.id)).status, 404);
      },
    );
    await runCase(
      "issued meeting minutes preserve attendees, decisions and assigned actions through follow-up and reassignment",
      () => checkMeetings(call, db, company, a, b, c),
    );
    await runCase(
      "transmittals seal exact file revisions and recipients and preserve individual acknowledgment through recall",
      () => checkTransmittals(call, db, env.WEB_ORIGIN, company, a, b, c),
    );
    await runCase(
      "submittals freeze multi-document packages and require independent review of the current revision",
      () => checkSubmittals(call, db, company, a, b, c),
    );
    await runCase(
      "RFIs retain original scope and evidence through reassignment and independent closure",
      () => checkInformationRequests(call, db, company, a, b, c),
    );
    await runCase(
      "work permits require independent authority, current evidence and holder acknowledgment",
      () => workPermitAcceptance(call, db, company, a, b, c),
    );
    await runCase(
      "incident intake and investigations preserve source visibility, independent review and original evidence",
      async () => {
        const site =
          "/v1/projects/" +
          (
            await call("/v1/companies/" + company + "/projects", a.token, {
              name: "Incident acceptance",
            })
          ).id;
        const invite = await call(site + "/invitations", a.token, {
          email: b.email,
        });
        await call("/v1/join", b.token, { code: invite.code });
        const location = (
          await call(site + "/dimensions/locations", a.token, {
            name: "North approach",
          })
        ).id;
        const workPackage = (
          await call(site + "/dimensions/packages", a.token, {
            name: "Temporary access",
          })
        ).id;
        const earlier = {
          operation: randomUUID(),
          hazard: "Gate latch sticking",
          severity: "high",
          observedAt: "2025-04-02T08:10:00+05:30",
          immediateAction: "Reported to supervisor",
          location,
          package: workPackage,
        };
        const observation = await call(
          site + "/safety-observations",
          a.token,
          earlier,
        );
        const url = site + "/safety-incidents",
          photo = imageFixture("png", 141);
        const incident = {
          operation: randomUUID(),
          reference: "NM-014",
          category: "near_miss",
          observedAt: "2025-04-02T10:30:00+05:30",
          account: "Gate opened unexpectedly",
          actualImpact: "No contact with personnel",
          immediateAction: "Supervisor isolated the approach",
          photo,
          observation: observation.id,
          location,
          package: workPackage,
        };
        await call(url, b.token, incident, 400);
        await call(
          url,
          a.token,
          { ...incident, observedAt: "2025-04-02T07:10:00+05:30" },
          400,
        );
        await call(url, a.token, { ...incident, package: package_id }, 400);
        const [original, retry] = await Promise.all([
          call(url, a.token, incident),
          call(url, a.token, incident),
        ]);
        assert.deepEqual(original, retry);
        await call(
          url,
          a.token,
          { ...incident, actualImpact: "Different report" },
          409,
        );
        await call(
          url,
          a.token,
          { ...incident, operation: randomUUID(), reference: "nm-014" },
          409,
        );
        assert.equal((await call(url, b.token)).incidents.length, 0);
        const img = (token: string) =>
          fetch(env.WEB_ORIGIN + url + "/" + original.id + "/photo", {
            headers: { Authorization: "Bearer " + token },
          });
        assert.equal((await img(b.token)).status, 404);
        await call(url, c.token, undefined, 404);
        const originalBytes = await img(a.token);
        assert.equal(originalBytes.status, 200);
        assert.deepEqual(
          Buffer.from(await originalBytes.arrayBuffer()),
          Buffer.from(photo, "base64"),
        );
        const events = url + "/" + original.id + "/events",
          assign = {
            action: "assigned",
            operation: randomUUID(),
            expectedRevision: 0,
            note: "Interview gate crew",
            investigator: b.id,
            due: "2025-04-05",
          };
        await call(events, b.token, assign, 403);
        await call(events, a.token, { ...assign, due: "2025-04-01" }, 400);
        await call(events, a.token, assign);
        const assigned = (await call(url, b.token)).incidents[0];
        assert.equal(assigned.mine, true);
        assert.equal(assigned.own, false);
        assert.equal(assigned.observation_id, null);
        assert.equal(assigned.related_hazard, null);
        const officeRegister = await call(url, a.token);
        assert.equal(officeRegister.incidents[0].own, true);
        assert.equal(
          officeRegister.observations.find(
            (o: { id: string }) => o.id === observation.id,
          ).field_visible,
          true,
        );
        const fieldSource = await call(site + "/safety-observations", b.token, {
          ...earlier,
          operation: randomUUID(),
          hazard: "Field gate observation",
        });
        const sourceFlags = (await call(url, a.token)).observations;
        assert.equal(
          sourceFlags.find((o: { id: string }) => o.id === fieldSource.id)
            .field_visible,
          false,
        );
        const doc = await call(site + "/documents", a.token, {
          name: "Interview and inspection record",
          image: photo,
          expectedRevision: 0,
        });
        const findings = {
          operation: randomUUID(),
          action: "investigated",
          expectedRevision: 1,
          findings: "Latch did not engage",
          correctiveAction: "Replace latch and review the opening check",
          document: doc.id,
          documentRevision: 1,
        };
        await call(events, a.token, findings, 403);
        await call(events, b.token, { ...findings, documentRevision: 2 }, 400);
        await call(events, b.token, findings);
        await call(events, a.token, {
          operation: randomUUID(),
          action: "returned",
          expectedRevision: 2,
          note: "Include the second witness account",
        });
        await call(events, b.token, {
          ...findings,
          operation: randomUUID(),
          expectedRevision: 3,
          findings: "Both witnesses described the unlatched gate",
        });
        const review = {
          operation: randomUUID(),
          action: "reviewed",
          expectedRevision: 4,
          note: "Checked both witness accounts against the issued record",
        };
        await call(events, b.token, review, 403);
        const decide = (body: object) =>
          fetch(env.WEB_ORIGIN + events, {
            method: "POST",
            headers: {
              Origin: env.WEB_ORIGIN,
              "Content-Type": "application/json",
              Authorization: "Bearer " + a.token,
            },
            body: JSON.stringify(body),
          });
        const decisions = await Promise.all([
          decide(review),
          decide({ ...review, operation: randomUUID() }),
        ]);
        assert.deepEqual(decisions.map((r) => r.status).sort(), [201, 409]);
        const r = await call(url, a.token);
        assert.equal(r.incidents[0].status, "reviewed");
        assert.equal(r.incidents[0].related_hazard, earlier.hazard);
        assert.deepEqual(
          r.events.map((e: { action: string }) => e.action),
          ["assigned", "investigated", "returned", "investigated", "reviewed"],
        );
        const second = await call(url, b.token, {
          ...incident,
          operation: randomUUID(),
          reference: "PD-015",
          category: "property_damage",
          photo: undefined,
          observation: undefined,
        });
        const secondEvents = url + "/" + second.id + "/events";
        await call(secondEvents, a.token, {
          ...assign,
          investigator: a.id,
          operation: randomUUID(),
        });
        await call(secondEvents, a.token, {
          ...findings,
          operation: randomUUID(),
        });
        await call(
          secondEvents,
          a.token,
          { ...review, operation: randomUUID(), expectedRevision: 2 },
          403,
        );
        await assert.rejects(
          db.query("DELETE FROM safety_incident_events WHERE incident_id=$1", [
            original.id,
          ]),
        );
        const exported = await call(site + "/export", a.token);
        assert.equal(exported.safety_incidents.length, 2);
        assert.equal(exported.safety_incident_events.length, 7);
        assert.ok(!("photo_key" in exported.safety_incidents[0]));
        await call(site + "/members/" + b.id + "/revoke", a.token, {});
        assert.equal((await img(b.token)).status, 404);
      },
    );
    await runCase(
      "published activity dependencies preserve calendar versions, reject races and expose driving work to project members",
      async () => {
        const url = base + "/activity-network",
          row = {
            code: "BASE",
            name: "Set panels",
            task: task_id,
            calendar: "SITE",
            calendarRevision: 1,
            earliestStart: "2027-03-12",
            duration: 2,
            predecessors: [] as string[],
            expectedRevision: 0,
            reason: "Site plan",
            operation: randomUUID(),
          };
        await call(url, c.token, undefined, 404);
        await call(url, b.token, row, 403);
        assert.deepEqual(
          await call(url, a.token, row),
          await call(url, a.token, row),
        );
        await call(url, a.token, { ...row, name: "Modified retry" }, 409);
        const post = (values: Partial<typeof row>) => ({
          ...row,
          operation: randomUUID(),
          ...values,
        });
        await call(
          url,
          a.token,
          post({ code: "NEXT", predecessors: ["BASE"] }),
        );
        await call(
          url,
          a.token,
          post({ code: "SIDE", duration: 1, predecessors: ["BASE"] }),
        );
        await call(
          url,
          a.token,
          post({ code: "END", duration: 0, predecessors: ["NEXT", "SIDE"] }),
        );
        const register = await call(url, b.token);
        assert.equal(register.manager, false);
        assert.equal(register.finish, "2027-03-17");
        assert.equal(register.activities[0].task, "Install panels");
        assert.deepEqual(
          register.dates.map((d: any) => [
            d.code,
            d.earlyFinish,
            d.float,
            d.drivesFinish,
          ]),
          [
            ["BASE", "2027-03-14", 0, true],
            ["NEXT", "2027-03-17", 0, true],
            ["SIDE", "2027-03-16", 1, false],
            ["END", "2027-03-17", 0, true],
          ],
        );
        await call(
          url,
          a.token,
          post({ expectedRevision: 1, predecessors: ["END"] }),
          400,
        );
        await call(
          url,
          a.token,
          post({ code: "BAD", task: randomUUID() }),
          400,
        );
        await call(
          url,
          a.token,
          post({ code: "BAD", predecessors: ["MISSING"] }),
          400,
        );
        await call(
          url,
          a.token,
          post({ code: "BAD", calendarRevision: 99 }),
          400,
        );
        await call(
          url,
          a.token,
          post({ code: "BAD", earliestStart: "9999-12-31" }),
          400,
        );
        await call(
          url,
          a.token,
          post({ calendarRevision: 2, expectedRevision: 1 }),
        );
        await call(url, a.token, post({ expectedRevision: 1 }), 409);
        const revised = await call(url, a.token);
        assert.equal(
          revised.dates.find((d: any) => d.code === "BASE").earlyFinish,
          "2027-03-13",
        );
        assert.equal(revised.finish, "2027-03-16");
        assert.equal(revised.history.length, 5);
        await call(base + "/calendars", a.token, {
          code: "WEST",
          name: "Pacific site",
          timeZone: "America/Los_Angeles",
          expectedRevision: 0,
          workingDays: [1, 2, 3, 4, 5],
          exceptions: [],
          reason: "Separate workfront",
          operation: randomUUID(),
        });
        await call(
          url,
          a.token,
          post({ calendar: "WEST", expectedRevision: 2 }),
          400,
        );
        await call(
          url,
          a.token,
          post({ code: "Z", calendar: "WEST", predecessors: ["BASE"] }),
          400,
        );
        const events = await db.query(
          "SELECT details->>'code' AS code,revision FROM audit WHERE project_id=$1 AND action='planning.activity.revised' ORDER BY revision,code",
          [p],
        );
        assert.equal(events.rowCount, 5);
        assert.deepEqual(events.rows.at(-1), { code: "BASE", revision: 2 });
        assert.equal(
          (await call(base + "/export", a.token)).activity_revisions.length,
          5,
        );
        await assert.rejects(
          db.query("DELETE FROM activity_revisions WHERE project_id=$1", [p]),
        );
        for (const code of ["X", "Y"]) await call(url, a.token, post({ code }));
        const responses = await Promise.all(
          [
            ["X", "Y"],
            ["Y", "X"],
          ].map(([code, pred]) =>
            fetch(env.WEB_ORIGIN + url, {
              method: "POST",
              headers: {
                Origin: env.WEB_ORIGIN,
                "Content-Type": "application/json",
                Authorization: "Bearer " + a.token,
              },
              body: JSON.stringify(
                post({ expectedRevision: 1, code, predecessors: [pred] }),
              ),
            }),
          ),
        );
        assert.deepEqual(responses.map((r) => r.status).sort(), [201, 400]);
        assert.match(
          await responses.find((r) => r.status === 400)!.text(),
          /cycle/,
        );
      },
    );
    await runCase(
      "schedule baselines require independent review of an unchanged plan and preserve approved dates",
      async () => {
        const reviewer = await account("planning-reviewer");
        const invite = await call(base + "/invitations", a.token, {
          email: reviewer.email,
          role: "manager",
        });
        await call("/v1/join", reviewer.token, { code: invite.code });
        const url = base + "/activity-network",
          submit = url + "/baselines",
          reviews = submit + "/reviews";
        const graph = await call(url, a.token);
        const proposal = {
          operation: randomUUID(),
          name: "Initial site sequence",
          reason: "Planned start",
          networkHash: graph.networkHash,
        };
        const finishIndicator = async () =>
          (await call(base + "/portfolio", a.token)).find(
            (row: { id: string }) => row.id === p,
          );
        const unapproved = await finishIndicator();
        assert.equal(unapproved.baseline_version, null);
        assert.equal(unapproved.finish_variance_days, null);
        assert.equal(unapproved.forecast_finish, graph.finish);
        await call(submit, c.token, proposal, 404);
        await call(submit, b.token, proposal, 403);
        const [first, replay] = await Promise.all([
          call(submit, a.token, proposal),
          call(submit, a.token, proposal),
        ]);
        assert.deepEqual(first, { version: 1 });
        assert.deepEqual(first, replay);
        await call(submit, a.token, { ...proposal, name: "changed" }, 409);
        await call(
          submit,
          a.token,
          { ...proposal, operation: randomUUID() },
          409,
        );
        assert.deepEqual((await call(url, b.token)).baselines, []);
        const decision = {
          version: 1,
          operation: randomUUID(),
          reason: "Reviewed dates",
          decision: "approved",
        };
        await call(reviews, a.token, decision, 403);
        await call(reviews, b.token, decision, 403);
        await call(reviews, c.token, decision, 404);
        const revise = (duration: number, expectedRevision: number) =>
          call(url, a.token, {
            code: "BASE",
            name: "Set panels",
            task: task_id,
            calendar: "SITE",
            calendarRevision: 2,
            earliestStart: "2027-03-12",
            duration,
            predecessors: [],
            expectedRevision,
            reason: "Updated duration",
            operation: randomUUID(),
          });
        await revise(4, 2);
        await call(reviews, reviewer.token, decision, 409);
        await call(
          submit,
          a.token,
          { ...proposal, operation: randomUUID() },
          409,
        );
        await call(reviews, reviewer.token, {
          ...decision,
          decision: "returned",
          reason: "Recalculate the plan",
        });
        const current = await call(url, a.token);
        assert.equal(current.baselines[0].status, "returned");
        const second = {
          ...proposal,
          operation: randomUUID(),
          networkHash: current.networkHash,
        };
        assert.equal((await call(submit, a.token, second)).version, 2);
        const approve = { ...decision, version: 2, operation: randomUUID() };
        await Promise.all([
          call(reviews, reviewer.token, approve),
          call(reviews, reviewer.token, approve),
        ]);
        await call(
          reviews,
          reviewer.token,
          { ...approve, decision: "returned" },
          409,
        );
        await revise(6, 3);
        const after = await call(url, b.token);
        assert.equal(after.baselines.length, 1);
        const baseline = after.baselines[0];
        assert.equal(baseline.finish, current.finish);
        assert.notEqual(after.finish, baseline.finish);
        const indicator = await finishIndicator();
        assert.equal(indicator.forecast_finish, after.finish);
        assert.equal(indicator.baseline_version, baseline.version);
        assert.equal(indicator.baseline_finish, baseline.finish);
        assert.equal(
          indicator.finish_variance_days,
          (Date.parse(after.finish) - Date.parse(baseline.finish)) / 86400000,
        );
        assert.equal(baseline.can_review, false);
        assert.equal(baseline.reviewer, "planning-reviewer");
        const pinned = baseline.activities.find(
          (x: { code: string }) => x.code === "BASE",
        );
        assert.equal(pinned.revision, 3);
        assert.equal(pinned.duration, 4);
        assert.equal(pinned.calendar_revision, 2);
        const historyUrl = base + "/field-history";
        const { baselines: historic } = await call(historyUrl, a.token);
        const [approvedBaseline, returnedBaseline] = historic;
        assert.deepEqual(
          [
            approvedBaseline.version,
            approvedBaseline.effective,
            approvedBaseline.finish,
            approvedBaseline.reviewer,
          ],
          [2, true, baseline.finish, baseline.reviewer],
        );
        assert.deepEqual(
          [
            returnedBaseline.status,
            returnedBaseline.effective,
            returnedBaseline.activities,
          ],
          ["returned", false, null],
        );
        const activityAtApproval = approvedBaseline.activities.find(
          (activity: { code: string }) => activity.code === "BASE",
        );
        assert.deepEqual(
          [
            activityAtApproval.revision,
            activityAtApproval.finish,
            activityAtApproval.calendar_revision,
          ],
          [pinned.revision, pinned.earlyFinish, pinned.calendar_revision],
        );
        const baselineAt = async (at: string) =>
          (await call(historyUrl + "?at=" + encodeURIComponent(at), a.token))
            .baselines;
        const beforeReview = await baselineAt(returnedBaseline.submitted_at);
        assert.equal(beforeReview.length, 1);
        assert.deepEqual(
          [
            beforeReview[0].status,
            beforeReview[0].reviewer,
            beforeReview[0].review_reason,
            beforeReview[0].effective,
          ],
          ["submitted", null, null, false],
        );
        assert.deepEqual(
          (await baselineAt(approvedBaseline.submitted_at)).map(
            (b: { status: string }) => b.status,
          ),
          ["submitted", "returned"],
        );
        assert.deepEqual(
          await baselineAt(approvedBaseline.reviewed_at),
          historic,
        );
        assert.equal(
          pinned.earlyFinish,
          current.dates.find((x: { code: string }) => x.code === "BASE")
            .earlyFinish,
        );
        await assert.rejects(
          db.query(
            "DELETE FROM schedule_baseline_reviews WHERE project_id=$1",
            [p],
          ),
        );
        await assert.rejects(
          db.query(
            "UPDATE schedule_baselines SET name='changed' WHERE project_id=$1",
            [p],
          ),
        );
        const exported = await call(base + "/export", a.token);
        assert.equal(exported.schedule_baselines.length, 2);
        assert.equal(exported.schedule_baseline_reviews.length, 2);
        assert.equal(
          exported.audit.filter((r: { action: string }) =>
            r.action.startsWith("planning.baseline."),
          ).length,
          4,
        );
      },
    );
    await runCase(
      "what-if schedules preserve original inputs and approvals while recalculating dates, float and drivers",
      async () => {
        const graphUrl = base + "/activity-network",
          url = graphUrl + "/scenarios";
        const before = await call(graphUrl, a.token);
        const side = before.activities.find(
          (x: { code: string }) => x.code === "SIDE",
        );
        const row = {
          name: "Parallel work delay",
          reason: "Survey crew arrives later",
          networkHash: before.networkHash,
          operation: randomUUID(),
          changes: [
            { code: "SIDE", earliestStart: "2027-04-12", duration: 8 },
            { code: "NEXT", earliestStart: "2027-03-14", duration: 1 },
          ],
        };
        await call(url, b.token, row, 403);
        await call(url, c.token, row, 404);
        await call(
          url,
          a.token,
          { ...row, changes: [row.changes[0], row.changes[0]] },
          400,
        );
        await call(
          url,
          a.token,
          { ...row, changes: [{ ...row.changes[0], code: "UNKNOWN" }] },
          400,
        );
        await call(
          url,
          a.token,
          {
            ...row,
            changes: [
              {
                code: side.code,
                earliestStart: side.earliest_start,
                duration: side.duration,
              },
            ],
          },
          400,
        );
        await call(url, a.token, { ...row, networkHash: "0".repeat(64) }, 409);
        await call(
          url,
          a.token,
          {
            ...row,
            changes: [{ ...row.changes[0], earliestStart: "9999-12-31" }],
          },
          400,
        );
        const [one, two] = await Promise.all([
          call(url, a.token, row),
          call(url, a.token, { ...row, changes: [...row.changes].reverse() }),
        ]);
        assert.deepEqual(one, two);
        await call(url, a.token, { ...row, name: "Changed" }, 409);
        const saved = await call(url + "/" + one.id, a.token);
        assert.equal(saved.original_finish, before.finish);
        assert.equal(saved.simulated_finish, "2027-04-21");
        const affected = saved.results.find(
          (x: { code: string }) => x.code === "SIDE",
        );
        assert.equal(affected.duration, side.duration);
        assert.equal(affected.before.drivesFinish, false);
        assert.equal(affected.after.drivesFinish, true);
        assert.equal(affected.after.float, 0);
        assert.ok(affected.before.float > 0);
        assert.deepEqual(
          saved.results.find((x: { code: string }) => x.code === "END").after
            .drivers,
          ["SIDE"],
        );
        const after = await call(graphUrl, a.token);
        for (const k of [
          "activities",
          "dates",
          "history",
          "baselines",
          "networkHash",
          "finish",
        ])
          assert.deepEqual(after[k], before[k]);
        assert.equal(after.scenarios.length, 1);
        assert.deepEqual((await call(graphUrl, b.token)).scenarios, []);
        await call(url + "/" + one.id, b.token, undefined, 403);
        await call(url + "/" + one.id, c.token, undefined, 404);
        await call(url + "/" + randomUUID(), a.token, undefined, 404);
        await assert.rejects(
          db.query("DELETE FROM schedule_scenarios WHERE id=$1", [one.id]),
        );
        const exported = await call(base + "/export", a.token);
        assert.equal(exported.schedule_scenarios.length, 1);
        assert.equal(
          exported.audit.filter(
            (r: { action: string }) => r.action === "planning.scenario.saved",
          ).length,
          1,
        );
      },
    );
    await runCase(
      "work orders commit exact costs once, within the current BOQ and active contractor authority",
      async () => {
        const pid = (
          await call("/v1/companies/" + company + "/projects", a.token, {
            name: "Contract allocation",
          })
        ).id;
        const root = "/v1/projects/" + pid,
          path = root + "/work-orders";
        const manager2 = c; // A second authenticated manager assigned only to this test project.
        const invitation = await call(root + "/invitations", a.token, {
          role: "manager",
          email: manager2.email,
        });
        await call("/v1/join", manager2.token, { code: invitation.code });
        assert.equal((await call(root, manager2.token)).role, "manager");
        const pkg = (
          await call(root + "/dimensions/packages", a.token, {
            name: "Substructure",
          })
        ).id;
        const profile = {
          code: "NC",
          name: "North Civil",
          trade: "Earthworks",
          active: true,
          expectedRevision: 0,
          operation: randomUUID(),
        };
        const contractor = (await call(root + "/contractors", a.token, profile))
          .id;
        const items = [
          {
            code: "EARTH",
            description: "Excavate",
            quantity: "2.000",
            unit: "m³",
            rate: "90.00",
          },
          {
            code: "HAUL",
            description: "Dispose",
            quantity: "2.000",
            unit: "t",
            rate: "10.12",
          },
        ];
        const baseline = {
          expectedRevision: 0,
          operation: randomUUID(),
          currency: "INR",
          items,
        };
        await call(root + "/boq", a.token, baseline);
        const draft = {
          operation: randomUUID(),
          reference: "WO-A",
          contractor,
          contractorRevision: 1,
          package: pkg,
          revision: 1,
          scope: "North bay",
          lines: [
            { code: "EARTH", quantity: "1.375", rate: "100.0400" },
            { code: "HAUL", quantity: "1.000", rate: "10.1250" },
          ],
        };
        await call(path, a.token, draft, 409);
        await call(root + "/boq/1/approve", a.token, {}, 403);
        await call(root + "/boq/1/approve", manager2.token, {});
        await call(path, b.token, draft, 404);
        await call(base + "/work-orders", b.token, undefined, 403);
        await call(path, a.token, { ...draft, package: package_id }, 400);
        await call(
          path,
          a.token,
          { ...draft, lines: [draft.lines[0], draft.lines[0]] },
          400,
        );
        await call(
          path,
          a.token,
          {
            ...draft,
            lines: [draft.lines[0], { ...draft.lines[1], code: "MISSING" }],
          },
          409,
        );
        assert.equal((await call(path, a.token)).orders.length, 0);
        const [one, replay] = await Promise.all([
          call(path, a.token, draft),
          call(path, a.token, draft),
        ]);
        assert.deepEqual(one, replay);
        await call(path, a.token, { ...draft, scope: "Altered" }, 409);
        const two = await call(path, manager2.token, {
          ...draft,
          reference: "WO-B",
          operation: randomUUID(),
        });
        assert.deepEqual((await call(path, a.token)).totals, []);
        async function issue(id: string, token: string) {
          const res = await fetch(
            env.WEB_ORIGIN + path + "/" + id + "/decision",
            {
              method: "POST",
              headers: {
                Origin: env.WEB_ORIGIN,
                "Content-Type": "application/json",
                Authorization: "Bearer " + token,
              },
              body: JSON.stringify({ decision: "issued" }),
            },
          );
          return res.status;
        }
        const outcomes = await Promise.all([
          issue(one.id, a.token),
          issue(two.id, manager2.token),
        ]);
        assert.deepEqual([...outcomes].sort(), [201, 409]);
        const [winner, other, issuer] =
          outcomes[0] === 201 ? [one, two, a] : [two, one, manager2];
        await call(path + "/" + winner.id + "/decision", issuer.token, {
          decision: "issued",
        });
        await call(
          path + "/" + other.id + "/decision",
          a.token,
          { decision: "withdrawn" },
          400,
        );
        await call(path + "/" + other.id + "/decision", a.token, {
          decision: "withdrawn",
          reason: "Remaining quantity allocated",
        });
        await call(
          path + "/" + other.id + "/decision",
          a.token,
          { decision: "issued" },
          409,
        );
        const ledger = await call(path, a.token);
        assert.deepEqual(ledger.totals, [
          { currency: "INR", amount: "147.69" },
        ]);
        assert.equal(
          ledger.items.find((l: { code: string }) => l.code === "EARTH")
            .remaining,
          "0.625",
        );
        const residual = {
          ...draft,
          reference: "WO-C",
          operation: randomUUID(),
          lines: [{ ...draft.lines[0], quantity: "0.625" }],
        };
        const pending = await call(path, a.token, residual);
        await call(root + "/contractors", a.token, {
          ...profile,
          operation: randomUUID(),
          expectedRevision: 1,
          active: false,
        });
        await call(
          path + "/" + pending.id + "/decision",
          a.token,
          { decision: "issued" },
          409,
        );
        await call(root + "/contractors", a.token, {
          ...profile,
          operation: randomUUID(),
          expectedRevision: 2,
          name: "North Civil Ltd",
        });
        const newer = await call(path, a.token, {
          ...residual,
          contractorRevision: 3,
          reference: "WO-D",
          operation: randomUUID(),
        });
        await call(root + "/boq", a.token, {
          ...baseline,
          expectedRevision: 1,
          operation: randomUUID(),
          items: items.map((l) => ({ ...l, rate: "200" })),
        });
        await call(root + "/boq/2/approve", manager2.token, {});
        await call(
          path + "/" + newer.id + "/decision",
          a.token,
          { decision: "issued" },
          409,
        );
        const after = await call(path, a.token);
        const issued = after.orders.find(
          (x: { id: string }) => x.id === winner.id,
        );
        assert.equal(issued.contractor, "North Civil");
        assert.equal(issued.lines[0].rate, "100.0400");
        assert.equal(issued.total, "147.69");
        assert.equal(after.items[0].remaining, "0.625");
        assert.equal(
          (await call(root + "/export", a.token)).work_order_decisions.length,
          2,
        );
        await assert.rejects(
          db.query("UPDATE work_order_lines SET rate=9 WHERE order_id=$1", [
            winner.id,
          ]),
        );
        await assert.rejects(
          db.query(
            "INSERT INTO work_order_lines(project_id,order_id,code,description,unit,quantity,rate) VALUES($1,$2,'EXTRA','Late addition','m',1,9)",
            [pid, winner.id],
          ),
          { code: "23514" },
        );
        assert.equal(
          (
            await db.query(
              "SELECT count(*) FROM audit WHERE project_id=$1 AND action='work-order.issued'",
              [pid],
            )
          ).rows[0].count,
          "1",
        );
      },
    );
    const photo = imageFixture();
    const body = {
      operation: randomUUID(),
      work_date: "2026-12-06",
      task_id,
      quantity: "2.125",
      notes: "East elevation, first bay.",
      photo,
    };
    let reportId = "";
    await runCase(
      "validation, rollback, assignment checks and concurrent idempotent photo submission",
      async () => {
        const before = (await call(base, a.token)).audit.length;
        await call(
          base + "/tasks",
          a.token,
          { ...task, location_id: randomUUID() },
          400,
        );
        await call(base + "/reports", a.token, body, 403);
        await call(base + "/reports", b.token, { ...body, quantity: "0" }, 400);
        await call(
          base + "/reports",
          b.token,
          {
            ...body,
            photo: Buffer.from("invalid source image").toString("base64"),
          },
          400,
        );
        assert.equal((await call(base, a.token)).audit.length, before);
        const [r1, r2] = await Promise.all([
          call(base + "/reports", b.token, body),
          call(base + "/reports", b.token, body),
        ]);
        reportId = r1.id;
        assert.equal(r1.id, r2.id);
        await call(
          base + "/reports",
          b.token,
          { ...body, quantity: "2.126" },
          409,
        );
        const view = await call(base, a.token);
        assert.equal(view.reports.length, 1);
        assert.equal(Number(view.tasks[0].approved), 0);
        const photoPath = base + "/reports/" + reportId + "/photo";
        await call(photoPath, c.token, undefined, 404);
        const downloaded = await fetch(env.WEB_ORIGIN + photoPath, {
          headers: { Authorization: "Bearer " + a.token },
        });
        assert.equal(
          createHash("sha256")
            .update(Buffer.from(await downloaded.arrayBuffer()))
            .digest("hex"),
          view.reports[0].photo_hash,
        );
      },
    );
    await runCase(
      "review permissions, decimal totals, stale decision and immutable history",
      async () => {
        const route = base + "/reports/" + reportId + "/review",
          approve = { decision: "approved", version: 1 };
        await call(route, b.token, approve, 403);
        await Promise.all([
          call(route, a.token, approve),
          call(route, a.token, approve),
        ]);
        await call(
          route,
          a.token,
          { decision: "returned", reason: "Late review", version: 1 },
          409,
        );
        const second = (
          await call(base + "/reports", b.token, {
            ...body,
            operation: randomUUID(),
          })
        ).id;
        await call(
          base + "/reports/" + second + "/review",
          a.token,
          { decision: "returned", reason: "", version: 1 },
          400,
        );
        await call(base + "/reports/" + second + "/review", a.token, {
          decision: "returned",
          reason: "Confirm bay",
          version: 1,
        });
        const view = await call(base, a.token);
        assert.equal(view.tasks[0].approved, "2.125");
        assert.equal(
          view.audit.filter(
            (x: { action: string }) => x.action === "report.approved",
          ).length,
          1,
        );
        await assert.rejects(
          db.query("UPDATE reports SET notes='modified' WHERE id=$1", [
            reportId,
          ]),
          /Immutable/,
        );
        await assert.rejects(
          db.query("DELETE FROM reviews WHERE report_id=$1", [reportId]),
          /Immutable/,
        );
        await assert.rejects(
          db.query("DELETE FROM audit WHERE entity=$1", [reportId]),
          /Immutable/,
        );
      },
    );
    await runCase(
      "measurement book requires approved evidence and BOQ, enforces independent review and quantity ceilings",
      async () => {
        const path = base + "/measurements",
          boq = base + "/boq";
        const item = {
          code: "ENV",
          description: "Installed panels",
          unit: "m²",
          quantity: "1.600",
          rate: "125.00",
        };
        await call(boq, a.token, {
          operation: randomUUID(),
          expectedRevision: 3,
          currency: "INR",
          items: [item],
        });
        const entry = {
          report: reportId,
          revision: 4,
          code: "ENV",
          quantity: "1.250",
          particulars: "Bay E1, 2.5 m by 0.5 m",
          operation: randomUUID(),
        };
        await call(path, b.token, entry, 409);
        const approvalGrant = await call(base + "/invitations", a.token, {
          role: "manager",
          email: c.email,
        });
        await call("/v1/join", c.token, { code: approvalGrant.code });
        await call(boq + "/4/approve", c.token, {});
        await call(base + "/members/" + c.id + "/revoke", a.token, {});
        await call(path, c.token, undefined, 404);
        await call(path, a.token, entry, 403);
        await call(path, b.token, { ...entry, quantity: "1.601" }, 409);
        const fieldBook = await call(path, b.token);
        assert.equal(fieldBook.baseline.revision, 4);
        assert.equal(fieldBook.baseline.items[0].rate, undefined);
        const [first, replay] = await Promise.all([
          call(path, b.token, entry),
          call(path, b.token, entry),
        ]);
        assert.deepEqual(first, replay);
        await call(path, b.token, { ...entry, quantity: "0.125" }, 409);
        const second = await call(path, b.token, {
          ...entry,
          operation: randomUUID(),
        });
        const approve = { decision: "approved" };
        await call(path + "/" + first.id + "/review", b.token, approve, 403);
        const reviews = await Promise.all(
          [first.id, second.id].map(async (id) => {
            const res = await fetch(
              env.WEB_ORIGIN + path + "/" + id + "/review",
              {
                method: "POST",
                headers: {
                  Authorization: "Bearer " + a.token,
                  Origin: env.WEB_ORIGIN,
                  "Content-Type": "application/json",
                },
                body: JSON.stringify(approve),
              },
            );
            return { id, status: res.status };
          }),
        );
        assert.deepEqual(reviews.map((r) => r.status).sort(), [201, 409]);
        const approved = reviews.find((r) => r.status === 201)!.id,
          rejected = reviews.find((r) => r.status === 409)!.id;
        await call(path + "/" + approved + "/review", a.token, approve);
        await call(path + "/" + rejected + "/review", a.token, {
          decision: "returned",
          reason: "Use the remaining measured quantity.",
        });
        const records = (await call(path, a.token)).records;
        assert.deepEqual(
          records.map((x: { status: string }) => x.status).sort(),
          ["approved", "returned"],
        );
        await assert.rejects(
          db.query("DELETE FROM measurements WHERE id=$1", [approved]),
          /Immutable/,
        );
        await assert.rejects(
          db.query(
            "UPDATE measurement_reviews SET reason='changed' WHERE measurement_id=$1",
            [approved],
          ),
          /Immutable/,
        );
      },
    );
    await runCase(
      "contract schedules distinguish missing terms, retain precise cumulative cents and respect caps",
      async () => {
        const quote = async (
          rates: Record<string, string>,
          before: string,
          current: string,
        ) =>
          (
            await db.query(
              "SELECT * FROM contract_withholdings_v1(jsonb_populate_record(NULL::work_orders,$1),$2,$3)",
              [JSON.stringify(rates), before, current],
            )
          ).rows[0];
        assert.deepEqual(await quote({}, "0", "100.00"), {
          retained: null,
          deducted: null,
          net: null,
        });
        assert.deepEqual(
          await quote(
            { retention_percent: "0", deduction_percent: "0" },
            "0",
            "100.00",
          ),
          { retained: "0.00", deducted: "0.00", net: "100.00" },
        );
        const terms = { retention_percent: "50", deduction_percent: "50" };
        assert.deepEqual(await quote(terms, "0.00", "0.01"), {
          retained: "0.01",
          deducted: "0.00",
          net: "0.00",
        });
        assert.deepEqual(await quote(terms, "0.01", "0.01"), {
          retained: "0.00",
          deducted: "0.01",
          net: "0.00",
        });
        assert.deepEqual(
          await quote({ ...terms, retention_cap: "0.00" }, "0.00", "0.02"),
          { retained: "0.00", deducted: "0.01", net: "0.01" },
        );
        assert.deepEqual(
          await quote(
            { retention_percent: "100", deduction_percent: "100" },
            "0",
            "9007199254740993.49",
          ),
          { retained: "9007199254740993.49", deducted: "0.00", net: "0.00" },
        );
      },
    );
    let pendingBill: string;
    await runCase(
      "RA bills value approved allocations at issued rates and require independent review",
      async () => {
        const path = base + "/contractor-bills",
          orders = base + "/work-orders";
        const contract = await call(base + "/contractors", a.token, {
          operation: randomUUID(),
          expectedRevision: 0,
          code: "ENV",
          name: "Envelope Works",
          trade: "Cladding",
          active: true,
        });
        const draft = {
          operation: randomUUID(),
          reference: "WO-ENV",
          contractor: contract.id,
          contractorRevision: 1,
          package: package_id,
          revision: 4,
          scope: "Envelope installation",
          withholding: {
            retentionPercent: "10",
            retentionCap: "7.50",
            deductionPercent: "5",
            basis: "Clause 4 · shared facilities",
          },
          lines: [{ code: "ENV", quantity: "1.250", rate: "100.0050" }],
        };
        await call(
          orders,
          a.token,
          {
            ...draft,
            withholding: { ...draft.withholding, retentionPercent: "100.001" },
          },
          400,
        );
        const order = await call(orders, a.token, draft);
        const records = (await call(base + "/measurements", a.token)).records;
        const measurement = records.find(
          (m: { status: string }) => m.status === "approved",
        ).id;
        const returned = records.find(
          (m: { status: string }) => m.status === "returned",
        ).id;
        const submit = {
          operation: randomUUID(),
          order: order.id,
          reference: "RA-01",
          note: "Allocated to the envelope contractor from a site-verified measurement",
          allocations: [{ measurement, quantity: "0.500" }],
        };
        await call(path, a.token, submit, 409);
        await call(orders + "/" + order.id + "/decision", a.token, {
          decision: "issued",
        });
        await call(path, b.token, submit, 403);
        await call(path, c.token, undefined, 404);
        await call(
          path,
          a.token,
          {
            ...submit,
            allocations: [{ measurement: returned, quantity: "0.5" }],
          },
          409,
        );
        await call(
          path,
          a.token,
          { ...submit, allocations: [{ measurement, quantity: "1.251" }] },
          409,
        );
        const wrongPackage = await call(
          base + "/dimensions/packages",
          a.token,
          { name: "Finishes" },
        );
        const wrong = await call(orders, a.token, {
          ...draft,
          operation: randomUUID(),
          reference: "WO-FIN",
          package: wrongPackage.id,
          lines: [{ ...draft.lines[0], quantity: "0.350" }],
        });
        await call(orders + "/" + wrong.id + "/decision", a.token, {
          decision: "issued",
        });
        await call(path, a.token, { ...submit, order: wrong.id }, 409);
        const preview = await call(path + "/preview", a.token, submit);
        assert.equal(preview.current, "50.00");
        assert.equal(preview.previous, "0.00");
        assert.equal((await call(path, a.token)).bills.length, 0);
        const [one, replay] = await Promise.all([
          call(path, a.token, { ...submit, preview: preview.token }),
          call(path, a.token, submit),
        ]);
        assert.deepEqual(one, replay);
        await call(path, a.token, { ...submit, note: "Changed" }, 409);
        const stale = await call(path, a.token, {
          ...submit,
          reference: "RA-02",
          operation: randomUUID(),
        });
        await call(
          path + "/" + one.id + "/review",
          a.token,
          { decision: "accepted" },
          403,
        );
        const inv = await call(base + "/invitations", a.token, {
          role: "manager",
          email: c.email,
        });
        await call("/v1/join", c.token, { code: inv.code });
        await call(path + "/" + one.id + "/review", c.token, {
          decision: "accepted",
        });
        await call(path + "/" + one.id + "/review", c.token, {
          decision: "accepted",
        });
        await call(
          path + "/" + stale.id + "/review",
          c.token,
          { decision: "accepted" },
          409,
        );
        await call(path + "/" + stale.id + "/review", c.token, {
          decision: "returned",
          reason: "Refresh the prior valuation",
        });
        await call(
          path,
          a.token,
          {
            ...submit,
            reference: "RA-03",
            operation: randomUUID(),
            preview: preview.token,
          },
          409,
        );
        await assert.rejects(
          db.query(
            "INSERT INTO contractor_bill_reviews(project_id,bill_id,decision,reason,reviewer) VALUES($1,$2,'accepted','',$3)",
            [p, one.id, a.id],
          ),
          { code: "23514" },
        );
        const two = await call(path, a.token, {
          ...submit,
          reference: "RA-03",
          operation: randomUUID(),
        });
        await call(path + "/" + two.id + "/review", c.token, {
          decision: "accepted",
        });
        const ledger = await call(path, a.token);
        const latest = ledger.bills.find(
          (bill: { id: string }) => bill.id === two.id,
        );
        assert.deepEqual(
          [
            latest.previous_gross,
            latest.current_gross,
            latest.cumulative_gross,
          ],
          ["50.00", "50.01", "100.01"],
        );
        assert.equal(latest.allocations[0].measurement, measurement);
        assert.deepEqual(
          [latest.retained, latest.deducted, latest.net],
          ["2.50", "2.38", "45.13"],
        );
        const firstBill = ledger.bills.find(
          (b: { id: string }) => b.id === one.id,
        );
        assert.deepEqual(
          [firstBill.retained, firstBill.deducted, firstBill.net],
          ["5.00", "2.25", "42.75"],
        );
        await checkContractorExpenditure(
          call,
          env.WEB_ORIGIN,
          base,
          a,
          c,
          one.id,
        );
        assert.equal(
          ledger.evidence.find(
            (row: { order_id: string }) => row.order_id === order.id,
          ).evidence_remaining,
          "0.250",
        );
        await call(
          path,
          a.token,
          {
            ...submit,
            operation: randomUUID(),
            reference: "RA-04",
            allocations: [{ measurement, quantity: "0.251" }],
          },
          409,
        );
        pendingBill = (
          await call(path, c.token, {
            ...submit,
            operation: randomUUID(),
            reference: "RA-04",
            allocations: [{ measurement, quantity: "0.250" }],
          })
        ).id;
        await assert.rejects(
          db.query(
            "UPDATE contractor_bill_allocations SET quantity=1 WHERE bill_id=$1",
            [one.id],
          ),
        );
        assert.equal(
          (await call(base + "/export", a.token)).contractor_bills.length,
          4,
        );
        await call(base + "/members/" + c.id + "/revoke", a.token, {});
      },
    );
    await runCase(
      "correction replaces approved quantity once and keeps the previous report",
      async (correctionTest) => {
        const corrected = (
          await call(base + "/reports", b.token, {
            ...body,
            corrects: reportId,
            operation: randomUUID(),
            quantity: "1.375",
          })
        ).id;
        assert.equal((await call(base, a.token)).tasks[0].approved, "2.125");
        const progress = base + "/activity-network/field-progress";
        const pendingCorrection = await call(progress, b.token);
        assert.equal(pendingCorrection.tasks[0].approved, "2.125");
        assert.deepEqual(
          pendingCorrection.tasks[0].reports.map((r: { id: string }) => r.id),
          [reportId],
        );
        await call(base + "/reports/" + corrected + "/review", a.token, {
          decision: "approved",
          version: 1,
        });
        const view = await call(base, a.token);
        assert.equal(view.tasks[0].approved, "1.375");
        await correctionTest.test(
          "historical field quantities follow the recorded review and replacement instants",
          async () => {
            const endpoint = base + "/field-history";
            const snapshot = (at: string) =>
              call(endpoint + "?at=" + encodeURIComponent(at), a.token);
            const latest = await call(endpoint, a.token);
            const find = (snap: typeof latest, id: string) =>
              snap.reports.find((r: { id: string }) => r.id === id);
            const original = find(latest, reportId),
              replacement = find(latest, corrected);
            assert.deepEqual(
              [original.status, original.replaced_by, original.replaced_at],
              ["superseded", corrected, replacement.reviewed_at],
            );
            assert.deepEqual(
              [replacement.status, replacement.corrects],
              ["approved", reportId],
            );
            const first = await snapshot(original.submitted_at);
            assert.deepEqual(
              [
                find(first, reportId).status,
                find(first, reportId).reviewer,
                first.tasks.find((t: { id: string }) => t.id === task_id)
                  .approved,
              ],
              ["submitted", null, "0.000"],
            );
            assert.equal(find(first, corrected), undefined);
            const prior = await snapshot(replacement.submitted_at);
            assert.deepEqual(
              [
                find(prior, reportId).status,
                find(prior, reportId).replaced_by,
                find(prior, corrected).status,
              ],
              ["approved", null, "submitted"],
            );
            assert.equal(
              prior.tasks.find((t: { id: string }) => t.id === task_id)
                .approved,
              "2.125",
            );
            assert.deepEqual(
              (await snapshot(replacement.reviewed_at)).tasks,
              latest.tasks,
            );
            assert.equal((await snapshot("2000-01-01T00:00:00Z")).total, 0);
            await call(
              endpoint + "?at=2999-01-01T00:00:00Z",
              a.token,
              undefined,
              400,
            );
            await call(endpoint + "?at=invalid", a.token, undefined, 400);
            await call(endpoint, b.token, undefined, 403);
            await call(endpoint, "", undefined, 401);
            const client = await db.connect();
            try {
              await client.query("BEGIN");
              // Twenty-six entries share an instant so the stable ID tie-break crosses the page boundary.
              await client.query(
                `INSERT INTO reports(project_id,task_id,actor,work_date,quantity,notes,photo_key,photo_hash,operation,fingerprint,created_at)
                SELECT project_id,task_id,actor,work_date,quantity,'Pagination fixture',photo_key,photo_hash,gen_random_uuid(),fingerprint,now()
                FROM reports CROSS JOIN generate_series(1,26) WHERE id=$1`,
                [reportId],
              );
              const page1 = await fieldHistory(client, p, { page: 1 });
              const page2 = await fieldHistory(client, p, {
                at: page1.at,
                page: 2,
              });
              assert.equal(page1.total, latest.total + 26);
              assert.deepEqual(page1.tasks, page2.tasks);
              assert.equal(page1.reports.length, 25);
              const ids = [...page1.reports, ...page2.reports].map(
                (report) => report.id,
              );
              assert.equal(new Set(ids).size, page1.total);
              assert.equal(
                page1.tasks.find((task: { id: string }) => task.id === task_id)
                  .approved,
                "1.375",
              );
            } finally {
              await client.query("ROLLBACK");
              client.release();
            }
          },
        );
        await correctionTest.test(
          "scheduled progress counts each task once and uses approved replacement evidence",
          async () => {
            const own = await call(
              progress + "?through=2026-12-06&baseline=2",
              b.token,
            );
            assert.equal(own.tasks.length, 1);
            const progressTask = own.tasks[0];
            assert.deepEqual(
              [
                progressTask.id,
                progressTask.planned,
                progressTask.approved,
                progressTask.unit,
                progressTask.percent,
                progressTask.latest_work_date,
              ],
              [task_id, "12.325", "1.375", "m²", "11.2", "2026-12-06"],
            );
            assert.deepEqual(
              progressTask.reports.map(
                (r: { id: string; corrects: string }) => [r.id, r.corrects],
              ),
              [[corrected, reportId]],
            );
            assert.ok(progressTask.activities.length > 1);
            assert.equal(own.baseline.version, 2);
            const activity = progressTask.activities.find(
              (r: { code: string }) => r.code === "BASE",
            );
            assert.ok(activity.baselineFinish < activity.finish);
            const empty = await call(progress + "?through=2026-12-05", a.token);
            assert.deepEqual(
              [
                empty.tasks[0].approved,
                empty.tasks[0].latest_work_date,
                empty.tasks[0].reports,
              ],
              ["0.000", null, []],
            );
            const other = await account("other-site-engineer");
            const invite = await call(base + "/invitations", a.token, {
              email: other.email,
            });
            await call("/v1/join", other.token, { code: invite.code });
            assert.deepEqual((await call(progress, other.token)).tasks, []);
            await call(progress + "?baseline=1", b.token, undefined, 404);
            await call(
              progress + "?through=2026-02-30",
              a.token,
              undefined,
              400,
            );
            await call(progress, c.token, undefined, 404);
          },
        );
        const measured = (await call(base + "/measurements", a.token)).records;
        await call(
          base + "/contractor-bills/" + pendingBill + "/review",
          a.token,
          { decision: "accepted" },
          409,
        );
        const bills = (await call(base + "/contractor-bills", a.token)).bills;
        assert.ok(
          bills.find((bill: { id: string }) => bill.id === pendingBill)
            .allocations[0].superseded,
        );
        assert.ok(
          measured.every(
            (r: { evidence_superseded: boolean }) => r.evidence_superseded,
          ),
        );
        const correction = {
          report: corrected,
          revision: 4,
          code: "ENV",
          quantity: "0.126",
          particulars: "Remeasured balance",
          operation: randomUUID(),
        };
        await call(base + "/measurements", b.token, correction, 409);
        const balance = await call(base + "/measurements", b.token, {
          ...correction,
          quantity: "0.125",
        });
        await call(base + "/measurements/" + balance.id + "/review", a.token, {
          decision: "approved",
        });
        assert.equal(
          view.reports.find((r: { id: string }) => r.id === reportId).status,
          "superseded",
        );
        await call(
          base + "/reports",
          b.token,
          { ...body, corrects: reportId, operation: randomUUID() },
          409,
        );
      },
    );
    await runCase(
      "two-person reconciliation preserves original valuations and releases only effective billed quantities",
      async (reconciliation) => {
        const path = base + "/contractor-bills";
        const ledger = await call(path, a.token);
        const first = ledger.bills.find(
          (x: { reference: string }) => x.reference === "RA-01",
        );
        const latest = ledger.bills.find(
          (x: { reference: string }) => x.reference === "RA-03",
        );
        const endpoint = (id: string) => path + "/" + id + "/reversals";
        async function checkPortfolioGross(
          accepted: number,
          gross: string,
          reversed: number,
          removed: string,
        ) {
          const rows = await call(base + "/portfolio", a.token);
          const row = rows.find((item: { id: string }) => item.id === p);
          const summary = row.contractor_valuations.find(
            (item: { orders: { id: string }[] }) =>
              item.orders.some((order) => order.id === latest.order_id),
          );
          assert.equal(
            summary.currency,
            ledger.orders.find(
              (order: { id: string }) => order.id === latest.order_id,
            ).currency,
          );
          assert.deepEqual(
            [
              summary.accepted_count,
              summary.accepted_gross,
              summary.reversed_count,
              summary.reversed_gross,
            ],
            [accepted, gross, reversed, removed],
          );
          assert.equal(
            summary.orders.find(
              (order: { id: string }) => order.id === latest.order_id,
            ).contractor,
            ledger.orders.find(
              (order: { id: string }) => order.id === latest.order_id,
            ).contractor,
          );
        }
        await checkPortfolioGross(2, "100.01", 0, "0.00");
        const request = {
          reason: "Approved field evidence was subsequently corrected.",
          operation: randomUUID(),
        };
        const accept = {
          decision: "reversed",
          reason:
            "Compared the original measurement with its approved correction.",
        };
        const invite = await call(base + "/invitations", a.token, {
          email: c.email,
          role: "manager",
        });
        await call("/v1/join", c.token, { code: invite.code });
        await call(endpoint(first.id), a.token, request, 409);
        await call(endpoint(latest.id), b.token, request, 403);
        const proposal = await call(endpoint(latest.id), a.token, request);
        await call(
          endpoint(latest.id),
          a.token,
          { ...request, reason: "Different" },
          409,
        );
        await call(
          endpoint(latest.id),
          a.token,
          { ...request, operation: randomUUID() },
          409,
        );
        const decide = endpoint(latest.id) + "/" + proposal.id + "/review";
        await checkPortfolioGross(2, "100.01", 0, "0.00");
        await call(decide, a.token, accept, 403);
        await call(decide, c.token, {
          decision: "declined",
          reason: "Source reconciliation needs confirmation.",
        });
        await checkPortfolioGross(2, "100.01", 0, "0.00");
        assert.equal(
          (await call(path, a.token)).balances.find(
            (x: { order_id: string }) => x.order_id === latest.order_id,
          ).gross,
          "100.01",
        );
        const retried = { ...request, operation: randomUUID() };
        const [newRequest, replay] = await Promise.all([
          call(endpoint(latest.id), a.token, retried),
          call(endpoint(latest.id), a.token, retried),
        ]);
        assert.deepEqual(newRequest, replay);
        const second = endpoint(latest.id) + "/" + newRequest.id + "/review";
        await Promise.all([
          call(second, c.token, accept),
          call(second, c.token, accept),
        ]);
        await call(second, c.token, { ...accept, decision: "declined" }, 409);
        await call(
          endpoint(latest.id),
          a.token,
          { ...request, operation: randomUUID() },
          409,
        );
        const intermediate = await call(path, a.token);
        await checkPortfolioGross(1, "50.00", 1, "50.01");
        assert.equal(
          intermediate.reversals.find(
            (r: { id: string }) => r.id === newRequest.id,
          ).adjustment,
          "-50.01",
        );
        assert.equal(
          intermediate.balances.find(
            (r: { order_id: string }) => r.order_id === latest.order_id,
          ).gross,
          "50.00",
        );
        const original = await call(endpoint(first.id), c.token, {
          ...request,
          operation: randomUUID(),
        });
        await call(
          endpoint(first.id) + "/" + original.id + "/review",
          a.token,
          accept,
        );
        const after = await call(path, a.token);
        await checkPortfolioGross(0, "0.00", 2, "100.01");
        assert.equal(
          after.balances.find(
            (r: { order_id: string }) => r.order_id === latest.order_id,
          ).gross,
          "0.00",
        );
        assert.equal(
          after.bills.find((r: { id: string }) => r.id === latest.id)
            .cumulative_gross,
          "100.01",
        );
        const available = after.evidence.find(
          (r: { order_id: string }) => r.order_id === latest.order_id,
        );
        const effective = after.balances.find(
          (r: { order_id: string }) => r.order_id === latest.order_id,
        );
        assert.deepEqual(
          [effective.retained, effective.deducted, effective.net],
          ["0.00", "0.00", "0.00"],
        );
        assert.equal(available.line_remaining, "1.250");
        assert.equal(available.evidence_remaining, "0.125");
        const corrected = await call(path, a.token, {
          operation: randomUUID(),
          reference: "RA-05",
          order: latest.order_id,
          note: "Replace reversed valuation using the approved remeasurement.",
          allocations: [
            { measurement: available.measurement, quantity: "0.125" },
          ],
        });
        await call(path + "/" + corrected.id + "/review", c.token, {
          decision: "accepted",
        });
        assert.equal(
          (await call(path, a.token)).balances.find(
            (r: { order_id: string }) => r.order_id === latest.order_id,
          ).gross,
          "12.50",
        );
        assert.equal(
          (await call(base + "/export", a.token)).contractor_reversal_reviews
            .length,
          3,
        );
        await reconciliation.test(
          "retention releases and restorations use current evidence, independent review and available funds",
          async () => {
            const retention = base + "/retention",
              reason = "Release milestone confirmed in the issued record";
            const docBody = {
              name: "Completion record",
              expectedRevision: 0,
              image: photo,
            };
            const doc = await call(base + "/documents", a.token, docBody);
            const terms = {
              bill: corrected.id,
              document: doc.id,
              revision: 1,
              reason,
              amount: "1.00",
              operation: randomUUID(),
            };
            await call(retention, b.token, undefined, 403);
            await call(retention, a.token, { ...terms, amount: "0.00" }, 400);
            await call(retention, a.token, { ...terms, amount: "1.26" }, 409);
            await call(
              retention,
              a.token,
              { ...terms, document: randomUUID() },
              404,
            );
            const obsolete = await call(retention, a.token, terms);
            await call(base + "/documents", a.token, {
              ...docBody,
              expectedRevision: 1,
            });
            const review = (id: string) => retention + "/" + id + "/review";
            const approve = {
              decision: "approved",
              reason: "Checked the clause against the signed record",
            };
            await call(review(obsolete.id), c.token, approve, 409);
            await call(review(obsolete.id), c.token, {
              decision: "declined",
              reason: "Superseded evidence",
            });
            const current = { ...terms, revision: 2, operation: randomUUID() };
            const first = await call(retention, a.token, current);
            assert.deepEqual(await call(retention, a.token, current), first);
            await call(retention, a.token, { ...current, amount: "0.50" }, 409);
            await call(review(first.id), a.token, approve, 403);
            const competing = await call(retention, a.token, {
              ...current,
              operation: randomUUID(),
            });
            const outcomes = await Promise.all(
              [first.id, competing.id].map(async (id) => {
                const res = await fetch(env.WEB_ORIGIN + review(id), {
                  method: "POST",
                  headers: {
                    "Content-Type": "application/json",
                    Authorization: "Bearer " + c.token,
                    Origin: env.WEB_ORIGIN,
                  },
                  body: JSON.stringify(approve),
                });
                return { id, status: res.status };
              }),
            );
            assert.deepEqual(outcomes.map((o) => o.status).sort(), [201, 409]);
            const released = outcomes.find((o) => o.status === 201)!.id;
            await call(review(released), c.token, approve);
            const getBalance = async () =>
              (await call(retention, a.token)).bills.find(
                (b: { bill: string }) => b.bill === corrected.id,
              );
            assert.equal((await getBalance()).outstanding, "0.25");
            await call(
              endpoint(corrected.id),
              a.token,
              { operation: randomUUID(), reason: "Correction" },
              409,
            );
            const restore = {
              ...current,
              restores: released,
              operation: randomUUID(),
            };
            await call(retention, a.token, { ...restore, amount: "1.01" }, 409);
            const restoration = await call(retention, a.token, restore);
            await call(review(restoration.id), c.token, approve);
            assert.equal((await getBalance()).outstanding, "1.25");
            await call(
              retention,
              a.token,
              { ...restore, operation: randomUUID() },
              409,
            );
            const reversal = await call(endpoint(corrected.id), a.token, {
              operation: randomUUID(),
              reason: "Contract reconciled",
            });
            await call(
              retention,
              a.token,
              { ...current, operation: randomUUID() },
              409,
            );
            await call(
              endpoint(corrected.id) + "/" + reversal.id + "/review",
              c.token,
              accept,
            );
            const history = await call(retention, a.token);
            assert.equal(
              history.bills.some(
                (b: { bill: string }) => b.bill === corrected.id,
              ),
              false,
            );
            assert.equal(
              history.entries.find((r: { id: string }) => r.id === released)
                .restorable,
              "0.00",
            );
            assert.equal(
              (await call(base + "/export", a.token)).retention_reviews.length,
              3,
            );
          },
        );
        await assert.rejects(
          db.query(
            "DELETE FROM contractor_reversal_reviews WHERE reversal_id=$1",
            [newRequest.id],
          ),
        );
        await call(base + "/members/" + c.id + "/revoke", a.token, {});
      },
    );
    await runCase(
      "owner-defined review chains pin reviewer order and issue only after the final independent decision",
      () => checkDocumentChains(call, company, a, b, c),
    );
    await runCase(
      "document approval resolves first issue and revision from issued history and pins the selected steps",
      () => checkConditionalRoutes(call, company, a, b, c),
    );
    await runCase(
      "private candidates publish the accepted version exactly once after independent review",
      () => checkDocumentApprovals(call, env.WEB_ORIGIN, company, a, b, c),
    );
    await runCase(
      "private PDF revisions retain original bytes and render the requested page under current grants",
      () => checkPdf(call, env.WEB_ORIGIN, company, a, b, c),
    );
    await runCase(
      "document search preserves pagination, scoped results, current status and historical bytes",
      () => checkDocumentSearch(call, env.WEB_ORIGIN, company, a, b, c),
    );
    await runCase(
      "warranties retain original terms, enforce member access and serialize revisions",
      () => checkWarranties(call, env.WEB_ORIGIN, company, a, b, c, db),
    );
    await runCase(
      "handover certificate revisions preserve issuer evidence and a reasoned withdrawal",
      () => checkCertificates(call, env.WEB_ORIGIN, company, a, b, c, db),
    );
    await runCase(
      "approved BOQ cost classifications retain precision and revisions under competing manager edits",
      () => checkCostCodes(call, env.WEB_ORIGIN, company, a, b, c, db),
    );
    await runCase(
      "unit rate analyses pin BOQ inputs and retain exact costs, concurrent revisions and project access",
      async () => {
        const approver = await account("rate-analysis-boq-approver");
        await checkRateAnalyses(
          call,
          env.WEB_ORIGIN,
          company,
          a,
          b,
          c,
          approver,
          db,
        );
      },
    );
    await runCase(
      "customer invoices retain independently posted, corrected and reversed totals with original evidence",
      () => checkReceivables(call, env.WEB_ORIGIN, company, a, b, c, db),
    );
    await runCase(
      "project budget revisions require a current independent authority and retain original approved allowances",
      () => checkProjectBudgets(call, env.WEB_ORIGIN, company, a, b, c, db),
    );
    await runCase(
      "budget variance reconciles approved revisions and recognized charges by cost code and currency",
      () => checkBudgetVariance(call, company, a, b, c),
    );
    await runCase(
      "contract variations preserve accepted amounts and price only remaining work at the new rate",
      () => checkContractorVariations(call, company, a, b, c),
    );
    await runCase(
      "payment certificates deterministically reconcile gross, tax, statutory recoveries, holds and authority ceilings",
      () => checkPaymentCertificates(call, company, a, b, c, db),
    );
    await runCase(
      "payment disbursements enforce tranche limits, mode-scoped references, certificate void blocks and dual control",
      () => checkPaymentDisbursements(call, company, a, b, c, db),
    );
    await runCase(
      "formatted PDF payment certificates and commercial Excel workbooks enforce RBAC, formula safety and exact database totals",
      () => checkExports(call, env.WEB_ORIGIN, company, a, b, c, db),
    );
    await runCase(
      "cost forecasts freeze sources and inclusive remaining costs across estimates, currencies, decisions and reversals",
      () => checkCostForecasts(call, company, a, b, c),
    );
    await runCase(
      "recognized expenditure requires independent posting and preserves exact per-currency totals through reversal",
      () => checkExpenditures(call, env.WEB_ORIGIN, company, a, b, c, db),
    );
    await runCase(
      "completion checks retain evidence and require independent review before closure",
      () => checkCloseout(call, db, company, a, b, c),
    );
    await runCase(
      "final walkdowns preserve appointed scope and independent reinspection history",
      () => checkFinalInspections(call, db, company, a, b, c),
    );
    await runCase(
      "drawing issue, exact original, retry, prior revision and access",
      async () => {
        const original = {
          name: "Grid setting out",
          expectedRevision: 0,
          image: photo,
        };
        const route = base + "/documents";
        await call(route, b.token, original, 403);
        const d = await call(route, a.token, original);
        await call(route, a.token, original);
        const second = imageFixture("png", 72);
        await call(route, a.token, { ...original, image: second }, 409);
        await call(route, a.token, {
          ...original,
          image: second,
          expectedRevision: 1,
        });
        assert.deepEqual(
          (await call(route, b.token)).map(
            (x: { name: string; revision: number }) => [x.name, x.revision],
          ),
          [
            ["Completion record", 2],
            ["Completion record", 1],
            [original.name, 2],
            [original.name, 1],
            ["Supplier evidence", 1],
          ],
        );
        const binary = async (
          token: string,
          metadata: string,
          pixels: Buffer,
          status: number,
        ) => {
          const response = await fetch(env.WEB_ORIGIN + route, {
            method: "POST",
            headers: {
              Origin: env.WEB_ORIGIN,
              Authorization: "Bearer " + token,
              "Content-Type": "application/octet-stream",
            },
            body: Buffer.concat([Buffer.from(metadata + "\n"), pixels]),
          });
          assert.equal(response.status, status);
          if (status === 201) assert.deepEqual(await response.json(), d);
        };
        const meta = JSON.stringify({
          v: 1,
          name: original.name,
          expectedRevision: 0,
          kind: "image",
        });
        const bytes = Buffer.from(photo, "base64");
        await binary(a.token, meta, bytes, 201);
        await binary(b.token, meta, bytes, 403);
        await binary(c.token, meta, bytes, 404);
        await binary(a.token, meta, Buffer.from(second, "base64"), 409);
        for (const bad of [
          "{",
          "[]",
          "x".repeat(2050),
          meta.replace('"v":1', '"v":2'),
        ])
          await binary(a.token, bad, bytes, 400);
        await binary(a.token, meta, Buffer.alloc(4500001), 400);
        const lookup = route + "/receipt";
        const proof = {
          name: original.name,
          expectedRevision: 0,
          kind: "image",
          digest: createHash("sha256")
            .update(Buffer.from(photo, "base64"))
            .digest("hex"),
        };
        assert.deepEqual(await call(lookup, a.token, proof, 200), d);
        await call(lookup, b.token, proof, 403);
        await call(lookup, c.token, proof, 404);
        await call(lookup, a.token, { ...proof, kind: "pdf" }, 404);
        await call(lookup, a.token, { ...proof, digest: "0".repeat(64) }, 404);
        await call(lookup, a.token, { ...proof, audience: "procurement" }, 404);
        await call(lookup, a.token, { ...proof, expectedRevision: 1 }, 404);
        await call(lookup, a.token, { ...proof, digest: "invalid" }, 400);
        const url = route + "/" + d.id + "/1";
        await call(url, c.token, undefined, 404);
        const image = await fetch(env.WEB_ORIGIN + url, {
          headers: { Authorization: "Bearer " + b.token },
        });
        assert.equal(
          Buffer.from(await image.arrayBuffer()).toString("base64"),
          photo,
        );
      },
    );
    await runCase(
      "delay revisions pin approved baseline dates and original evidence under concurrent edits",
      async () => {
        const path = base + "/activity-network",
          register = path + "/delays";
        const network = await call(path, a.token);
        const doc = (await call(base + "/documents", a.token)).find(
          (d: { name: string }) => d.name === "Grid setting out",
        );
        const input = {
          operation: randomUUID(),
          reference: "DLY-01",
          expectedRevision: 0,
          baseline: 2,
          activity: "BASE",
          networkHash: network.networkHash,
          started: "2026-11-16",
          observedThrough: "2026-11-17",
          status: "ongoing",
          cause: "Access road flooded",
          followUpOwner: "Site logistics",
          document: doc.id,
          documentRevision: 1,
          reason: "Site meeting observation",
        };
        await call(register, b.token, input, 403);
        await call(register, c.token, input, 404);
        const externalCompany = await call("/v1/companies", c.token, {
          name: "Other construction business",
        });
        const externalProject = await call(
          "/v1/companies/" + externalCompany.id + "/projects",
          c.token,
          { name: "External planning project" },
        );
        const externalDoc = await call(
          "/v1/projects/" + externalProject.id + "/documents",
          c.token,
          { name: "Other site access", expectedRevision: 0, image: photo },
        );
        await call(
          register,
          a.token,
          { ...input, document: externalDoc.id },
          400,
        );
        await call(register, a.token, { ...input, baseline: 1 }, 400);
        await call(
          register,
          a.token,
          { ...input, document: randomUUID() },
          400,
        );
        await call(register, a.token, { ...input, documentRevision: 77 }, 400);
        await call(
          register,
          a.token,
          { ...input, networkHash: "0".repeat(64) },
          409,
        );
        await call(
          register,
          a.token,
          { ...input, observedThrough: "2026-11-15" },
          400,
        );
        await call(
          register,
          a.token,
          { ...input, observedThrough: "9999-12-31" },
          400,
        );
        const privateDoc = (
          await db.query(
            "SELECT id FROM documents WHERE project_id=$1 AND audience='procurement' LIMIT 1",
            [p],
          )
        ).rows[0];
        assert.ok(privateDoc);
        await call(
          register,
          a.token,
          { ...input, document: privateDoc.id },
          400,
        );
        const [first, replay] = await Promise.all([
          call(register, a.token, input),
          call(register, a.token, input),
        ]);
        assert.deepEqual(first, replay);
        await call(register, a.token, { ...input, cause: "Changed" }, 409);
        const edit = {
          ...input,
          expectedRevision: 1,
          documentRevision: 2,
          observedThrough: "2026-11-18",
          status: "ended",
          reason: "Access restored",
        };
        await call(
          register,
          a.token,
          { ...edit, operation: randomUUID(), activity: "SIDE" },
          400,
        );
        coordinator = await account("delay-coordinator");
        const invitation = await call(base + "/invitations", a.token, {
          email: coordinator.email,
          role: "manager",
        });
        await call("/v1/join", coordinator.token, { code: invitation.code });
        const responses = await Promise.all(
          [a.token, coordinator.token].map(
            async (token) =>
              (
                await fetch(env.WEB_ORIGIN + register, {
                  method: "POST",
                  headers: {
                    "Content-Type": "application/json",
                    Origin: env.WEB_ORIGIN,
                    Authorization: "Bearer " + token,
                  },
                  body: JSON.stringify({ ...edit, operation: randomUUID() }),
                })
              ).status,
          ),
        );
        assert.deepEqual(responses.sort(), [201, 409]);
        const before = (await call(path, b.token)).delays;
        assert.deepEqual(
          before.map(
            (r: {
              revision: number;
              observed_days: number;
              document_revision: number;
            }) => [r.revision, r.observed_days, r.document_revision],
          ),
          [
            [2, 3, 2],
            [1, 2, 1],
          ],
        );
        const current = network.activities.find(
          (x: { code: string }) => x.code === "BASE",
        );
        await call(path, a.token, {
          operation: randomUUID(),
          code: current.code,
          name: current.name,
          expectedRevision: current.revision,
          task: current.task_id,
          calendar: current.calendar_code,
          calendarRevision: current.calendar_revision,
          earliestStart: current.earliest_start,
          duration: current.duration + 2,
          predecessors: current.predecessors,
          reason: "Extend the live forecast",
        });
        const after = await call(path, b.token);
        assert.deepEqual(after.delays, before);
        assert.deepEqual(after.delayDocuments, []);
        assert.notEqual(
          before[0].scheduled_finish,
          after.dates.find((d: { code: string }) => d.code === "BASE")
            .earlyFinish,
        );
        assert.equal(
          (await call(base + "/export", a.token)).schedule_delay_revisions
            .length,
          2,
        );
        await assert.rejects(
          db.query("DELETE FROM schedule_delay_revisions WHERE project_id=$1", [
            p,
          ]),
        );
      },
    );
    await runCase(
      "recovery decisions preserve simulation assumptions and require independent review of current evidence",
      async () => {
        const path = base + "/activity-network",
          plans = path + "/recovery-plans",
          reviews = plans + "/reviews";
        const planner = coordinator;
        const graph = await call(path, a.token),
          activity = graph.activities.find(
            (r: { code: string }) => r.code === "BASE",
          );
        const model = async (hash: string) =>
          await call(path + "/scenarios", a.token, {
            operation: randomUUID(),
            name: "Resequence concrete",
            reason: "Second formwork crew",
            networkHash: hash,
            changes: [
              {
                code: "BASE",
                earliestStart: activity.earliest_start,
                duration: 2,
              },
            ],
          });
        const scenario = await model(graph.networkHash),
          proposal = {
            operation: randomUUID(),
            delay: "DLY-01",
            revision: 2,
            scenario: scenario.id,
            mitigation: "Add a second formwork crew and stagger inspections",
            owner: "Site lead",
            target: "2027-04-15",
          };
        await call(plans, b.token, proposal, 403);
        await call(plans, c.token, proposal, 404);
        await call(plans, a.token, { ...proposal, revision: 1 }, 409);
        await call(
          plans,
          a.token,
          { ...proposal, scenario: randomUUID() },
          400,
        );
        const [first, retry] = await Promise.all([
          call(plans, a.token, proposal),
          call(plans, a.token, proposal),
        ]);
        assert.deepEqual(first, retry);
        await call(plans, a.token, { ...proposal, owner: "Someone else" }, 409);
        await call(
          plans,
          a.token,
          { ...proposal, operation: randomUUID() },
          409,
        );
        const review = {
          operation: randomUUID(),
          plan: first.id,
          decision: "approved",
          reason: "Resources checked",
        };
        await call(reviews, a.token, review, 403);
        await call(reviews, b.token, review, 403);
        const extend = async () =>
          await call(path, a.token, {
            operation: randomUUID(),
            code: activity.code,
            name: activity.name,
            expectedRevision: activity.revision,
            task: activity.task_id,
            calendar: activity.calendar_code,
            calendarRevision: activity.calendar_revision,
            earliestStart: activity.earliest_start,
            duration: activity.duration + 1,
            predecessors: activity.predecessors,
            reason: "Update site forecast",
          });
        await extend();
        await call(reviews, planner.token, review, 409);
        await call(
          plans,
          a.token,
          { ...proposal, operation: randomUUID() },
          409,
        );
        await call(reviews, planner.token, { ...review, decision: "returned" });
        const fresh = await call(path, a.token),
          freshModel = await model(fresh.networkHash);
        const second = await call(plans, a.token, {
          ...proposal,
          operation: randomUUID(),
          scenario: freshModel.id,
        });
        const alternative = await call(plans, a.token, {
          ...proposal,
          operation: randomUUID(),
          scenario: freshModel.id,
          mitigation: "Stagger the shifts with additional supervisors",
        });
        const approve = { ...review, operation: randomUUID(), plan: second.id };
        const [accepted, replayed] = await Promise.all([
          call(reviews, planner.token, approve),
          call(reviews, planner.token, approve),
        ]);
        assert.deepEqual(accepted, replayed);
        await call(
          reviews,
          planner.token,
          { ...approve, decision: "returned" },
          409,
        );
        await call(
          reviews,
          planner.token,
          { ...approve, plan: alternative.id, operation: randomUUID() },
          409,
        );
        const after = await call(path, a.token),
          selected = after.recoveryPlans.find(
            (r: { id: string }) => r.id === second.id,
          );
        assert.equal(selected.status, "approved");
        assert.equal(selected.reviewer, "delay-coordinator");
        assert.equal(selected.owner_name, "Site lead");
        assert.equal(selected.changes[0].duration, 2);
        assert.equal(selected.delay_revision, 2);
        assert.equal(
          selected.target_variance,
          (Date.parse(selected.simulated_finish) -
            Date.parse(selected.target_finish)) /
            86400000,
        );
        assert.deepEqual(after.dates, fresh.dates);
        assert.deepEqual(after.baselines, fresh.baselines);
        assert.deepEqual(after.delays, fresh.delays);
        assert.deepEqual((await call(path, b.token)).recoveryPlans, []);
        const exported = await call(base + "/export", a.token);
        assert.equal(exported.schedule_recovery_plans.length, 3);
        assert.equal(exported.schedule_recovery_reviews.length, 2);
        await assert.rejects(
          db.query(
            `INSERT INTO schedule_recovery_reviews(project_id,plan_id,submitted_by,actor,decision,reason,operation,delay_reference,delay_revision)
          VALUES($1,$2,$3,$4,'approved','Second option',$5,'DLY-01',2)`,
            [p, alternative.id, a.id, planner.id, randomUUID()],
          ),
          { code: "23505" },
        );
        const observation = after.delays[0];
        await call(path + "/delays", a.token, {
          operation: randomUUID(),
          reference: observation.reference,
          expectedRevision: observation.revision,
          baseline: observation.baseline,
          activity: observation.activity,
          networkHash: after.networkHash,
          started: observation.started,
          observedThrough: observation.observed_through,
          status: observation.status,
          cause: observation.cause,
          followUpOwner: observation.follow_up_owner,
          document: observation.document_id,
          documentRevision: observation.document_revision,
          reason: "Added survey verification",
        });
        const stale = await call(
          reviews,
          planner.token,
          { ...approve, plan: alternative.id, operation: randomUUID() },
          409,
        );
        assert.match(stale.message, /Delay or schedule inputs changed/);
        const retained = (await call(path, a.token)).recoveryPlans.find(
          (r: { id: string }) => r.id === second.id,
        );
        assert.deepEqual(retained, selected);
        await assert.rejects(
          db.query("DELETE FROM schedule_recovery_reviews WHERE plan_id=$1", [
            second.id,
          ]),
        );
      },
    );
    await runCase(
      "versioned schedule exchange maps project references and commits reviewed batches exactly once",
      async () => {
        const source = base + "/activity-network/exchange",
          portable = await call(source, a.token);
        await call(source, b.token, undefined, 403);
        await call(source, c.token, undefined, 404);
        assert.equal(portable.version, 1);
        const project = (
          await call("/v1/companies/" + company + "/projects", a.token, {
            name: "Schedule exchange destination",
          })
        ).id;
        const site = "/v1/projects/" + project,
          graph = site + "/activity-network",
          endpoint = graph + "/exchange";
        const rule = {
          name: "Local site week",
          timeZone: "Asia/Kolkata",
          expectedRevision: 0,
          workingDays: [1, 2, 3, 4, 5],
          exceptions: [],
          reason: "Destination calendar",
        };
        for (const [code, timeZone] of [
          ["LOCAL", "Asia/Kolkata"],
          ["WEST", "America/New_York"],
        ])
          await call(site + "/calendars", a.token, {
            ...rule,
            code,
            timeZone,
            operation: randomUUID(),
          });
        const invitation = await call(site + "/invitations", a.token, {
          email: b.email,
        });
        await call("/v1/join", b.token, { code: invitation.code });
        const loc = await call(site + "/dimensions/locations", a.token, {
            name: "West block",
          }),
          pack = await call(site + "/dimensions/packages", a.token, {
            name: "Cladding",
          });
        const target = (
          await call(site + "/tasks", a.token, {
            ...task,
            location_id: loc.id,
            package_id: pack.id,
          })
        ).id;
        const file = {
          ...portable,
          activities: [...portable.activities].reverse(),
        };
        const refs = await call(endpoint + "/inspect", a.token, file);
        await call(
          endpoint + "/inspect",
          a.token,
          { ...file, version: 2 },
          400,
        );
        const body = {
          file,
          tasks: refs.tasks.map((t: { key: string }) => ({
            source: t.key,
            target,
          })),
          calendars: refs.calendars.map((c: { key: string }) => ({
            source: c.key,
            target: "LOCAL",
            revision: 1,
          })),
        };
        await call(endpoint + "/preview", a.token, { ...body, tasks: [] }, 400);
        await call(
          endpoint + "/preview",
          a.token,
          {
            ...body,
            tasks: body.tasks.map((t: { source: string }) => ({
              ...t,
              target: task_id,
            })),
          },
          400,
        );
        await call(endpoint + "/preview", b.token, body, 403);
        const preview = await call(endpoint + "/preview", a.token, body);
        assert.equal(preview.changed, file.activities.length);
        assert.equal(preview.finishBefore, null);
        assert.ok(
          preview.impacts.every(
            (r: { action: string }) => r.action === "create",
          ),
        );
        const save = {
          ...body,
          operation: randomUUID(),
          preview: preview.preview,
          reason: "Bring in reviewed facade sequence",
        };
        await call(
          endpoint + "/apply",
          a.token,
          { ...save, preview: "0".repeat(64) },
          409,
        );
        assert.equal((await call(graph, a.token)).activities.length, 0);
        const [one, two] = await Promise.all([
          call(endpoint + "/apply", a.token, save),
          call(endpoint + "/apply", a.token, save),
        ]);
        assert.deepEqual(one, two);
        await call(
          endpoint + "/apply",
          a.token,
          { ...save, reason: "Another reason" },
          409,
        );
        const imported = await call(graph, a.token),
          copy = await call(endpoint, a.token);
        assert.equal(imported.finish, preview.finishAfter);
        assert.equal(imported.imports.length, 1);
        for (const a of copy.activities) {
          const original = portable.activities.find(
            (r: { code: string }) => r.code === a.code,
          );
          assert.deepEqual(a.predecessors, original.predecessors);
          assert.equal(a.task, original.task ? target : null);
          assert.equal(a.calendar, "LOCAL");
          assert.equal(a.sourceRevision, 1);
        }
        const local = {
          file: copy,
          tasks: [{ source: target, target }],
          calendars: [{ source: "LOCAL/1", target: "LOCAL", revision: 1 }],
        };
        const identical = await call(endpoint + "/preview", a.token, local);
        assert.equal(identical.changed, 0);
        assert.deepEqual(identical.impacts, []);
        const zone = {
          ...local,
          calendars: [{ source: "LOCAL/1", target: "WEST", revision: 1 }],
        };
        const batch = await call(endpoint + "/preview", a.token, zone);
        assert.equal(batch.changed, copy.activities.length);
        await call(endpoint + "/apply", a.token, {
          ...zone,
          preview: batch.preview,
          operation: randomUUID(),
          reason: "Switch linked calendars together",
        });
        await call(
          endpoint + "/apply",
          a.token,
          {
            ...local,
            preview: identical.preview,
            operation: randomUUID(),
            reason: "Outdated preview",
          },
          409,
        );
        const again = await call(endpoint, a.token);
        const cycle = {
          ...again,
          activities: again.activities.map((r: { code: string }) =>
            r.code === "BASE" ? { ...r, predecessors: ["END"] } : r,
          ),
        };
        await call(
          endpoint + "/preview",
          a.token,
          {
            ...local,
            file: cycle,
            calendars: [{ source: "WEST/1", target: "WEST", revision: 1 }],
          },
          400,
        );
        assert.deepEqual(await call(endpoint, a.token), again);
        const baseActivity = again.activities.find(
          (r: { code: string }) => r.code === "BASE",
        );
        const partial = {
          file: {
            ...again,
            activities: [
              { ...baseActivity, duration: baseActivity.duration + 3 },
            ],
          },
          tasks: baseActivity.task ? [{ source: target, target }] : [],
          calendars: [{ source: "WEST/1", target: "WEST", revision: 1 }],
        };
        const impact = await call(endpoint + "/preview", a.token, partial);
        assert.ok(
          impact.impacts.some(
            (r: { action: string }) => r.action === "dependent",
          ),
        );
        assert.equal(impact.changed, 1);
        const change = {
          ...partial,
          operation: randomUUID(),
          preview: impact.preview,
          reason: "Update the driving sequence",
        };
        await db.query(
          "CREATE FUNCTION reject_exchange_audit_test() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.action='planning.schedule.imported' THEN RAISE EXCEPTION 'Fixture rollback'; END IF; RETURN NEW; END $$",
        );
        await db.query(
          "CREATE TRIGGER reject_exchange_audit_test BEFORE INSERT ON audit FOR EACH ROW EXECUTE FUNCTION reject_exchange_audit_test()",
        );
        try {
          await call(endpoint + "/apply", a.token, change, 500);
        } finally {
          await db.query("DROP TRIGGER reject_exchange_audit_test ON audit");
        }
        assert.deepEqual(await call(endpoint, a.token), again);
        const completed = await call(endpoint + "/apply", a.token, change);
        assert.deepEqual(completed.revisions, [{ code: "BASE", revision: 3 }]);
        assert.equal((await call(graph, a.token)).finish, impact.finishAfter);
        const exported = await call(site + "/export", a.token);
        assert.equal(exported.schedule_imports.length, 3);
        assert.deepEqual(
          exported.schedule_imports.find((r: { id: string }) => r.id === one.id)
            .mappings.tasks,
          body.tasks,
        );
        assert.equal((await call(graph, b.token)).imports.length, 0);
        await call(site + "/members/" + b.id + "/revoke", a.token, {});
        await call(graph, b.token, undefined, 404);
      },
    );
    await runCase(
      "crew and equipment reservations conserve dated capacity under concurrency and calendar changes",
      async () => {
        const graph = base + "/activity-network",
          url = graph + "/resources";
        await call(base + "/calendars", a.token, {
          code: "RES",
          name: "Resource test calendar",
          timeZone: "Asia/Kolkata",
          expectedRevision: 0,
          workingDays: [1, 2, 3, 4, 5],
          exceptions: [
            { date: "2027-04-06", working: false, reason: "Site closed" },
            { date: "2027-04-10", working: true, reason: "Saturday shift" },
          ],
          reason: "Published roster",
          operation: randomUUID(),
        });
        const activity = {
          name: "Resource work",
          task: task_id,
          calendar: "RES",
          calendarRevision: 1,
          earliestStart: "2027-04-05",
          duration: 5,
          predecessors: [],
          expectedRevision: 0,
          reason: "Workfront ready",
        };
        for (const code of ["WORK-A", "WORK-B"])
          await call(graph, a.token, {
            ...activity,
            code,
            operation: randomUUID(),
          });
        const pool = {
          code: "CREW-A",
          name: "Formwork team",
          kind: "crew",
          timeZone: "Asia/Kolkata",
          capacity: 4,
          effectiveFrom: "2027-04-05",
          reason: "Four carpenters",
          expectedRevision: 0,
          operation: randomUUID(),
        };
        await call(url, b.token, pool, 403);
        await call(url, c.token, undefined, 404);
        assert.deepEqual(
          await call(url, a.token, pool),
          await call(url, a.token, pool),
        );
        await call(url, a.token, { ...pool, capacity: 5 }, 409);
        await call(url, a.token, {
          ...pool,
          code: "LIFT",
          kind: "equipment",
          name: "Lift fleet",
          capacity: 2,
          operation: randomUUID(),
        });
        const first = {
          reference: "RES-A",
          resource: "CREW-A",
          activity: "WORK-A",
          quantity: 3,
          starts: "2027-04-05",
          ends: "2027-04-10",
          expectedRevision: 0,
        };
        const second = { ...first, reference: "RES-B", activity: "WORK-B" };
        const preview = async (body: object) =>
          call(url + "/preview", a.token, body);
        const one = await preview(first),
          two = await preview(second);
        assert.equal(one.workingDays, 5);
        await call(url, a.token, {
          ...pool,
          code: "FUTURE",
          effectiveFrom: "2027-05-01",
          operation: randomUUID(),
        });
        assert.equal(
          (await preview({ ...first, resource: "FUTURE" })).conflictCount,
          5,
        );
        await call(url, a.token, {
          ...pool,
          code: "OTHER-ZONE",
          timeZone: "UTC",
          operation: randomUUID(),
        });
        await call(
          url + "/preview",
          a.token,
          { ...first, resource: "OTHER-ZONE" },
          400,
        );
        assert.equal(one.minimumAvailable, 4);
        await call(url + "/preview", b.token, first, 403);
        await call(
          url + "/preview",
          a.token,
          { ...first, starts: "2027-04-06", ends: "2027-04-06" },
          400,
        );
        await call(
          url + "/preview",
          a.token,
          { ...first, ends: "2027-04-11" },
          400,
        );
        const reserve = (body: object, hash: string) => ({
          ...body,
          preview: hash,
          reason: "Hold crew for formwork",
          operation: randomUUID(),
        });
        const payloads = [
          reserve(first, one.preview),
          reserve(second, two.preview),
        ];
        const result = await Promise.all(
          payloads.map(
            async (row, i) =>
              (
                await fetch(env.WEB_ORIGIN + url + "/reserve", {
                  method: "POST",
                  headers: {
                    "Content-Type": "application/json",
                    Origin: env.WEB_ORIGIN,
                    Authorization: "Bearer " + [a, coordinator][i].token,
                  },
                  body: JSON.stringify(row),
                })
              ).status,
          ),
        );
        assert.deepEqual([...result].sort(), [201, 409]);
        const idx = result.indexOf(201),
          winner = [first, second][idx],
          loser = [first, second][1 - idx],
          who = [a, coordinator][idx];
        const replayed = await call(url + "/reserve", who.token, payloads[idx]);
        assert.equal(replayed.revision, 1);
        const conflict = await preview(loser);
        await assert.rejects(
          db.query(
            `INSERT INTO planning_allocations(project_id,reference,revision,resource,resource_revision,activity,activity_revision,
          scheduled_start,scheduled_finish,starts,ends,quantity,status,reason,actor,operation,fingerprint)
          SELECT project_id,'DB-CHECK',1,resource,resource_revision,activity,activity_revision,scheduled_start,scheduled_finish,starts,ends,quantity,status,reason,actor,$2,'test'
          FROM current_planning_allocations WHERE project_id=$1 AND reference=$3`,
            [p, randomUUID(), winner.reference],
          ),
          { code: "23505" },
        );
        assert.equal(conflict.conflictCount, 5);
        assert.equal(conflict.minimumAvailable, 1);
        assert.deepEqual(
          conflict.conflicts.map((r: { day: string }) => r.day),
          [
            "2027-04-05",
            "2027-04-07",
            "2027-04-08",
            "2027-04-09",
            "2027-04-10",
          ],
        );
        const byDay = async (day: string) =>
          (
            await call(url + "/availability?day=" + day, b.token)
          ).resources.find((r: { code: string }) => r.code === "CREW-A");
        assert.equal((await byDay("2027-04-06")).reserved, 0);
        assert.equal((await byDay("2027-04-10")).available, 1);
        assert.equal(
          (await byDay("2027-04-05")).bookings[0].reference,
          winner.reference,
        );
        await call(
          url,
          a.token,
          {
            ...pool,
            capacity: 2,
            effectiveFrom: "2027-04-09",
            expectedRevision: 1,
            operation: randomUUID(),
          },
          409,
        );
        const equipment = {
          ...first,
          resource: "LIFT",
          reference: "LIFT-1",
          quantity: 2,
        };
        await call(
          url + "/reserve",
          a.token,
          reserve(equipment, (await preview(equipment)).preview),
        );
        const changed = { ...winner, quantity: 2, expectedRevision: 1 };
        const edit = await preview(changed);
        assert.equal(edit.minimumAvailable, 4);
        await call(url, a.token, {
          ...pool,
          capacity: 6,
          effectiveFrom: "2027-04-09",
          expectedRevision: 1,
          operation: randomUUID(),
        });
        await call(
          url + "/reserve",
          a.token,
          reserve(changed, edit.preview),
          409,
        );
        await call(
          url + "/reserve",
          a.token,
          reserve(changed, (await preview(changed)).preview),
        );
        assert.equal((await byDay("2027-04-08")).available, 2);
        assert.equal((await byDay("2027-04-09")).available, 4);
        await call(graph, a.token, {
          ...activity,
          code: winner.activity,
          expectedRevision: 1,
          earliestStart: "2027-04-12",
          operation: randomUUID(),
        });
        assert.equal((await byDay("2027-04-07")).reserved, 2);
        const release = {
          reference: winner.reference,
          expectedRevision: 2,
          reason: "Crew reassigned after schedule change",
          operation: randomUUID(),
        };
        assert.equal(
          (await call(url + "/release", a.token, release)).revision,
          3,
        );
        await call(url + "/release", a.token, release);
        await call(
          url + "/release",
          a.token,
          { ...release, operation: randomUUID() },
          409,
        );
        assert.equal((await byDay("2027-04-07")).reserved, 0);
        const records = (await call(url, b.token)).allocations.filter(
          (r: { reference: string }) => r.reference === winner.reference,
        );
        assert.deepEqual(
          records.map(
            (r: { revision: number; status: string; working_days: number }) => [
              r.revision,
              r.status,
              r.working_days,
            ],
          ),
          [
            [3, "released", 5],
            [2, "reserved", 5],
            [1, "reserved", 5],
          ],
        );
        assert.equal(
          (await call(base + "/export", a.token)).planning_allocations.length,
          4,
        );
        await assert.rejects(
          db.query("DELETE FROM planning_allocations WHERE project_id=$1", [p]),
        );
      },
    );
    await runCase(
      "worker days retain exact minutes, roster and booking evidence under competing submissions and corrections",
      async () => {
        const url = base + "/attendance",
          g = base + "/activity-network",
          res = g + "/resources",
          day = "2026-11-20",
          read = () => call(url + "?day=" + day, a.token);
        const resource = {
          code: "DAY",
          name: "Day crew",
          kind: "crew",
          timeZone: "Asia/Kolkata",
          capacity: 4,
          effectiveFrom: "2026-11-01",
          expectedRevision: 0,
          reason: "Site crew",
          operation: randomUUID(),
        };
        await call(res, a.token, resource);
        await call(res, a.token, {
          ...resource,
          code: "EQP",
          kind: "equipment",
          operation: randomUUID(),
        });
        await call(g, a.token, {
          code: "DAY-WORK",
          name: "Roster work",
          task: task_id,
          calendar: "RES",
          calendarRevision: 1,
          earliestStart: day,
          duration: 1,
          predecessors: [],
          expectedRevision: 0,
          reason: "Work order",
          operation: randomUUID(),
        });
        const booking = {
          reference: "DAY-BOOK",
          resource: "DAY",
          activity: "DAY-WORK",
          starts: day,
          ends: day,
          quantity: 3,
          expectedRevision: 0,
        };
        const preview = await call(res + "/preview", a.token, booking);
        await call(res + "/reserve", a.token, {
          ...booking,
          preview: preview.preview,
          operation: randomUUID(),
          reason: "Reserve three workers",
        });
        const roster = {
          worker: "W-17",
          name: "Mira",
          crew: "DAY",
          active: true,
          effectiveFrom: "2026-11-10",
          expectedRevision: 0,
          reason: "Joined crew",
          operation: randomUUID(),
        };
        await call(url + "/roster", b.token, roster, 403);
        await call(url + "?day=" + day, c.token, undefined, 404);
        await call(url + "/roster", a.token, { ...roster, crew: "EQP" }, 400);
        await call(
          url + "/roster",
          a.token,
          { ...roster, crew: "UNKNOWN" },
          400,
        );
        assert.deepEqual(
          await call(url + "/roster", a.token, roster),
          await call(url + "/roster", a.token, roster),
        );
        await call(
          url + "/roster",
          a.token,
          { ...roster, name: "Another" },
          409,
        );
        const attendance = {
          worker: "W-17",
          day,
          status: "present",
          minutes: 455,
          allocation: { reference: "DAY-BOOK", revision: 1 },
          reason: "Site sign-in",
          expectedRevision: 0,
          operation: randomUUID(),
        };
        await call(url, b.token, { ...attendance, day: "9999-01-01" }, 400);
        await call(url, b.token, { ...attendance, day: "2026-11-09" }, 400);
        await call(url, b.token, { ...attendance, status: "absent" }, 400);
        await call(url, b.token, { ...attendance, minutes: 1441 }, 400);
        await call(
          url,
          b.token,
          { ...attendance, allocation: { reference: "LIFT-1", revision: 1 } },
          400,
        );
        await call(
          url,
          b.token,
          {
            ...attendance,
            allocation: { reference: "DAY-BOOK", revision: 99 },
          },
          400,
        );
        const results = await Promise.all(
          [attendance, { ...attendance, operation: randomUUID() }].map(
            async (x) =>
              (
                await fetch(env.WEB_ORIGIN + url, {
                  method: "POST",
                  headers: {
                    Origin: env.WEB_ORIGIN,
                    "Content-Type": "application/json",
                    Authorization: "Bearer " + b.token,
                  },
                  body: JSON.stringify(x),
                })
              ).status,
          ),
        );
        assert.deepEqual(results.sort(), [201, 409]);
        const recorded = await read();
        assert.deepEqual(
          recorded.summary.find((s: { crew: string }) => s.crew === "DAY"),
          {
            crew: "DAY",
            planned: 3,
            present: 1,
            absent: 0,
            minutes: 455,
            variance: -2,
          },
        );
        await call(
          url + "/roster",
          a.token,
          {
            ...roster,
            active: false,
            effectiveFrom: day,
            expectedRevision: 1,
            operation: randomUUID(),
          },
          409,
        );
        await call(url + "/roster", a.token, {
          ...roster,
          name: "Mira R",
          effectiveFrom: "2026-11-21",
          expectedRevision: 1,
          operation: randomUUID(),
        });
        const fix = {
          ...attendance,
          minutes: 475,
          reason: "Checked supervisor sheet",
          expectedRevision: 1,
          operation: randomUUID(),
        };
        assert.deepEqual(
          await call(url, a.token, fix),
          await call(url, a.token, fix),
        );
        await call(
          url,
          b.token,
          { ...fix, operation: randomUUID(), expectedRevision: 2 },
          403,
        );
        await call(url, b.token, { ...fix, operation: randomUUID() }, 409);
        await call(
          url,
          a.token,
          {
            ...fix,
            expectedRevision: 2,
            workerRevision: 99,
            operation: randomUUID(),
          },
          409,
        );
        const beforeRelease = (
          await call(res + "/availability?day=" + day, b.token)
        ).resources.find((r: { code: string }) => r.code === "DAY");
        assert.equal(beforeRelease.reserved, 3);
        await call(res + "/release", a.token, {
          reference: booking.reference,
          expectedRevision: 1,
          reason: "Release day",
          operation: randomUUID(),
        });
        const after = await read();
        assert.equal(after.summary[0].planned, 0);
        assert.equal(after.entries[0].planned_workers, 3);
        assert.equal(after.entries[0].name, "Mira");
        await call(url, a.token, {
          ...fix,
          expectedRevision: 2,
          minutes: 480,
          operation: randomUUID(),
        });
        assert.equal((await read()).entries[0].planned_workers, 0);
        await call(url, a.token, {
          ...fix,
          expectedRevision: 3,
          status: "void",
          minutes: 0,
          allocation: null,
          operation: randomUUID(),
        });
        assert.deepEqual((await read()).summary, []);
        assert.equal((await read()).entries.length, 4);
        await call(
          url,
          a.token,
          { ...attendance, expectedRevision: 4, operation: randomUUID() },
          400,
        );
        await call(url, a.token, {
          ...attendance,
          status: "absent",
          minutes: 0,
          allocation: null,
          expectedRevision: 4,
          operation: randomUUID(),
        });
        const final = await read();
        assert.equal(final.summary[0].absent, 1);
        assert.equal(final.summary[0].minutes, 0);
        assert.equal(final.entries[0].revision, 5);
        assert.equal(
          (await call(base + "/export", a.token)).crew_attendance.length,
          5,
        );
        await assert.rejects(
          db.query("DELETE FROM crew_attendance WHERE project_id=$1", [p]),
        );
      },
    );
    await runCase(
      "equipment asset shifts conserve elapsed time and retain dated machine, reservation and downtime evidence",
      async () => {
        const url = base + "/equipment",
          day = "2026-11-20",
          get = () => call(url + "?day=" + day, b.token);
        const asset = {
          asset: "EX-01",
          name: "Excavator 01",
          pool: "EQP",
          effectiveOn: "2026-11-01",
          active: true,
          expectedRevision: 0,
          reason: "Received on site",
          operation: randomUUID(),
        };
        await call(url + "?day=" + day, c.token, undefined, 404);
        await call(url + "/assets", b.token, asset, 403);
        await call(url + "/assets", a.token, { ...asset, pool: "DAY" }, 400);
        assert.deepEqual(
          await call(url + "/assets", a.token, asset),
          await call(url + "/assets", a.token, asset),
        );
        const alloc = base + "/activity-network/resources",
          order = {
            reference: "EX-SLOT",
            resource: "EQP",
            activity: "DAY-WORK",
            starts: day,
            ends: day,
            quantity: 2,
            expectedRevision: 0,
          };
        const preview = await call(alloc + "/preview", a.token, order);
        await call(alloc + "/reserve", a.token, {
          ...order,
          reason: "Two machines planned",
          operation: randomUUID(),
          preview: preview.preview,
        });
        const shift = {
          asset: "EX-01",
          assetRevision: 1,
          day,
          reference: "SHIFT-A",
          start: 480,
          end: 720,
          running: 165,
          idle: 35,
          down: 40,
          downtimeReason: "Hydraulic hose replacement",
          booking: { reference: "EX-SLOT", revision: 1 },
          expectedRevision: 0,
          reason: "Operator log",
          operation: randomUUID(),
        };
        await call(url + "/shifts", b.token, { ...shift, running: 170 }, 400);
        await call(
          url + "/shifts",
          b.token,
          { ...shift, downtimeReason: "" },
          400,
        );
        await call(
          url + "/shifts",
          b.token,
          { ...shift, booking: { reference: "DAY-BOOK", revision: 1 } },
          400,
        );
        await call(
          url + "/shifts",
          b.token,
          { ...shift, day: "9999-01-01", booking: null },
          400,
        );
        await call(
          url + "/shifts",
          b.token,
          { ...shift, assetRevision: 2 },
          409,
        );
        assert.deepEqual(
          await call(url + "/shifts", b.token, shift),
          await call(url + "/shifts", b.token, shift),
        );
        await call(
          url + "/shifts",
          b.token,
          { ...shift, reason: "Different payload" },
          409,
        );
        await call(
          url + "/assets",
          a.token,
          {
            ...asset,
            active: false,
            effectiveOn: day,
            expectedRevision: 1,
            operation: randomUUID(),
          },
          409,
        );
        const later = {
          ...shift,
          start: 720,
          end: 780,
          running: 30,
          idle: 30,
          down: 0,
          downtimeReason: "",
          booking: null,
        };
        const results = await Promise.all(
          ["SHIFT-B", "SHIFT-C"].map(async (reference) => {
            const r = await fetch(env.WEB_ORIGIN + url + "/shifts", {
              method: "POST",
              headers: {
                Origin: env.WEB_ORIGIN,
                Authorization: "Bearer " + b.token,
                "Content-Type": "application/json",
              },
              body: JSON.stringify({
                ...later,
                reference,
                operation: randomUUID(),
              }),
            });
            return { reference, status: r.status };
          }),
        );
        assert.deepEqual(results.map((r) => r.status).sort(), [201, 409]);
        const winner = results.find((r) => r.status === 201)!.reference;
        assert.deepEqual(
          (await get()).summary.find((r: { pool: string }) => r.pool === "EQP"),
          {
            pool: "EQP",
            reserved: 2,
            machines: 1,
            running: 195,
            idle: 65,
            down: 40,
            utilization: "65.0",
          },
        );
        const amended = {
          ...shift,
          expectedRevision: 1,
          running: 170,
          idle: 30,
          reason: "Checked meter",
          operation: randomUUID(),
        };
        await call(url + "/shifts", a.token, amended);
        await call(
          url + "/shifts",
          b.token,
          { ...amended, expectedRevision: 2, operation: randomUUID() },
          403,
        );
        await call(alloc + "/release", a.token, {
          reference: order.reference,
          expectedRevision: 1,
          reason: "Booking closed",
          operation: randomUUID(),
        });
        await call(url + "/shifts", a.token, {
          ...amended,
          expectedRevision: 2,
          operation: randomUUID(),
        });
        await call(
          url + "/shifts",
          a.token,
          {
            ...shift,
            reference: "LATE",
            start: 900,
            end: 1140,
            operation: randomUUID(),
          },
          400,
        );
        const correction = {
          reference: winner,
          expectedRevision: 1,
          reason: "Duplicate operator time sheet",
          operation: randomUUID(),
        };
        assert.deepEqual(
          await call(url + "/void", a.token, correction),
          await call(url + "/void", a.token, correction),
        );
        const readback = await get();
        assert.equal(
          readback.summary.find((r: { pool: string }) => r.pool === "EQP")
            .utilization,
          "70.8",
        );
        assert.equal(
          readback.summary.find((r: { pool: string }) => r.pool === "EQP")
            .reserved,
          0,
        );
        assert.equal(
          readback.shifts.filter(
            (r: { reference: string }) => r.reference === "SHIFT-A",
          ).length,
          3,
        );
        assert.ok(readback.shifts.some((r: { voided: boolean }) => r.voided));
        await call(base + "/activity-network/resources", a.token, {
          code: "NY-MACH",
          name: "Night fleet",
          timeZone: "America/New_York",
          kind: "equipment",
          capacity: 3,
          effectiveFrom: "2026-03-01",
          expectedRevision: 0,
          reason: "Night shifts",
          operation: randomUUID(),
        });
        await call(url + "/assets", a.token, {
          ...asset,
          asset: "NY-01",
          pool: "NY-MACH",
          effectiveOn: "2026-03-01",
          operation: randomUUID(),
        });
        const night = {
          ...shift,
          asset: "NY-01",
          booking: null,
          day: "2026-11-01",
          start: 60,
          end: 120,
          running: 120,
          idle: 0,
          down: 0,
          downtimeReason: "",
          reference: "FALL",
          startOffset: -240,
          endOffset: -300,
          operation: randomUUID(),
        };
        await call(url + "/shifts", b.token, night);
        await call(
          url + "/shifts",
          b.token,
          {
            ...night,
            reference: "OVERLAP",
            start: 90,
            startOffset: -300,
            running: 30,
            operation: randomUUID(),
          },
          409,
        );
        await call(url + "/shifts", b.token, {
          ...night,
          reference: "SPRING",
          day: "2026-03-08",
          start: 60,
          end: 240,
          startOffset: -300,
          endOffset: -240,
          running: 120,
          operation: randomUUID(),
        });
        await call(
          url + "/shifts",
          b.token,
          {
            ...night,
            reference: "GAP",
            day: "2026-03-08",
            start: 140,
            end: 240,
            startOffset: -300,
            endOffset: -240,
            running: 40,
            operation: randomUUID(),
          },
          400,
        );
        await assert.rejects(
          db.query("DELETE FROM equipment_shifts WHERE reference='SHIFT-A'"),
        );
      },
    );
    await runCase(
      "machine maintenance preserves plans and original downtime through service correction and competing dispositions",
      async () => {
        const path = base + "/equipment/maintenance",
          day = "2026-11-20",
          read = () => call(path + "?asset=EX-01", b.token);
        const plan = {
          action: "schedule",
          reference: "SERVICE-01",
          asset: "EX-01",
          kind: "corrective",
          dueOn: day,
          scope: "Repair hydraulic circuit",
          reason: "Operator reported leak",
          expectedRevision: 0,
          operation: randomUUID(),
        };
        await call(path, c.token, undefined, 404);
        await call(path, b.token, plan, 403);
        await call(path, a.token, { ...plan, asset: "UNKNOWN" }, 400);
        assert.deepEqual(
          await call(path, a.token, plan),
          await call(path, a.token, plan),
        );
        await call(path, a.token, { ...plan, scope: "New scope" }, 409);
        await call(
          path,
          a.token,
          {
            ...plan,
            asset: "NY-01",
            expectedRevision: 1,
            operation: randomUUID(),
          },
          400,
        );
        await call(path, a.token, {
          ...plan,
          dueOn: "2026-11-21",
          expectedRevision: 1,
          operation: randomUUID(),
        });
        const finish = {
          reference: plan.reference,
          expectedRevision: 2,
          action: "complete",
          performedOn: day,
          workDone: "Replaced hose and tested circuit",
          technician: "Site fitter",
          shift: { reference: "SHIFT-A", revision: 3 },
          reason: "Signed job sheet",
          operation: randomUUID(),
        };
        await call(
          path,
          b.token,
          { ...finish, shift: { reference: "FALL", revision: 1 } },
          400,
        );
        await call(
          path,
          b.token,
          { ...finish, shift: { reference: "SHIFT-A", revision: 1 } },
          400,
        );
        await call(
          path,
          b.token,
          { ...finish, performedOn: "2026-11-19" },
          400,
        );
        await call(
          path,
          b.token,
          { ...finish, performedOn: "9999-01-01" },
          400,
        );
        assert.deepEqual(
          await call(path, b.token, finish),
          await call(path, b.token, finish),
        );
        const correction = {
          ...finish,
          expectedRevision: 3,
          workDone: "Replaced hose and verified pressure",
          reason: "Added pressure check",
          operation: randomUUID(),
        };
        await call(path, a.token, correction);
        await call(
          path,
          b.token,
          { ...correction, expectedRevision: 4, operation: randomUUID() },
          403,
        );
        await call(
          path,
          a.token,
          { ...plan, expectedRevision: 4, operation: randomUUID() },
          409,
        );
        await call(base + "/equipment/void", a.token, {
          reference: "SHIFT-A",
          expectedRevision: 3,
          reason: "Superseded operator sheet",
          operation: randomUUID(),
        });
        const record = (await read()).records[0];
        assert.equal(record.superseded, true);
        assert.equal(record.down, 40);
        assert.equal(record.shift_revision, 3);
        assert.equal(record.status, "completed");
        assert.equal(record.machine_name, "Excavator 01");
        assert.equal(record.can_complete, false);
        await call(path, a.token, {
          ...correction,
          expectedRevision: 4,
          operation: randomUUID(),
        });
        assert.equal((await read()).records.length, 5);
        const other = {
          ...plan,
          reference: "PM-02",
          kind: "preventive",
          operation: randomUUID(),
        };
        await call(path, a.token, other);
        const cancel = {
          action: "cancel",
          reference: other.reference,
          expectedRevision: 1,
          reason: "Replaced with annual service",
          operation: randomUUID(),
        };
        await call(path, b.token, cancel, 403);
        const results = await Promise.all(
          [cancel, { ...cancel, operation: randomUUID() }].map(
            async (body) =>
              (
                await fetch(env.WEB_ORIGIN + path, {
                  method: "POST",
                  headers: {
                    Origin: env.WEB_ORIGIN,
                    "Content-Type": "application/json",
                    Authorization: "Bearer " + a.token,
                  },
                  body: JSON.stringify(body),
                })
              ).status,
          ),
        );
        assert.deepEqual(results.sort(), [201, 409]);
        await call(
          path,
          a.token,
          { ...other, expectedRevision: 2, operation: randomUUID() },
          409,
        );
        assert.equal(
          (await read()).records.filter(
            (r: { status: string }) => r.status === "cancelled",
          ).length,
          1,
        );
        await assert.rejects(
          db.query(
            "UPDATE equipment_maintenance SET scope='changed' WHERE reference='PM-02'",
          ),
        );
      },
    );
    await runCase(
      "machine hires preserve agreed rates, physical custody and estimated charges under competing bookings and returns",
      async () => {
        const url = base + "/equipment/rentals",
          suppliers = base + "/suppliers",
          profile = {
            code: "HIRE-CO",
            name: "Fleet supplier",
            trade: "Plant rental",
            contact_email: "fleet@example.test",
            active: true,
            expectedRevision: 0,
            operation: randomUUID(),
          };
        const vendor = await call(suppliers, a.token, profile);
        const book = {
          action: "book",
          reference: "RENT-A",
          asset: "EX-01",
          assetRevision: 1,
          supplier: vendor.id,
          supplierRevision: 1,
          from: "2026-11-01",
          through: "2026-11-07",
          currency: "INR",
          basis: "week_prorated",
          rate: "100.0050",
          terms: "Calendar days including receipt and return",
          expectedRevision: 0,
          reason: "Signed hire schedule",
          operation: randomUUID(),
        };
        const rows = async () =>
          (await call(url, a.token)).records as {
            reference: string;
            revision: number;
            planned_estimate: string;
            returned_estimate: string | null;
            rate: string;
            supplier_name: string;
            returned_days: number;
            status: string;
            outstanding_agreement: string | null;
            accrued_estimate: string | null;
          }[];
        await call(url, b.token, undefined, 403);
        await call(url, b.token, book, 403);
        await call(url, c.token, undefined, 404);
        await call(url, a.token, { ...book, rate: "12.12345" }, 400);
        await call(url, a.token, { ...book, assetRevision: 99 }, 409);
        await call(url, a.token, { ...book, supplier: randomUUID() }, 409);
        const candidates = [
          book,
          { ...book, reference: "RENT-B", operation: randomUUID() },
        ];
        const results = await Promise.all(
          candidates.map(
            async (payload) =>
              (
                await fetch(env.WEB_ORIGIN + url, {
                  method: "POST",
                  headers: {
                    Origin: env.WEB_ORIGIN,
                    Authorization: "Bearer " + a.token,
                    "Content-Type": "application/json",
                  },
                  body: JSON.stringify(payload),
                })
              ).status,
          ),
        );
        assert.deepEqual([...results].sort(), [201, 409]);
        const original = candidates[results.indexOf(201)],
          ref = original.reference;
        assert.deepEqual(await call(url, a.token, original), {
          reference: ref,
          revision: 1,
        });
        await call(url, a.token, { ...original, rate: "5" }, 409);
        const line = () =>
          rows().then((v) => v.find((r) => r.reference === ref)!);
        assert.equal((await line()).planned_estimate, "100.01");
        const longEstimate = (
          await db.query(
            "SELECT equipment_hire_estimate(999999999999.9999,'week_prorated',999999)::text total",
          )
        ).rows[0].total;
        const exactCents = (9999999999999999n * 999999n + 350n) / 700n;
        assert.equal(
          longEstimate,
          exactCents / 100n + "." + String(exactCents % 100n).padStart(2, "0"),
        );
        const edit = {
          ...original,
          expectedRevision: 1,
          through: "2026-11-08",
          reason: "One additional day",
          operation: randomUUID(),
        };
        await call(url, a.token, edit);
        assert.equal((await line()).planned_estimate, "114.29");
        const future = {
          ...book,
          reference: "NEXT",
          from: "2026-11-09",
          through: "2026-11-12",
          operation: randomUUID(),
          basis: "day",
          rate: "85.5000",
        };
        await call(url, a.token, future);
        const receipt = {
          action: "receive",
          reference: ref,
          expectedRevision: 2,
          onHire: "2026-11-01",
          reason: "Signed delivery docket",
          operation: randomUUID(),
        };
        await call(url, a.token, { ...receipt, onHire: "2099-01-01" }, 400);
        await call(url, a.token, receipt);
        await call(
          url,
          a.token,
          { ...edit, rate: "10", expectedRevision: 3, operation: randomUUID() },
          409,
        );
        await call(suppliers, a.token, {
          ...profile,
          name: "New fleet name",
          expectedRevision: 1,
          operation: randomUUID(),
        });
        assert.equal((await line()).supplier_name, "Fleet supplier");
        assert.equal((await line()).rate, "100.0050");
        assert.equal(
          (await rows()).find((r) => r.reference === "NEXT")
            ?.outstanding_agreement,
          ref,
        );
        await call(
          url,
          a.token,
          {
            ...receipt,
            reference: "NEXT",
            expectedRevision: 1,
            onHire: "2026-11-09",
            operation: randomUUID(),
          },
          409,
        );
        const returned = {
          action: "return",
          reference: ref,
          expectedRevision: 3,
          offHire: "2026-11-03",
          reason: "Gate return docket",
          operation: randomUUID(),
        };
        await call(url, a.token, { ...returned, offHire: "2026-10-31" }, 400);
        assert.deepEqual(
          await call(url, a.token, returned),
          await call(url, a.token, returned),
        );
        assert.equal((await line()).returned_estimate, "42.86");
        assert.equal((await line()).returned_days, 3);
        const reviseDates = {
          action: "correct_dates",
          reference: ref,
          expectedRevision: 4,
          onHire: "2026-11-01",
          offHire: "2026-11-04",
          reason: "Gate log confirmed next day",
          operation: randomUUID(),
        };
        await call(url, a.token, reviseDates);
        assert.equal((await line()).returned_estimate, "57.15");
        const short = {
          ...book,
          reference: "GAP",
          from: "2026-11-05",
          through: "2026-11-05",
          supplierRevision: 2,
          operation: randomUUID(),
        };
        await call(url, a.token, short);
        await call(url, a.token, {
          ...receipt,
          reference: "GAP",
          expectedRevision: 1,
          onHire: "2026-11-05",
          operation: randomUUID(),
        });
        await call(
          url,
          a.token,
          {
            ...reviseDates,
            expectedRevision: 5,
            offHire: "2026-11-05",
            operation: randomUUID(),
          },
          409,
        );
        await call(url, a.token, {
          action: "cancel",
          reference: "NEXT",
          expectedRevision: 1,
          reason: "Another machine selected",
          operation: randomUUID(),
        });
        await call(url, a.token, {
          action: "return",
          reference: "GAP",
          expectedRevision: 2,
          offHire: "2026-11-05",
          reason: "Same-day release",
          operation: randomUUID(),
        });
        const lateBooking = {
          ...short,
          reference: "BACKDATED",
          from: "2026-11-06",
          through: "2026-11-07",
          rate: "85.5000",
          basis: "day",
          operation: randomUUID(),
        };
        await call(url, a.token, lateBooking);
        const laterBooking = {
          ...lateBooking,
          reference: "ON-HIRE-NOW",
          from: "2026-11-10",
          through: "2026-11-15",
          operation: randomUUID(),
        };
        await call(url, a.token, laterBooking);
        await call(url, a.token, {
          ...receipt,
          reference: laterBooking.reference,
          expectedRevision: 1,
          onHire: "2026-11-10",
          operation: randomUUID(),
        });
        const logPeriod = {
          action: "record_period",
          reference: lateBooking.reference,
          expectedRevision: 1,
          onHire: "2026-11-06",
          offHire: "2026-11-07",
          reason: "Received both signed dockets",
          operation: randomUUID(),
        };
        await call(url, a.token, { ...logPeriod, offHire: "2026-11-10" }, 409);
        await call(url, a.token, logPeriod);
        assert.equal(
          (await rows()).find((r) => r.reference === lateBooking.reference)
            ?.returned_estimate,
          "171.00",
        );
        const history = (await rows()).filter((r) => r.reference === ref);
        assert.equal(history.length, 5);
        assert.equal(history[1].returned_estimate, "42.86");
        assert.equal(history[2].accrued_estimate, null);
        await assert.rejects(
          db.query("DELETE FROM equipment_hires WHERE reference='NEXT'"),
        );
      },
    );
    await runCase(
      "productivity counts each approved report and current worker day once and retains historical task attribution",
      async () => {
        const day = "2026-11-23",
          url = base + "/productivity?day=" + day,
          network = base + "/activity-network",
          resources = network + "/resources",
          attendance = base + "/attendance";
        const read = () => call(url, a.token);
        await call(url, b.token, undefined, 403);
        await call(url, c.token, undefined, 404);
        await call(
          base + "/productivity?day=2026-02-30",
          a.token,
          undefined,
          400,
        );
        assert.deepEqual((await read()).tasks, []);
        const activity = {
          code: "PROD-WORK",
          name: "Linked field task",
          task: task_id,
          calendar: "RES",
          calendarRevision: 1,
          earliestStart: day,
          duration: 1,
          predecessors: [],
          expectedRevision: 0,
          reason: "Document production crew",
          operation: randomUUID(),
        };
        await call(network, a.token, activity);
        const reservation = {
          reference: "PROD-BOOK",
          resource: "DAY",
          activity: activity.code,
          starts: day,
          ends: day,
          quantity: 2,
          expectedRevision: 0,
        };
        const preview = await call(
          resources + "/preview",
          a.token,
          reservation,
        );
        await call(resources + "/reserve", a.token, {
          ...reservation,
          preview: preview.preview,
          operation: randomUUID(),
          reason: "Crew for field task",
        });
        const allocation = { reference: reservation.reference, revision: 1 };
        const present = (
          worker: string,
          minutes: number,
          expectedRevision: number,
          linked: boolean,
        ) =>
          call(attendance, b.token, {
            worker,
            day,
            minutes,
            status: "present",
            allocation: linked ? allocation : null,
            expectedRevision,
            operation: randomUUID(),
            reason: "Recorded at site",
          });
        for (const worker of ["PROD-A", "PROD-B", "PROD-C"])
          await call(attendance + "/roster", a.token, {
            worker,
            name: worker,
            crew: "DAY",
            active: true,
            effectiveFrom: day,
            expectedRevision: 0,
            operation: randomUUID(),
            reason: "Site roster",
          });
        await present("PROD-A", 60, 0, true);
        await present("PROD-B", 90, 0, true);
        let data = await read();
        assert.equal(data.tasks[0].rate, null);
        assert.equal(data.tasks[0].quantity, null);
        const submit = async (quantity: string, corrects?: string) =>
          (
            await call(base + "/reports", b.token, {
              ...body,
              work_date: day,
              quantity,
              corrects,
              operation: randomUUID(),
            })
          ).id;
        const approve = (id: string) =>
          call(base + "/reports/" + id + "/review", a.token, {
            decision: "approved",
            version: 1,
          });
        const first = await submit("2.000"),
          second = await submit("3.000");
        await approve(first);
        await approve(second);
        const corrected = await submit("5.000", second);
        data = await read();
        assert.deepEqual(
          [
            data.tasks.length,
            data.reports.length,
            data.labor.length,
            data.tasks[0].quantity,
            data.tasks[0].minutes,
            data.tasks[0].rate,
          ],
          [1, 2, 2, "5.000", "150", "2.000"],
        );
        await approve(corrected);
        await call(resources + "/release", a.token, {
          reference: reservation.reference,
          expectedRevision: 1,
          reason: "Released after work",
          operation: randomUUID(),
        });
        await call(network, a.token, {
          ...activity,
          task: null,
          expectedRevision: 1,
          operation: randomUUID(),
        });
        await present("PROD-B", 120, 1, true);
        data = await read();
        assert.deepEqual(
          data.reports.map((r: { id: string }) => r.id).sort(),
          [first, corrected].sort(),
        );
        assert.deepEqual(
          [data.tasks[0].quantity, data.tasks[0].minutes, data.tasks[0].rate],
          ["7.000", "180", "2.333"],
        );
        assert.equal(data.labor[1].activity_revision, 1);
        await present("PROD-C", 25, 0, false);
        data = await read();
        assert.deepEqual(
          [
            data.tasks[0].unattributed_minutes,
            data.tasks[0].rate,
            data.labor[2].task_id,
          ],
          ["25", null, null],
        );
        const voidEntry = (worker: string, expectedRevision: number) =>
          call(attendance, b.token, {
            worker,
            day,
            status: "void",
            minutes: 0,
            allocation: null,
            expectedRevision,
            reason: "Correct time sheet",
            operation: randomUUID(),
          });
        await voidEntry("PROD-C", 1);
        assert.equal((await read()).tasks[0].rate, "2.333");
        await voidEntry("PROD-B", 2);
        await voidEntry("PROD-A", 1);
        data = await read();
        assert.deepEqual(
          [data.tasks[0].quantity, data.tasks[0].minutes, data.tasks[0].rate],
          ["7.000", null, null],
        );
      },
    );
    await runCase(
      "inspections retain issued items, failed observations, original private photos and independent follow-up reviews",
      async (inspectionTests) => {
        const url = base + "/inspections",
          templates = url + "/templates",
          read = (token: string) => call(url, token);
        const checklist = {
          operation: randomUUID(),
          code: "PIER",
          name: "Pier walkdown",
          expectedRevision: 0,
          items: ["Surface", "Marking"],
        };
        await call(url, c.token, undefined, 404);
        await call(templates, b.token, checklist, 403);
        await call(
          templates,
          a.token,
          { ...checklist, items: ["Surface", "surface"] },
          400,
        );
        const issued = await call(templates, a.token, checklist);
        assert.deepEqual(await call(templates, a.token, checklist), issued);
        await call(templates, a.token, { ...checklist, name: "Changed" }, 409);
        const observation = {
          operation: randomUUID(),
          code: "PIER",
          templateRevision: 1,
          package: package_id,
          day: "2026-11-20",
          area: "Pier 17",
          answers: [
            { outcome: "fail", note: "Surface damage at north face" },
            { outcome: "pass", note: "Badge visible" },
          ],
          photo: imageFixture("png", 117),
        };
        await call(
          url,
          b.token,
          { ...observation, package: randomUUID() },
          400,
        );
        await call(
          url,
          b.token,
          { ...observation, answers: [{ outcome: "fail", note: "" }] },
          400,
        );
        await call(
          url,
          b.token,
          { ...observation, answers: observation.answers.slice(1) },
          400,
        );
        await call(
          url,
          b.token,
          {
            ...observation,
            answers: [
              { outcome: "na", note: "Not checked" },
              { outcome: "na", note: "No access" },
            ],
          },
          400,
        );
        const [initial, retry] = await Promise.all([
          call(url, b.token, observation),
          call(url, b.token, observation),
        ]);
        assert.deepEqual(initial, retry);
        await call(url, b.token, { ...observation, area: "Another pier" }, 409);
        const decision = (
          i: string,
          token: string,
          value: string,
          reason: string,
          expected = 201,
        ) =>
          call(
            url + "/" + i + "/review",
            token,
            { decision: value, reason },
            expected,
          );
        await decision(
          initial.id,
          b.token,
          "returned",
          "Field self review",
          403,
        );
        await decision(initial.id, a.token, "recorded", "Site visit", 400);
        await call(templates, a.token, {
          ...checklist,
          expectedRevision: 1,
          operation: randomUUID(),
          items: ["Finish", "Marking", "Identification"],
        });
        await call(
          url,
          b.token,
          { ...observation, operation: randomUUID() },
          409,
        );
        assert.deepEqual(await call(url, b.token, observation), initial);
        const office = await read(a.token);
        assert.deepEqual(office.records[0].items, ["Surface", "Marking"]);
        assert.equal(
          office.records[0].photo_hash,
          createHash("sha256")
            .update(Buffer.from(observation.photo, "base64"))
            .digest("hex"),
        );
        const photoPath = url + "/" + initial.id + "/photo";
        const response = await fetch(env.WEB_ORIGIN + photoPath, {
          headers: { Authorization: "Bearer " + a.token },
        });
        assert.equal(response.status, 200);
        assert.equal(
          Buffer.from(await response.arrayBuffer()).toString("base64"),
          observation.photo,
        );
        await call(photoPath, c.token, undefined, 404);
        const third = await account("inspection-observer");
        const invitation = await call(base + "/invitations", a.token, {
          email: third.email,
        });
        await call("/v1/join", third.token, { code: invitation.code });
        assert.deepEqual((await read(third.token)).records, []);
        await call(photoPath, third.token, undefined, 404);
        await decision(
          initial.id,
          a.token,
          "returned",
          "Reinspect the repaired surface",
        );
        await decision(
          initial.id,
          a.token,
          "returned",
          "Reinspect the repaired surface",
        );
        await decision(initial.id, a.token, "returned", "Changed review", 409);
        const follow = {
          ...observation,
          previous: initial.id,
          day: "2026-11-21",
          answers: [
            { outcome: "pass", note: "Repaired" },
            { outcome: "na", note: "Marking removed with form" },
          ],
          operation: randomUUID(),
          photo: imageFixture("png", 118),
        };
        await call(url, third.token, follow, 409);
        await call(url, b.token, { ...follow, day: "2026-11-19" }, 409);
        await call(url, b.token, { ...follow, area: "Different pier" }, 409);
        const corrected = await call(url, b.token, follow);
        await call(url, b.token, { ...follow, operation: randomUUID() }, 409);
        const competing = await Promise.all(
          [
            [a.token, "recorded", "Reinspection documented"],
            [coordinator.token, "returned", "Request further evidence"],
          ].map(
            async ([token, decision, reason]) =>
              (
                await fetch(
                  env.WEB_ORIGIN + url + "/" + corrected.id + "/review",
                  {
                    method: "POST",
                    headers: {
                      Origin: env.WEB_ORIGIN,
                      "Content-Type": "application/json",
                      Authorization: "Bearer " + token,
                    },
                    body: JSON.stringify({ decision, reason }),
                  },
                )
              ).status,
          ),
        );
        assert.deepEqual(competing.sort(), [201, 409]);
        const records = (await read(a.token)).records;
        assert.deepEqual(
          [
            records.length,
            records[1].follow_up,
            records[0].previous_id,
            records[1].decision,
          ],
          [2, corrected.id, initial.id, "returned"],
        );
        assert.equal(records[1].outcomes[0], "fail");
        await inspectionTests.test(
          "non-conformances retain failed items, reasoned reassignment and independently reviewed evidence",
          async () => {
            const ncr = base + "/nonconformances";
            const reg = await call(ncr, a.token);
            const failed = reg.sources.find(
              (f: { source_id: string }) => f.source_id === initial.id,
            );
            assert.equal(failed.item, 1);
            assert.match(failed.label, /Surface/);
            const open = {
              operation: randomUUID(),
              reference: "NCR-P4",
              description: "Examine damage to pier edge",
              source: { kind: "inspection", id: initial.id, item: 1 },
              assignee: b.id,
              due: "2099-01-20",
            };
            await call(ncr, c.token, undefined, 404);
            await call(ncr, b.token, open, 403);
            await call(
              ncr,
              a.token,
              { ...open, source: { ...open.source, item: 2 } },
              400,
            );
            await call(ncr, a.token, { ...open, assignee: c.id }, 400);
            const [caseA, again] = await Promise.all([
              call(ncr, a.token, open),
              call(ncr, a.token, open),
            ]);
            assert.deepEqual(caseA, again);
            await call(
              ncr,
              a.token,
              {
                ...open,
                operation: randomUUID(),
                reference: "Duplicate finding",
              },
              409,
            );
            await call(
              ncr,
              a.token,
              { ...open, description: "Changed retry" },
              409,
            );
            assert.equal((await call(ncr, third.token)).records.length, 0);
            const path = ncr + "/" + caseA.id + "/events",
              change = {
                action: "assigned",
                operation: randomUUID(),
                expectedRevision: 0,
                assignee: third.id,
                due: "2099-01-22",
                reason: "Site supervisor handling the repair",
              };
            await call(path, a.token, change);
            assert.equal((await call(ncr, b.token)).records.length, 0);
            const field = await call(ncr, third.token);
            assert.equal(field.records[0].source_path, null);
            assert.equal(field.records[0].finding, observation.answers[0].note);
            assert.equal(
              field.events[0].responsible_name,
              "inspection-observer",
            );
            const evidence = await call(base + "/documents", a.token, {
              name: "Pier repair report",
              expectedRevision: 0,
              image: imageFixture("png", 122),
            });
            const submit = {
              action: "submitted",
              expectedRevision: 1,
              reason: "Edge repaired and evidence issued",
              operation: randomUUID(),
              document: evidence.id,
              documentRevision: 1,
            };
            await call(path, b.token, submit, 404);
            await call(path, a.token, submit, 403);
            await call(path, third.token, submit);
            const returned = {
              action: "returned",
              reason: "Supply signed site record",
              expectedRevision: 2,
              operation: randomUUID(),
            };
            await call(path, third.token, returned, 403);
            await call(path, a.token, returned);
            await call(path, a.token, {
              ...change,
              assignee: a.id,
              expectedRevision: 3,
              operation: randomUUID(),
            });
            const resubmit = {
              ...submit,
              expectedRevision: 4,
              operation: randomUUID(),
              reason: "Signed record checked on site",
            };
            assert.deepEqual(
              await call(path, a.token, resubmit),
              await call(path, a.token, resubmit),
            );
            const close = {
              action: "closed",
              expectedRevision: 5,
              reason: "Independent closeout review",
              operation: randomUUID(),
            };
            await call(path, a.token, close, 403);
            const responses = await Promise.all(
              [
                close,
                {
                  ...close,
                  operation: randomUUID(),
                  action: "returned",
                  reason: "Additional investigation",
                },
              ].map(
                async (payload) =>
                  (
                    await fetch(env.WEB_ORIGIN + path, {
                      method: "POST",
                      headers: {
                        Origin: env.WEB_ORIGIN,
                        "Content-Type": "application/json",
                        Authorization: "Bearer " + coordinator.token,
                      },
                      body: JSON.stringify(payload),
                    })
                  ).status,
              ),
            );
            assert.deepEqual(responses.sort(), [201, 409]);
            const closed = await call(ncr, a.token);
            assert.equal(closed.records[0].revision, 6);
            assert.equal(closed.events.length, 6);
            assert.equal(closed.events[1].document_revision, 1);
            assert.equal(
              (await call(base + "/export", a.token)).nonconformance_events
                .length,
              6,
            );
            await assert.rejects(
              db.query("DELETE FROM nonconformances WHERE id=$1", [caseA.id]),
            );
            await assert.rejects(
              db.query(
                "UPDATE nonconformance_events SET reason='rewrite' WHERE case_id=$1",
                [caseA.id],
              ),
            );
          },
        );
        await inspectionTests.test(
          "field defects retain original photo, project location and work package through return, reassignment and closure",
          async () => {
            const defects = base + "/defects",
              ncr = base + "/nonconformances";
            const observation = {
              operation: randomUUID(),
              location: location_id,
              package: package_id,
              day: "2026-11-20",
              severity: "major",
              title: "Damaged panel",
              description: "Corner cracked at the east elevation",
              photo: imageFixture("png", 124),
            };
            await call(defects, c.token, observation, 404);
            await call(
              defects,
              b.token,
              { ...observation, package: randomUUID() },
              400,
            );
            await call(
              defects,
              b.token,
              { ...observation, day: "2099-01-01" },
              400,
            );
            await call(
              defects,
              b.token,
              {
                ...observation,
                photo: Buffer.from("invalid photograph").toString("base64"),
              },
              400,
            );
            const [one, again] = await Promise.all([
              call(defects, b.token, observation),
              call(defects, b.token, observation),
            ]);
            assert.deepEqual(one, again);
            await call(
              defects,
              b.token,
              { ...observation, severity: "critical" },
              409,
            );
            const record = (await call(defects, b.token)).records[0];
            assert.equal(record.own, true);
            assert.equal((await call(defects, a.token)).records[0].own, false);
            await call(
              defects,
              b.token,
              { ...observation, offsetMinutes: 841 },
              400,
            );
            assert.equal(record.case_id, null);
            assert.equal(record.work_package, "Envelope");
            assert.equal(record.location, "East block");
            assert.equal(
              record.photo_hash,
              createHash("sha256")
                .update(Buffer.from(observation.photo, "base64"))
                .digest("hex"),
            );
            const photo = defects + "/" + one.id + "/photo";
            const bytes = async (token: string) =>
              Buffer.from(
                await (
                  await fetch(env.WEB_ORIGIN + photo, {
                    headers: { Authorization: "Bearer " + token },
                  })
                ).arrayBuffer(),
              ).toString("base64");
            assert.equal(await bytes(b.token), observation.photo);
            assert.equal((await call(defects, third.token)).records.length, 0);
            await call(photo, third.token, undefined, 404);
            await call(photo, c.token, undefined, 404);
            const open = {
              source: { kind: "defect", id: one.id },
              assignee: third.id,
              reference: "NCR-D1",
              description: "Replace the damaged panel",
              due: "2026-12-22",
              operation: randomUUID(),
            };
            await call(ncr, a.token, { ...open, due: "2020-01-01" }, 400);
            const opened = await call(ncr, a.token, open);
            await call(
              ncr,
              a.token,
              { ...open, operation: randomUUID(), reference: "Another case" },
              409,
            );
            assert.equal(await bytes(third.token), observation.photo);
            assert.equal(
              (await call(ncr, third.token)).records.find(
                (r: { id: string }) => r.id === opened.id,
              ).source_path,
              "/defects/" + one.id + "/photo",
            );
            const events = ncr + "/" + opened.id + "/events";
            const doc = await call(base + "/documents", a.token, {
              name: "Defect repair verification",
              expectedRevision: 0,
              image: imageFixture("png", 125),
            });
            const submit = {
              action: "submitted",
              reason: "Replacement fitted",
              document: doc.id,
              documentRevision: 1,
              expectedRevision: 0,
              operation: randomUUID(),
            };
            await call(events, third.token, submit);
            await call(events, a.token, {
              action: "returned",
              reason: "Check the joint",
              expectedRevision: 1,
              operation: randomUUID(),
            });
            const assign = {
              action: "assigned",
              reason: "Field observer to verify the joint",
              assignee: b.id,
              due: "2026-12-24",
              expectedRevision: 2,
              operation: randomUUID(),
            };
            await call(events, a.token, { ...assign, due: "2000-01-01" }, 400);
            await call(events, a.token, assign);
            await call(photo, third.token, undefined, 404);
            assert.equal((await call(defects, third.token)).records.length, 0);
            await call(events, b.token, {
              ...submit,
              reason: "Replacement joint verified",
              expectedRevision: 3,
              operation: randomUUID(),
            });
            await call(events, a.token, {
              action: "closed",
              reason: "Replacement verified independently",
              expectedRevision: 4,
              operation: randomUUID(),
            });
            const closed = (await call(defects, b.token)).records[0];
            assert.equal(closed.case_status, "closed");
            assert.equal(closed.case_reference, "NCR-D1");
            assert.equal(closed.description, observation.description);
            assert.equal(closed.photo_hash, record.photo_hash);
            assert.equal(await bytes(a.token), observation.photo);
            const exported = (await call(base + "/export", a.token))
              .field_defects;
            assert.equal(exported.length, 1);
            assert.ok(!("photo_key" in exported[0]));
            const connection = await db.connect();
            try {
              await connection.query("BEGIN");
              const insertLocalDay = (offset: number) =>
                connection.query(
                  `INSERT INTO field_defects(project_id,location_id,package_id,title,description,severity,
                  observed_on,photo_key,photo_hash,actor,operation,fingerprint,reported_at,offset_minutes)
                 SELECT project_id,location_id,package_id,title,description,severity,
                  '2026-01-02',photo_key,photo_hash,actor,gen_random_uuid(),fingerprint,'2026-01-01T20:00:00Z',$2
                 FROM field_defects WHERE id=$1`,
                  [one.id, offset],
                );
              assert.equal((await insertLocalDay(330)).rowCount, 1);
              await assert.rejects(insertLocalDay(0), { code: "23514" });
            } finally {
              await connection.query("ROLLBACK");
              connection.release();
            }
            await assert.rejects(
              db.query(
                "UPDATE field_defects SET severity='minor' WHERE id=$1",
                [one.id],
              ),
            );
          },
        );
        await inspectionTests.test(
          "corrective work retains the cause, rework and independently verified evidence",
          async () => {
            const path = base + "/corrective-actions";
            const options = await call(path, a.token);
            const source = options.cases.find(
              (r: { reference: string }) => r.reference === "NCR-D1",
            );
            const doc = options.documents.find(
              (r: { name: string }) => r.name === "Defect repair verification",
            );
            const plan = {
              operation: randomUUID(),
              case: source.id,
              reference: "CA-D1",
              cause: "Unprotected edge during transport",
              remedy: "Fit edge guards at loading",
              criterion: "Two successive deliveries arrive undamaged",
              assignee: b.id,
              due: "2099-02-01",
            };
            await call(path, c.token, undefined, 404);
            await call(path, b.token, plan, 403);
            await call(path, a.token, { ...plan, case: randomUUID() }, 400);
            await call(path, a.token, { ...plan, due: "2000-01-01" }, 400);
            const [made, retry] = await Promise.all([
              call(path, a.token, plan),
              call(path, a.token, plan),
            ]);
            assert.deepEqual(made, retry);
            await call(
              path,
              a.token,
              { ...plan, remedy: "Different work" },
              409,
            );
            await call(
              path,
              a.token,
              { ...plan, operation: randomUUID(), reference: "ca-d1" },
              409,
            );
            assert.equal(
              (await call(path, b.token)).plans[0].case_reference,
              "NCR-D1",
            );
            assert.deepEqual((await call(path, third.token)).plans, []);
            const events = path + "/" + made.id + "/events";
            const implement = {
              action: "implemented",
              expectedRevision: 0,
              reason: "Edge guards fitted",
              document: doc.id,
              documentRevision: doc.revision,
              operation: randomUUID(),
            };
            await call(events, third.token, implement, 404);
            await call(events, a.token, implement, 403);
            await call(
              events,
              b.token,
              { ...implement, documentRevision: 999 },
              400,
            );
            await call(events, b.token, implement);
            const rework = {
              action: "returned",
              expectedRevision: 1,
              reason: "Show two delivery checks",
              operation: randomUUID(),
            };
            await call(events, b.token, rework, 403);
            await call(events, a.token, rework);
            const assign = {
              action: "assigned",
              expectedRevision: 2,
              reason: "Manager handling the loading bay",
              assignee: a.id,
              due: "2099-02-15",
              operation: randomUUID(),
            };
            await call(events, a.token, assign);
            assert.equal((await call(path, b.token)).events.length, 0);
            await call(events, b.token, implement, 404);
            await call(events, a.token, {
              ...implement,
              expectedRevision: 3,
              operation: randomUUID(),
            });
            const effective = {
              ...implement,
              action: "effective",
              operation: randomUUID(),
              expectedRevision: 4,
              reason: "Both inspected deliveries show intact edges",
            };
            await call(events, a.token, effective, 403);
            const [first, second] = await Promise.all([
              call(events, coordinator.token, effective),
              call(events, coordinator.token, effective),
            ]);
            assert.deepEqual(first, second);
            await call(
              events,
              coordinator.token,
              { ...effective, operation: randomUUID() },
              409,
            );
            const final = await call(path, a.token);
            assert.equal(final.plans[0].status, "effective");
            assert.equal(final.plans[0].cause, plan.cause);
            assert.equal(final.events.length, 5);
            assert.equal(final.events[0].document_revision, doc.revision);
            assert.equal(final.events[1].reason, rework.reason);
            assert.equal(final.events[4].reason, effective.reason);
            const exported = await call(base + "/export", a.token);
            assert.equal(exported.corrective_actions[0].id, made.id);
            assert.equal(exported.corrective_action_events.length, 5);
            await assert.rejects(
              db.query(
                "UPDATE corrective_actions SET cause='rewrite' WHERE id=$1",
                [made.id],
              ),
            );
            await assert.rejects(
              db.query(
                "DELETE FROM corrective_action_events WHERE plan_id=$1",
                [made.id],
              ),
            );
          },
        );
        await inspectionTests.test(
          "walkdowns preserve photographs, assigned repairs, independent checks and serialized closure",
          async () => {
            const path = base + "/snag-lists",
              reg = await call(path, a.token),
              defect = reg.defects[0],
              doc = reg.documents.find(
                (r: { name: string }) =>
                  r.name === "Defect repair verification",
              );
            const list = {
              reference: "SN-EAST",
              location: location_id,
              package: package_id,
              day: "2026-11-20",
              offsetMinutes: 330,
              operation: randomUUID(),
            };
            await call(path, c.token, undefined, 404);
            await call(path, b.token, list, 403);
            await call(path, a.token, { ...list, day: "2099-05-01" }, 400);
            const headers = await Promise.all([
              call(path, a.token, list),
              call(path, a.token, list),
            ]);
            assert.deepEqual(headers[0], headers[1]);
            const prefix = path + "/" + headers[0].id,
              close = {
                itemCount: 1,
                reason: "All repairs checked during walkdown",
                operation: randomUUID(),
              };
            await call(prefix + "/close", a.token, close, 409);
            const attach = {
              defect: defect.id,
              assignee: b.id,
              due: "2099-01-01",
              instruction: "Repair panel edge",
              operation: randomUUID(),
            };
            await call(
              prefix + "/items",
              a.token,
              { ...attach, due: "2000-01-01" },
              400,
            );
            const other = (
              await call(base + "/dimensions/locations", a.token, {
                name: "West snag walkdown",
              })
            ).id;
            const second = await call(path, a.token, {
              ...list,
              operation: randomUUID(),
              reference: "SN-WEST",
              location: other,
            });
            await call(path + "/" + second.id + "/items", a.token, attach, 400);
            const item = await call(prefix + "/items", a.token, attach);
            await call(
              prefix + "/items",
              a.token,
              { ...attach, operation: randomUUID() },
              409,
            );
            const detail = path + "/items/" + item.id,
              events = detail + "/events";
            assert.equal((await call(path, third.token)).lists.length, 0);
            await call(detail + "/photo", third.token, undefined, 404);
            const view = (await call(path, b.token)).items[0];
            const original = await fetch(env.WEB_ORIGIN + detail + "/photo", {
              headers: { Authorization: "Bearer " + b.token },
            });
            assert.equal(original.status, 200);
            assert.equal(
              createHash("sha256")
                .update(Buffer.from(await original.arrayBuffer()))
                .digest("hex"),
              view.photo_hash,
            );
            const repair = {
              action: "repaired",
              reason: "Panel edge repaired",
              document: doc.id,
              documentRevision: doc.revision,
              expectedRevision: 0,
              operation: randomUUID(),
            };
            await call(events, a.token, repair, 403);
            await call(
              events,
              b.token,
              { ...repair, documentRevision: 999 },
              400,
            );
            await call(events, b.token, repair);
            await call(prefix + "/close", a.token, close, 409);
            await call(events, a.token, {
              action: "returned",
              reason: "Refinish the edge",
              expectedRevision: 1,
              operation: randomUUID(),
            });
            await call(events, a.token, {
              action: "assigned",
              reason: "Manager to rectify",
              assignee: a.id,
              due: "2099-02-01",
              expectedRevision: 2,
              operation: randomUUID(),
            });
            await call(detail + "/photo", b.token, undefined, 404);
            await call(events, b.token, repair, 404);
            const photoRepair = {
              action: "repaired",
              reason: "Refinished the corner",
              photo: imageFixture("png", 128),
              expectedRevision: 3,
              operation: randomUUID(),
            };
            await call(
              events,
              a.token,
              { ...photoRepair, document: doc.id, documentRevision: 1 },
              400,
            );
            await call(
              events,
              a.token,
              {
                ...photoRepair,
                photo: Buffer.from("invalid").toString("base64"),
              },
              400,
            );
            const submissions = await Promise.all([
              call(events, a.token, photoRepair),
              call(events, a.token, photoRepair),
            ]);
            assert.deepEqual(submissions[0], submissions[1]);
            await call(
              events,
              a.token,
              { ...photoRepair, photo: imageFixture("png", 129) },
              409,
            );
            const repairBytes = detail + "/events/4/photo";
            await call(repairBytes, b.token, undefined, 404);
            await call(repairBytes, c.token, undefined, 404);
            await call(detail + "/events/1/photo", a.token, undefined, 404);
            const downloaded = await fetch(env.WEB_ORIGIN + repairBytes, {
              headers: { Authorization: "Bearer " + coordinator.token },
            });
            assert.equal(downloaded.status, 200);
            assert.match(
              downloaded.headers.get("cache-control") ?? "",
              /no-store/,
            );
            assert.equal(
              Buffer.from(await downloaded.arrayBuffer()).toString("base64"),
              photoRepair.photo,
            );
            const exportedRepair = (
              await call(base + "/export", a.token)
            ).snag_item_events.find(
              (r: { id: string }) => r.id === submissions[0].id,
            );
            assert.equal(
              exportedRepair.photo_hash,
              createHash("sha256")
                .update(Buffer.from(photoRepair.photo, "base64"))
                .digest("hex"),
            );
            assert.ok(!("photo_key" in exportedRepair));
            const verify = {
              action: "verified",
              reason: "Inspected finished edge",
              expectedRevision: 4,
              operation: randomUUID(),
            };
            await call(events, a.token, verify, 403);
            await call(events, coordinator.token, verify);
            const another = await call(base + "/defects", b.token, {
              operation: randomUUID(),
              title: "Second chipped panel",
              description: "Edge chip",
              photo: imageFixture("png", 127),
              location: location_id,
              package: package_id,
              severity: "minor",
              day: "2026-11-20",
            });
            const addSecond = {
              ...attach,
              defect: another.id,
              operation: randomUUID(),
            };
            const race = async (url: string, body: unknown) =>
              fetch(env.WEB_ORIGIN + url, {
                method: "POST",
                headers: {
                  "Content-Type": "application/json",
                  Origin: env.WEB_ORIGIN,
                  Authorization: "Bearer " + a.token,
                },
                body: JSON.stringify(body),
              });
            const [closed, added] = await Promise.all([
              race(prefix + "/close", close),
              race(prefix + "/items", addSecond),
            ]);
            assert.deepEqual([closed.status, added.status].sort(), [201, 409]);
            if (added.status === 201) {
              const extra =
                path + "/items/" + (await added.json()).id + "/events";
              await call(extra, b.token, {
                ...repair,
                operation: randomUUID(),
              });
              await call(extra, a.token, {
                ...verify,
                expectedRevision: 1,
                operation: randomUUID(),
              });
              close.itemCount = 2;
            }
            const closure = await call(prefix + "/close", a.token, close);
            assert.deepEqual(
              await call(prefix + "/close", a.token, close),
              closure,
            );
            const records = await call(path, a.token);
            assert.equal(
              records.lists.find((r: { id: string }) => r.id === headers[0].id)
                .close_reason,
              close.reason,
            );
            assert.equal(
              records.events.filter(
                (r: { item_id: string }) => r.item_id === item.id,
              ).length,
              5,
            );
            assert.equal(
              (await call(base + "/export", a.token)).snag_closures[0]
                .item_count,
              close.itemCount,
            );
            await assert.rejects(
              db.query("DELETE FROM snag_item_events WHERE item_id=$1", [
                item.id,
              ]),
            );
          },
        );
        const managerOwn = await call(url, a.token, {
          ...observation,
          operation: randomUUID(),
          templateRevision: 2,
          answers: [
            ...follow.answers,
            { outcome: "pass", note: "Tag visible" },
          ],
        });
        await decision(managerOwn.id, a.token, "recorded", "Self review", 403);
        await decision(
          managerOwn.id,
          coordinator.token,
          "recorded",
          "Independent walkdown",
        );
        const exported = await call(base + "/export", a.token);
        assert.equal(exported.quality_inspections.length, 3);
        assert.ok(!("photo_key" in exported.quality_inspections[0]));
        assert.equal(exported.inspection_reviews.length, 3);
        await assert.rejects(
          db.query(
            "UPDATE inspection_templates SET name='Changed' WHERE id=$1",
            [issued.id],
          ),
        );
        await assert.rejects(
          db.query("DELETE FROM quality_inspections WHERE id=$1", [initial.id]),
        );
        await assert.rejects(
          db.query("DELETE FROM inspection_reviews WHERE inspection_id=$1", [
            initial.id,
          ]),
        );
      },
    );
    await runCase(
      "overdue review delivery survives lock contention, policy changes and worker retries",
      verifyEscalations,
    );
    await runCase(
      "atomic import, retry, export and membership revocation",
      async () => {
        const operation = randomUUID(),
          batch = { operation, tasks: [task, { ...task, name: "Second bay" }] };
        await call(
          base + "/task-imports",
          a.token,
          { operation, tasks: [task, { ...task, location_id: randomUUID() }] },
          400,
        );
        assert.equal((await call(base, a.token)).tasks.length, 1);
        const result = await call(base + "/task-imports", a.token, batch);
        assert.equal(result.ids.length, 2);
        assert.deepEqual(
          await call(base + "/task-imports", a.token, batch),
          result,
        );
        const records = await call(base + "/export", a.token);
        assert.equal(records.tasks.length, 3);
        await call(base + "/export", b.token, undefined, 403);
        await call(base + "/members/" + b.id + "/revoke", a.token, {});
        await call(base, b.token, undefined, 404);
        await call(
          base + "/reports/" + reportId + "/photo",
          b.token,
          undefined,
          404,
        );
        assert.equal((await call("/v1/workspace", b.token)).projects.length, 0);
      },
    );
    await runCase(
      "owner controls privileged invitations, cancellation and revocation on live sessions",
      async () => {
        const invite = base + "/invitations";
        const privileged = { email: b.email, role: "manager" };
        const cancelled = await call(invite, a.token, privileged);
        await call("/v1/join", c.token, { code: cancelled.code }, 404);
        const pending = (await call(base, a.token)).pendingInvitations.find(
          (i: { id: string }) => i.id === cancelled.id,
        );
        assert.equal(pending.role, "manager");
        assert.deepEqual(Object.keys(pending).sort(), ["email", "id", "role"]);
        await call(invite + "/" + cancelled.id + "/cancel", a.token, {});
        await call("/v1/join", b.token, { code: cancelled.code }, 404);
        const granted = await call(invite, a.token, privileged);
        await call("/v1/join", b.token, { code: granted.code });
        const elevated = await call(base, b.token);
        assert.equal(elevated.role, "manager");
        assert.equal(elevated.companyOwner, false);
        await call(base + "/boq", b.token);
        await call(invite, b.token, { email: c.email, role: "manager" }, 403);
        const future = await call(invite, a.token, privileged);
        await call(invite + "/" + future.id + "/cancel", b.token, {}, 404);
        assert.ok(
          !(await call(base, b.token)).pendingInvitations.some(
            (i: { id: string }) => i.id === future.id,
          ),
        );
        const issued = await call(invite, b.token, { email: c.email });
        await call(base + "/members/" + a.id + "/revoke", b.token, {}, 404);
        await call(base + "/members/" + a.id + "/revoke", a.token, {}, 404);
        await call(base + "/members/" + b.id + "/revoke", a.token, {});
        await call(base + "/boq", b.token, undefined, 404);
        await call("/v1/join", b.token, { code: future.code }, 404);
        await call("/v1/join", c.token, { code: issued.code }, 404);
        const restored = await call(invite, a.token, { email: b.email });
        await call("/v1/join", b.token, { code: restored.code });
        assert.equal((await call(base, b.token)).role, "engineer");
        await call(base + "/boq", b.token, undefined, 403);
        await call(base + "/members/" + b.id + "/revoke", a.token, {});
      },
    );
    await runCase(
      "uppercase and lowercase project UUIDs serialize on the same advisory lock key",
      async () => {
        const lower = randomUUID().toLowerCase(),
          upper = lower.toUpperCase();
        const hashes = await db.query(
          `SELECT hashtextextended($1::uuid::text,14)=hashtextextended($2::uuid::text,14) AS standalone,
            hashtextextended($1::uuid::text || $3,1)=hashtextextended($2::uuid::text || $3,1) AS composite,
            hashtextextended($1::uuid::text || $4 || $5::uuid::text,46)=hashtextextended($2::uuid::text || $4 || $6::uuid::text,46) AS operation`,
          [lower, upper, "Sheet-A", a.id, lower, upper],
        );
        assert.deepEqual(hashes.rows[0], {
          standalone: true,
          composite: true,
          operation: true,
        });
        const scoped = await call(
          "/v1/companies/" + company + "/projects",
          a.token,
          {
            name: "Canonical lock casing",
          },
        );
        const lowerId = scoped.id.toLowerCase(),
          upperId = scoped.id.toUpperCase();
        const matBody = (op: string) => ({
          operation: op,
          code: "LOCK-01",
          name: "Canonical steel",
          category: "Steel",
          unit: "kg",
          specification: "Grade 500",
          active: true,
          expectedRevision: 0,
        });
        const matResults = await Promise.allSettled([
          call(
            "/v1/projects/" + upperId + "/materials",
            a.token,
            matBody(randomUUID().toUpperCase()),
          ),
          call(
            "/v1/projects/" + lowerId + "/materials",
            a.token,
            matBody(randomUUID().toLowerCase()),
          ),
        ]);
        const matStatuses = matResults.map((r) =>
          r.status === "fulfilled" ? 201 : r.reason.actual,
        );
        assert.deepEqual(matStatuses.sort(), [201, 409]);

        const docBody = (op: string, img: string) => ({
          name: "Lock-Sheet",
          audience: "project",
          expectedRevision: 0,
          image: img,
        });
        const docResults = await Promise.allSettled([
          call(
            "/v1/projects/" + upperId + "/documents",
            a.token,
            docBody(randomUUID(), photo),
          ),
          call(
            "/v1/projects/" + lowerId + "/documents",
            a.token,
            docBody(randomUUID(), imageFixture("png", 73)),
          ),
        ]);
        const docStatuses = docResults.map((r) =>
          r.status === "fulfilled" ? 201 : r.reason.actual,
        );
        assert.deepEqual(docStatuses.sort(), [201, 409]);

        const opFirst = randomUUID().toUpperCase(),
          opSecond = randomUUID().toLowerCase();
        const ccBody = (op: string) => ({
          operation: op,
          code: "CC-LOCK",
          name: "Lock Cost Code",
          description: "Canonical UUID lock check",
          active: true,
          expectedRevision: 0,
        });
        const ccResults = await Promise.allSettled([
          call(
            "/v1/projects/" + upperId + "/cost-codes",
            a.token,
            ccBody(opFirst),
          ),
          call(
            "/v1/projects/" + lowerId + "/cost-codes",
            a.token,
            ccBody(opSecond),
          ),
        ]);
        const ccStatuses = ccResults.map((r) =>
          r.status === "fulfilled" ? 201 : r.reason.actual,
        );
        assert.deepEqual(ccStatuses.sort(), [201, 409]);
        const wonOp = ccResults[0].status === "fulfilled" ? opFirst : opSecond;
        const wonResult = (
          ccResults[0].status === "fulfilled" ? ccResults[0] : ccResults[1]
        ) as PromiseFulfilledResult<unknown>;
        const replay = await call(
          "/v1/projects/" + lowerId + "/cost-codes",
          a.token,
          ccBody(wonOp),
        );
        assert.deepEqual(replay, wonResult.value);
      },
    );
    await runCase(
      "Phase 4 commercial lifecycle: estimate, contract, settlements, retention payout, final account, profitability, reconciliation & contractor performance",
      async () => {
        const p4Mgr = await account(
          "p4-manager-" + randomBytes(3).toString("hex"),
        );
        const p4Eng = await account("p4-eng-" + randomBytes(3).toString("hex"));
        await checkPhase4CommercialLifecycle(
          call,
          db,
          { owner: a, manager: p4Mgr, engineer: p4Eng, outsider: c },
          company,
        );
      },
    );
    await runCase(
      "Pass 3 independent hand-calculated cash ledger reconciliation across API, Excel & PDF exports",
      async () => {
        const r3Mgr = await account(
          "r3-manager-" + randomBytes(3).toString("hex"),
        );
        const r3Eng = await account("r3-eng-" + randomBytes(3).toString("hex"));
        await checkCashLedgerReconciliation(
          call,
          env.WEB_ORIGIN,
          db,
          { owner: a, manager: r3Mgr, engineer: r3Eng },
          company,
        );
      },
    );
    await runCase(
      "Phase 5 procurement approvals & end-to-end requisition-to-inventory lifecycle",
      async () => {
        const suffix = randomBytes(3).toString("hex");
        const p5Mgr1 = await account("p5-mgr1-" + suffix);
        const p5Mgr2 = await account("p5-mgr2-" + suffix);
        const p5Mgr3 = await account("p5-mgr3-" + suffix);
        const p5Eng = await account("p5-eng-" + suffix);
        await checkPhase5ProcurementLifecycle(
          call,
          db,
          {
            owner: a,
            mgr1: p5Mgr1,
            mgr2: p5Mgr2,
            mgr3: p5Mgr3,
            eng: p5Eng,
            outsider: c,
          },
          company,
        );
      },
    );
    await runCase(
      "Phase 6 planning & scheduling lifecycle: FS/SS/FF/SF dependencies, lags, calendars, resources, baseline, delays, scenarios, recovery & exchange",
      async () => {
        const suffix = randomBytes(3).toString("hex");
        const p6Mgr1 = await account("p6-mgr-" + suffix);
        const p6Eng = await account("p6-eng-" + suffix);
        await checkPhase6SchedulingLifecycle(
          call,
          db,
          { owner: a, mgr1: p6Mgr1, eng: p6Eng, outsider: c },
          company,
        );
      },
    );
    await runCase(
      "Phase 9 document repository, controlled distribution, superseded protection & configurable workflow engine",
      async () => {
        const suffix = randomBytes(3).toString("hex");
        const p9Mgr1 = await account("p9-mgr1-" + suffix);
        const p9Mgr2 = await account("p9-mgr2-" + suffix);
        const p9Eng = await account("p9-eng-" + suffix);
        await checkPhase9DocumentsWorkflowLifecycle(
          call,
          db,
          { owner: a, mgr1: p9Mgr1, mgr2: p9Mgr2, eng: p9Eng, outsider: c },
          company,
        );
      },
    );
    await runCase(
      "Phase 10 control tower, financial forecasts, multi-currency totals, late corrections, grant revocation & exports",
      async () => {
        const suffix = randomBytes(3).toString("hex");
        const p10Mgr = await account("p10-mgr-" + suffix);
        const p10Eng = await account("p10-eng-" + suffix);
        const p10RestrictedApprover = await account("p10-restricted-" + suffix);
        await checkPhase10ControlTower(
          call,
          env.WEB_ORIGIN,
          db,
          {
            owner: a,
            manager: p10Mgr,
            engineer: p10Eng,
            outsider: c,
            restrictedApprover: p10RestrictedApprover,
          },
          company,
        );
      },
    );
    await runCase(
      "Phase 11 AI intelligence: role assistants, prompt-injection isolation, abstention, memory, isolated simulation, multilingual voice & photo drafts",
      async () => {
        const suffix = randomBytes(3).toString("hex");
        const p11Mgr = await account("p11-mgr-" + suffix);
        const p11Eng = await account("p11-eng-" + suffix);
        await checkPhase11Intelligence(
          call,
          db,
          { owner: a, manager: p11Mgr, engineer: p11Eng, outsider: c },
          company,
        );
      },
    );
    await runCase(
      "Phase 12 handover documentation package, project archival lock, org settings, entitlements, master data, notifications & signed webhooks",
      async () => {
        const suffix = randomBytes(3).toString("hex");
        const p12Mgr = await account("p12-mgr-" + suffix);
        const p12Eng = await account("p12-eng-" + suffix);
        const p12Out = await account("p12-out-" + suffix);
        await checkPhase12HandoverEnterprise(
          call,
          env.WEB_ORIGIN,
          db,
          { owner: a, manager: p12Mgr, engineer: p12Eng, outsider: p12Out },
          company,
          evidence,
        );
      },
    );
    await runCase(
      "Phase 13 security, MFA/TOTP, recovery session invalidation, legal holds, retention disposal & account anonymization",
      async () => {
        const suffix = randomBytes(3).toString("hex");
        const p13Mgr = await account("p13-mgr-" + suffix);
        const p13Eng = await account("p13-eng-" + suffix);
        const p13Out = await account("p13-out-" + suffix);
        await checkPhase13SecurityOps(
          call,
          env.WEB_ORIGIN,
          db,
          { owner: a, manager: p13Mgr, engineer: p13Eng, outsider: p13Out },
          company,
        );
      },
    );
    await runCase(
      "Phase 15 WBS hierarchy, subtasks, Kanban, project issues, site instructions, daily work logs, collaboration & relationship graph",
      async () => {
        const suffix = randomBytes(3).toString("hex");
        const p15Mgr = await account("p15-mgr-" + suffix);
        const p15Eng = await account("p15-eng-" + suffix);
        const p15Out = await account("p15-out-" + suffix);
        await checkPhase15Execution(
          call,
          env.WEB_ORIGIN,
          db,
          { owner: a, manager: p15Mgr, engineer: p15Eng, outsider: p15Out },
          company,
        );
      },
    );
    await runCase("session revocation denies subsequent requests", async () => {
      await call("/api/auth/sign-out", b.token, {}, 200);
      await call(base, b.token, undefined, 401);
    });
  },
);
