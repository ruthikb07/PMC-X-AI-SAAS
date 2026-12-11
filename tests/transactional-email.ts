import assert from "node:assert/strict";
import type { TestContext } from "node:test";
import { createServer, type IncomingMessage } from "node:http";
import type { AddressInfo } from "node:net";
import { once } from "node:events";
import { randomUUID } from "node:crypto";
import { setTimeout as wait } from "node:timers/promises";
import type { Pool } from "pg";
import { ServiceUnavailableException } from "@nestjs/common";
import type { SecurityOpsController } from "../apps/api/src/security-ops.ts";

export async function checkTransactionalEmail(
  t: TestContext,
  controller: SecurityOpsController,
  db: Pool,
  email: string,
) {
  const keys = [
    "NODE_ENV",
    "RESEND_API_KEY",
    "RESEND_API_BASE_URL",
    "EMAIL_FROM",
    "COS_RECOVERY_WEBHOOK_URL",
  ];
  const saved = keys.map((key) => process.env[key]);
  const sender = "Construction OS <mail@example.test>";
  const key = "re_disposable_fixture";
  type Mail = { from: string; to: string[]; subject: string; text: string };
  const requests: {
    auth: boolean;
    method?: string;
    path?: string;
    id?: string;
    mail: Mail;
  }[] = [];
  let status = 200;
  let timeout = false,
    disconnected = false;
  const mock = createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    requests.push({
      method: req.method,
      path: req.url,
      auth: req.headers.authorization === "Bearer " + key,
      id: req.headers["idempotency-key"] as string,
      mail: JSON.parse(Buffer.concat(chunks).toString()),
    });
    if (timeout) {
      res.on("close", () => {
        disconnected = true;
      });
      return;
    }
    res.writeHead(status).end("{}");
  });
  mock.listen(0, "127.0.0.1");
  await once(mock, "listening");
  const origin = "http://127.0.0.1:" + (mock.address() as AddressInfo).port;
  try {
    await t.test(
      "partial or invalid Resend settings fail closed even with a valid production webhook",
      async () => {
        for (const [apiKey, from] of [
          [key, ""],
          ["", sender],
          [key, "not-an-address"],
        ]) {
          process.env.RESEND_API_KEY = apiKey;
          process.env.EMAIL_FROM = from;
          await assert.rejects(
            () => controller.requestRecovery({ email }),
            ServiceUnavailableException,
          );
        }
      },
    );
    delete process.env.COS_RECOVERY_WEBHOOK_URL;
    process.env.NODE_ENV = "test";
    process.env.RESEND_API_KEY = key;
    process.env.EMAIL_FROM = sender;
    await t.test(
      "test processes refuse a real Resend destination",
      async () => {
        delete process.env.RESEND_API_BASE_URL;
        await assert.rejects(
          () => controller.requestRecovery({ email }),
          ServiceUnavailableException,
        );
        process.env.RESEND_API_BASE_URL = "https://external.invalid";
        await assert.rejects(
          () => controller.requestRecovery({ email }),
          ServiceUnavailableException,
        );
      },
    );
    process.env.RESEND_API_BASE_URL = origin;
    const { processPendingRecoveryDeliveries } =
      await import("../apps/api/src/security-ops.ts");
    await t.test(
      "queued email keeps its transport when a webhook gains priority",
      async () => {
        await controller.requestRecovery({ email });
        process.env.COS_RECOVERY_WEBHOOK_URL = saved[4];
        try {
          const count = requests.length;
          await processPendingRecoveryDeliveries();
          assert.equal(
            requests.length,
            count + 1,
            "queued Resend delivery must still reach Resend",
          );
          const next = await controller.requestRecovery({ email });
          assert.equal(next.deliveryMode, "webhook");
          assert.equal((await processPendingRecoveryDeliveries()).delivered, 1);
          assert.equal(
            requests.length,
            count + 1,
            "new delivery must prefer the signed webhook",
          );
        } finally {
          delete process.env.COS_RECOVERY_WEBHOOK_URL;
          requests.length = 0;
        }
      },
    );
    await t.test(
      "production worker refuses a pending development mailbox delivery",
      async () => {
        const { consumeLastRecoveryTokenForTest } =
          await import("../apps/api/src/security-ops.ts");
        process.env.COS_RECOVERY_WEBHOOK_URL = saved[4];
        await controller.requestRecovery({ email });
        consumeLastRecoveryTokenForTest(email);
        // Model a pending local mailbox record left by a development process.
        await db.query(
          "UPDATE identity_recovery_deliveries SET delivery_mode='local-mailbox', destination_host=NULL WHERE id=(SELECT id FROM identity_recovery_deliveries WHERE email=$1 ORDER BY created_at DESC LIMIT 1)",
          [email],
        );
        process.env.NODE_ENV = "production";
        process.env.COS_RECOVERY_WEBHOOK_URL = saved[4];
        delete process.env.RESEND_API_KEY;
        delete process.env.EMAIL_FROM;
        delete process.env.RESEND_API_BASE_URL;
        try {
          await processPendingRecoveryDeliveries();
          const result = await db.query(
            "SELECT last_error_code FROM identity_recovery_deliveries WHERE email=$1 ORDER BY created_at DESC LIMIT 1",
            [email],
          );
          assert.equal(
            result.rows[0].last_error_code,
            "local_mailbox_disabled",
          );
          assert.equal(consumeLastRecoveryTokenForTest(email), null);
        } finally {
          process.env.NODE_ENV = "test";
          delete process.env.COS_RECOVERY_WEBHOOK_URL;
          process.env.RESEND_API_KEY = key;
          process.env.EMAIL_FROM = sender;
          process.env.RESEND_API_BASE_URL = origin;
        }
      },
    );
    await t.test(
      "recovery queues uniform responses and retries the same Resend email after 503",
      async () => {
        status = 503;
        const result = await controller.requestRecovery({ email });
        assert.deepEqual(
          result,
          await controller.requestRecovery({
            email: randomUUID() + "@example.test",
          }),
        );
        assert.equal(requests.length, 0);
        assert.equal((await processPendingRecoveryDeliveries()).failed, 1);
        const query = () =>
          db.query(
            "SELECT id,status,last_http_status,last_error_code,token_ciphertext FROM identity_recovery_deliveries WHERE email=$1 ORDER BY created_at DESC LIMIT 1",
            [email],
          );
        const failed = (await query()).rows[0];
        assert.equal(failed.last_http_status, 503);
        assert.equal(failed.status, "failed");
        assert.ok(failed.token_ciphertext);
        assert.equal((await processPendingRecoveryDeliveries()).attempted, 0);
        status = 200;
        await db.query(
          "UPDATE identity_recovery_deliveries SET next_attempt_at=now() WHERE id=$1",
          [failed.id],
        );
        assert.equal((await processPendingRecoveryDeliveries()).delivered, 1);
        assert.equal(requests.length, 2);
        assert.ok(
          JSON.stringify(requests[0]) === JSON.stringify(requests[1]),
          "retry must use identical payload and idempotency key",
        );
        const { auth, method, path, mail, id } = requests[0];
        assert.ok(auth);
        assert.equal(method, "POST");
        assert.equal(path, "/emails");
        assert.equal(id, failed.id);
        assert.equal(mail.from, sender);
        assert.deepEqual(mail.to, [email]);
        assert.equal(mail.subject, "Construction OS password recovery");
        const token = mail.text.match(/cosrec_[a-f0-9]{48}/)?.[0];
        assert.ok(token, "recovery email must contain the issued token");
        assert.equal((await query()).rows[0].token_ciphertext, null);
        assert.equal(
          (
            await controller.confirmRecovery({
              token,
              newPassword: randomUUID(),
            })
          ).recovered,
          true,
        );
      },
    );
    const { auth } = await import("../apps/api/src/config.ts");
    const { PilotController } = await import("../apps/api/src/controller.ts");
    const pilot = new PilotController();
    const signup = await auth.api.signUpEmail({
      body: {
        email: randomUUID() + "@example.test",
        password: randomUUID(),
        name: "Owner",
      },
      returnHeaders: true,
    });
    const request = {
      headers: {
        authorization: "Bearer " + signup.headers.get("set-auth-token"),
      },
    } as IncomingMessage;
    const company = await pilot.company(request, { name: "Test Company" });
    const project = await pilot.project(request, company.id, {
      name: "Harbour Site",
    });
    const invite = () =>
      pilot.invitation(request, project.id, { email, role: "engineer" });
    await t.test(
      "invitation keeps its response shape and emails the committed project invitation",
      async () => {
        delete process.env.RESEND_API_KEY;
        delete process.env.EMAIL_FROM;
        const count = requests.length;
        assert.deepEqual(Object.keys(await invite()).sort(), ["code", "id"]);
        assert.equal(requests.length, count);
        process.env.RESEND_API_KEY = key;
        process.env.EMAIL_FROM = sender;
        status = 200;
        const invitation = await invite();
        assert.deepEqual(Object.keys(invitation).sort(), ["code", "id"]);
        for (let i = 0; i < 100 && requests.length === count; i++)
          await wait(10);
        assert.equal(
          requests.length,
          count + 1,
          "expected one invitation email",
        );
        const { mail, auth } = requests[count];
        assert.ok(auth);
        assert.equal(mail.from, sender);
        assert.deepEqual(mail.to, [email]);
        assert.equal(mail.subject, "Construction OS project invitation");
        for (const part of [project.name, "engineer", invitation.code])
          assert.ok(mail.text.includes(part), "missing invitation details");
      },
    );
    await t.test(
      "invitation remains usable while a stalled Resend request times out",
      async () => {
        timeout = true;
        const before = requests.length;
        const invitation = await invite();
        assert.deepEqual(Object.keys(invitation).sort(), ["code", "id"]);
        assert.equal(
          disconnected,
          false,
          "invitation creation waited for the timeout",
        );
        for (let i = 0; i < 100 && requests.length === before; i++)
          await wait(10);
        assert.equal(
          requests.length,
          before + 1,
          "stalled provider did not receive the email",
        );
        for (let i = 0; i < 120 && !disconnected; i++) await wait(50);
        assert.ok(disconnected, "provider connection must time out");
        assert.equal(
          (
            await db.query(
              "SELECT 1 FROM invitations WHERE id=$1 AND redeemed_at IS NULL AND cancelled_at IS NULL",
              [invitation.id],
            )
          ).rowCount,
          1,
        );
      },
    );
  } finally {
    keys.forEach((key, i) => {
      if (saved[i] === undefined) delete process.env[key];
      else process.env[key] = saved[i];
    });
    mock.closeAllConnections();
    await new Promise<void>((resolve) => mock.close(() => resolve()));
  }
}
