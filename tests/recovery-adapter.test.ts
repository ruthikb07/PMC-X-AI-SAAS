import test from "node:test";
import assert from "node:assert/strict";
import { createHmac, randomBytes, randomUUID } from "node:crypto";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { ServiceUnavailableException } from "@nestjs/common";
import { hashPassword } from "better-auth/crypto";
import { pool } from "../apps/api/src/config.ts";
import { SecurityOpsController } from "../apps/api/src/security-ops.ts";

test("recovery delivery fails closed in production and supports signed webhook retry with rollback", async () => {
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
  const delivered: { body: string; sig: string | undefined }[] = [];
  const server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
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
    process.env.COS_RECOVERY_WEBHOOK_SECRET = "test-webhook-secret-value";

    await assert.rejects(
      () => controller.requestRecovery({ email }),
      (err: unknown) => err instanceof ServiceUnavailableException,
    );
    const tokenRowsAfterFail = Number(
      (
        await pool.query(
          "SELECT count(*) FROM identity_recovery_tokens WHERE user_id=$1",
          [userId],
        )
      ).rows[0].count,
    );
    assert.equal(tokenRowsAfterFail, 0);

    // 3. Recovery retry succeeds once webhook accepts, emitting valid HMAC-SHA256 signature and confirming reset
    failWebhook = false;
    const res = await controller.requestRecovery({ email });
    assert.equal(res.accepted, true);
    assert.equal(res.deliveryMode, "webhook");
    assert.equal(delivered.length, 1);
    const expectedSig = createHmac(
      "sha256",
      process.env.COS_RECOVERY_WEBHOOK_SECRET,
    )
      .update(delivered[0].body)
      .digest("hex");
    assert.equal(delivered[0].sig, expectedSig);

    const payload = JSON.parse(delivered[0].body) as { token: string };
    const confirmed = await controller.confirmRecovery({
      token: payload.token,
      newPassword: "Recovered-" + randomBytes(12).toString("hex") + "!",
    });
    assert.equal(confirmed.recovered, true);
  } finally {
    process.env.NODE_ENV = prevEnv;
    if (prevUrl === undefined) delete process.env.COS_RECOVERY_WEBHOOK_URL;
    else process.env.COS_RECOVERY_WEBHOOK_URL = prevUrl;
    if (prevSecret === undefined)
      delete process.env.COS_RECOVERY_WEBHOOK_SECRET;
    else process.env.COS_RECOVERY_WEBHOOK_SECRET = prevSecret;
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await pool.query("DELETE FROM identity_recovery_tokens WHERE user_id=$1", [
      userId,
    ]);
    await pool.query('DELETE FROM "session" WHERE "userId"=$1', [userId]);
    await pool.query('DELETE FROM "account" WHERE "userId"=$1', [userId]);
    await pool.query('DELETE FROM "user" WHERE id=$1', [userId]);
    await pool.end();
  }
});
