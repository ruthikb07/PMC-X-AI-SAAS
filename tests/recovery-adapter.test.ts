import test from "node:test";
import assert from "node:assert/strict";
import { createHmac, randomBytes, randomUUID } from "node:crypto";
import { createServer } from "node:http";
import { execFile, execFileSync } from "node:child_process";
import { promisify } from "node:util";
import { Pool } from "pg";
import type { AddressInfo } from "node:net";
import { ServiceUnavailableException } from "@nestjs/common";
import { hashPassword } from "better-auth/crypto";
import { checkTransactionalEmail } from "./transactional-email.ts";
import "./docker-ci.ts";
test("recovery delivery fails closed on bad config, stays uniform on outage, and recovers via durable outbox", async (t) => {
  const originalDatabase = process.env.DATABASE_URL!;
  const url = new URL(originalDatabase);
  assert.ok(["127.0.0.1", "localhost"].includes(url.hostname));
  const admin = new Pool({ connectionString: originalDatabase });
  const name = "cos_recovery_test_" + randomBytes(8).toString("hex");
  await admin.query("CREATE DATABASE " + name);
  t.after(async () => {
    process.env.DATABASE_URL = originalDatabase;
    await admin.query("DROP DATABASE " + name + " WITH (FORCE)");
    await admin.end();
  });
  url.pathname = "/" + name;
  process.env.DATABASE_URL = url.href;
  execFileSync(process.execPath, [
    "--import",
    "tsx",
    "apps/api/src/migrate.ts",
  ]);
  const { pool } = await import("../apps/api/src/config.ts");
  const { SecurityOpsController, processPendingRecoveryDeliveries } =
    await import("../apps/api/src/security-ops.ts");
  const controller = new SecurityOpsController();
  const userId = randomUUID();
  const email = `recovery-adapter-${userId}@example.test`;
  const initialHash = await hashPassword(
    "Initial-" + randomBytes(12).toString("hex") + "!",
  );

  await pool.query(
    `INSERT INTO "user"(id,name,email,"emailVerified","createdAt","updatedAt")
     VALUES($1,$2,$3,true,now(),now())`,
    [userId, "Recovery Adapter Tester", email],
  );
  await pool.query(
    `INSERT INTO "account"(id,"accountId","providerId","userId",password,"createdAt","updatedAt")
     VALUES($1,$2,'credential',$2,$3,now(),now())`,
    [randomUUID(), userId, initialHash],
  );

  let failWebhook = true;
  let redirectWebhook = false;
  let slowWebhook = false;
  let redirectedRequests = 0;
  let providerRequests = 0;
  const delivered: { body: string; sig: string | undefined }[] = [];
  const server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      providerRequests++;
      if (req.url === "/redirected") redirectedRequests++;
      if (redirectWebhook && req.url === "/recover") {
        res.writeHead(307, { location: "/redirected" });
        res.end();
        return;
      }
      if (slowWebhook) {
        setTimeout(() => {
          if (!res.writableEnded) {
            res.statusCode = 202;
            res.end("late");
          }
        }, 3200);
        return;
      }
      if (failWebhook) {
        res.statusCode = 503;
        res.end("delivery unavailable");
        return;
      }
      delivered.push({
        body: Buffer.concat(chunks).toString("utf8"),
        sig: req.headers["x-cos-recovery-signature"] as string | undefined,
      });
      res.statusCode = 202;
      res.end("queued");
    });
  });

  const prevEnv = process.env.NODE_ENV;
  const prevUrl = process.env.COS_RECOVERY_WEBHOOK_URL;
  const prevSecret = process.env.COS_RECOVERY_WEBHOOK_SECRET;
  try {
    // 1. Production mode without delivery adapter must fail closed (HTTP 503), never silently succeed
    process.env.NODE_ENV = "production";
    delete process.env.COS_RECOVERY_WEBHOOK_URL;
    await assert.rejects(
      () => controller.requestRecovery({ email }),
      (err: unknown) => err instanceof ServiceUnavailableException,
    );

    // 2. Webhook delivery failure (HTTP 503) must fail closed and roll back inserted recovery token
    await new Promise<void>((resolve) =>
      server.listen(0, "127.0.0.1", () => resolve()),
    );
    const port = (server.address() as AddressInfo).port;
    process.env.COS_RECOVERY_WEBHOOK_URL = `http://127.0.0.1:${port}/recover`;
    const localUrl = process.env.COS_RECOVERY_WEBHOOK_URL;
    const absent = { email: randomUUID() + "@example.test" };
    delete process.env.COS_RECOVERY_WEBHOOK_SECRET;
    await assert.rejects(
      () => controller.requestRecovery(absent),
      ServiceUnavailableException,
      "Delivery requires its own signing key before looking up an account",
    );
    process.env.COS_RECOVERY_WEBHOOK_SECRET = process.env.BETTER_AUTH_SECRET;
    await assert.rejects(
      () => controller.requestRecovery(absent),
      ServiceUnavailableException,
      "The authentication secret cannot also sign recovery delivery",
    );
    process.env.COS_RECOVERY_WEBHOOK_SECRET = randomBytes(32).toString("hex");
    process.env.COS_RECOVERY_WEBHOOK_URL = "http://recovery.example.invalid";
    await assert.rejects(
      () => controller.requestRecovery(absent),
      ServiceUnavailableException,
      "External recovery delivery requires TLS",
    );
    process.env.COS_RECOVERY_WEBHOOK_URL = localUrl;

    // 2. Webhook delivery outage (503, redirect refusal, timeout) must return IDENTICAL public response
    //    for both existing and absent emails while recording failed outbox state privately.
    const existingOutageRes = await controller.requestRecovery({ email });
    const absentOutageRes = await controller.requestRecovery(absent);
    assert.deepEqual(existingOutageRes, absentOutageRes);
    assert.equal(existingOutageRes.accepted, true);
    assert.equal(existingOutageRes.deliveryMode, "webhook");
    assert.equal(
      providerRequests,
      0,
      "The public request must complete without contacting the provider",
    );
    await promisify(execFile)(
      process.execPath,
      ["--import", "tsx", "scripts/recovery-deliveries.ts", "--once"],
      { env: { ...process.env, NODE_ENV: "test" } },
    );

    const failedRows = (
      await pool.query(
        `SELECT id, status, last_http_status, last_error_code, token_ciphertext
         FROM identity_recovery_deliveries WHERE user_id=$1`,
        [userId],
      )
    ).rows;
    assert.equal(failedRows.length, 1);
    assert.equal(failedRows[0].status, "failed");
    assert.equal(Number(failedRows[0].last_http_status), 503);
    assert.equal(failedRows[0].last_error_code, "webhook_http_error");
    assert.ok(failedRows[0].token_ciphertext);
    assert.ok(!String(failedRows[0].token_ciphertext).includes("cosrec_"));

    failWebhook = false;
    redirectWebhook = true;
    const redirectExisting = await controller.requestRecovery({ email });
    const redirectAbsent = await controller.requestRecovery(absent);
    assert.deepEqual(redirectExisting, redirectAbsent);
    assert.equal((await processPendingRecoveryDeliveries()).failed, 1);
    assert.equal(redirectedRequests, 0);
    assert.equal(delivered.length, 0);

    // Repeating a request cancels the older undelivered ('failed') row and its un-sent token
    const deliveryStatusesAfterRepeat = (
      await pool.query(
        `SELECT status, last_error_code, token_ciphertext IS NOT NULL AS has_cipher
         FROM identity_recovery_deliveries WHERE user_id=$1 ORDER BY created_at ASC`,
        [userId],
      )
    ).rows;
    assert.equal(deliveryStatusesAfterRepeat.length, 2);
    assert.equal(deliveryStatusesAfterRepeat[0].status, "cancelled");
    assert.equal(deliveryStatusesAfterRepeat[0].has_cipher, false);
    assert.equal(deliveryStatusesAfterRepeat[1].status, "failed");
    assert.equal(
      deliveryStatusesAfterRepeat[1].last_error_code,
      "webhook_unreachable",
    );

    // 3. Timeout handling persists webhook_timeout and does not leak account existence
    redirectWebhook = false;
    slowWebhook = true;
    const slowExisting = await controller.requestRecovery({ email });
    const slowAbsent = await controller.requestRecovery(absent);
    assert.deepEqual(slowExisting, slowAbsent);
    assert.equal((await processPendingRecoveryDeliveries()).failed, 1);
    const timeoutRow = (
      await pool.query(
        `SELECT id, status, last_error_code FROM identity_recovery_deliveries
         WHERE user_id=$1 ORDER BY created_at DESC LIMIT 1`,
        [userId],
      )
    ).rows[0];
    assert.equal(timeoutRow.status, "failed");
    assert.equal(timeoutRow.last_error_code, "webhook_timeout");
    slowWebhook = false;

    // Simulate a worker exiting after the database claim, before acknowledging delivery.
    await pool.query(
      "UPDATE identity_recovery_deliveries SET status='dispatching', last_attempt_at=clock_timestamp() WHERE id=$1",
      [timeoutRow.id],
    );
    await processPendingRecoveryDeliveries({
      ignoreSchedule: true,
    });
    assert.equal(delivered.length, 0, "An active claim belongs to its worker");
    await pool.query(
      "UPDATE identity_recovery_deliveries SET last_attempt_at=clock_timestamp()-interval '2 minutes' WHERE id=$1",
      [timeoutRow.id],
    );
    await Promise.all([
      processPendingRecoveryDeliveries({ ignoreSchedule: true }),
      processPendingRecoveryDeliveries({ ignoreSchedule: true }),
    ]);
    assert.equal(delivered.length, 1);
    assert.equal(JSON.parse(delivered[0].body).deliveryId, timeoutRow.id);
    const expectedSig = createHmac(
      "sha256",
      process.env.COS_RECOVERY_WEBHOOK_SECRET,
    )
      .update(delivered[0].body)
      .digest("hex");
    assert.equal(delivered[0].sig, expectedSig);

    const deliveredOutboxRow = (
      await pool.query(
        `SELECT status, token_ciphertext IS NOT NULL AS has_cipher
         FROM identity_recovery_deliveries WHERE user_id=$1 ORDER BY created_at DESC LIMIT 1`,
        [userId],
      )
    ).rows[0];
    assert.equal(deliveredOutboxRow.status, "delivered");
    assert.equal(deliveredOutboxRow.has_cipher, false);

    // 5. Failed retry after a valid delivered instruction must NOT invalidate the delivered token!
    const deliveredPayload = JSON.parse(delivered[0].body) as { token: string };
    failWebhook = true;
    await controller.requestRecovery({ email });
    assert.equal((await processPendingRecoveryDeliveries()).failed, 1);
    failWebhook = false;
    const confirmed = await controller.confirmRecovery({
      token: deliveredPayload.token,
      newPassword: "Recovered-" + randomBytes(12).toString("hex") + "!",
    });
    assert.equal(confirmed.recovered, true);

    // Confirming cancels any lingering failed retry delivery
    const postConfirmFailed = Number(
      (
        await pool.query(
          `SELECT count(*) FROM identity_recovery_deliveries
           WHERE user_id=$1 AND status IN ('pending','failed')`,
          [userId],
        )
      ).rows[0].count,
    );
    assert.equal(postConfirmFailed, 0);
    await checkTransactionalEmail(t, controller, pool, email);
  } finally {
    if (prevEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = prevEnv;
    if (prevUrl === undefined) delete process.env.COS_RECOVERY_WEBHOOK_URL;
    else process.env.COS_RECOVERY_WEBHOOK_URL = prevUrl;
    if (prevSecret === undefined)
      delete process.env.COS_RECOVERY_WEBHOOK_SECRET;
    else process.env.COS_RECOVERY_WEBHOOK_SECRET = prevSecret;
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await pool.query(
      "DELETE FROM identity_recovery_deliveries WHERE user_id=$1",
      [userId],
    );
    await pool.query("DELETE FROM identity_recovery_tokens WHERE user_id=$1", [
      userId,
    ]);
    await pool.query('DELETE FROM "session" WHERE "userId"=$1', [userId]);
    await pool.query('DELETE FROM "account" WHERE "userId"=$1', [userId]);
    await pool.query('DELETE FROM "user" WHERE id=$1', [userId]);
    await pool.end();
  }
});
