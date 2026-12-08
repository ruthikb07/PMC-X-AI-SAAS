import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import type { Pool } from "pg";
import {
  consumeLastRecoveryTokenForTest,
  generateTotpCode,
} from "../apps/api/src/security-ops.ts";
import { imageFixture } from "./image.mjs";

type Call = (
  path: string,
  token?: string,
  body?: unknown,
  expected?: number,
) => Promise<any>;

export async function checkPhase13SecurityOps(
  call: Call,
  origin: string,
  db: Pool,
  accounts: {
    owner: { id: string; token: string; email: string };
    manager: { id: string; token: string; email: string };
    engineer: { id: string; token: string; email: string; password: string };
    outsider: { id: string; token: string; email: string };
  },
  companyId: string,
) {
  const { owner, manager, engineer, outsider } = accounts;
  const photo = imageFixture("png", 281);

  // 1. Operational health & security headers audit (Q17, Q20)
  const hRes = await fetch(`${origin}/v1/ops/health`);
  assert.equal(hRes.status, 200);
  assert.equal(hRes.headers.get("x-content-type-options"), "nosniff");
  assert.equal(hRes.headers.get("x-frame-options"), "DENY");
  assert.equal(hRes.headers.get("referrer-policy"), "no-referrer");
  assert.equal(hRes.headers.get("x-powered-by"), null);
  const hBody = await hRes.json();
  assert.equal(hBody.status, "ok");
  assert.ok(hBody.migrationsApplied >= 91);
  assert.equal(hBody.storageAccessible, true);
  assert.equal(typeof hBody.dbLatencyMs, "number");
  assert.ok(!JSON.stringify(hBody).includes("DATABASE_URL"));

  await call(
    `/v1/ops/companies/${companyId}/metrics`,
    manager.token,
    undefined,
    403,
  );
  await call(
    `/v1/ops/companies/${companyId}/metrics`,
    outsider.token,
    undefined,
    403,
  );
  const metrics = await call(
    `/v1/ops/companies/${companyId}/metrics`,
    owner.token,
  );
  assert.equal(metrics.companyId, companyId);
  assert.ok(metrics.auditEvents >= 1);

  // 2. MFA TOTP enrollment, challenge, single-use backup code, & disable verification (Q25)
  const mfaInit = await call("/v1/security/mfa", engineer.token);
  assert.equal(mfaInit.enabled, false);
  const enroll = await call("/v1/security/mfa/enroll", engineer.token, {});
  assert.match(enroll.otpauthUri, /^otpauth:\/\/totp\/ConstructionOS:/);
  assert.equal(enroll.backupCodes.length, 4);

  // Wrong code rejected
  await call(
    "/v1/security/mfa/verify",
    engineer.token,
    { code: "INVALID-CODE" },
    403,
  );

  // Valid RFC-6238 TOTP enables MFA
  const validCode = generateTotpCode(enroll.secret);
  const verified = await call("/v1/security/mfa/verify", engineer.token, {
    code: validCode,
  });
  assert.equal(verified.enabled, true);

  // An unrelated password session stays pending after another session verifies.
  const login = async () => {
    const response = await fetch(origin + "/api/auth/sign-in/email", {
      method: "POST",
      headers: { Origin: origin, "Content-Type": "application/json" },
      body: JSON.stringify({
        email: engineer.email,
        password: engineer.password,
      }),
    });
    assert.equal(response.status, 200);
    const token = response.headers.get("set-auth-token");
    assert.ok(token);
    const cookie = response.headers
      .getSetCookie()
      .map((c) => c.split(";")[0])
      .join("; ");
    assert.ok(cookie);
    return { token, cookie };
  };
  const native = await login(),
    web = await login();
  assert.equal(
    (await call("/v1/security/session", native.token)).challengeRequired,
    true,
  );
  assert.equal(
    (await call("/v1/workspace", native.token, undefined, 401)).code,
    "MFA_REQUIRED",
  );
  await call("/v1/security/mfa/enroll", native.token, {}, 401);
  await call("/v1/security/mfa/enroll", engineer.token, {}, 400);
  // Reusing the enrollment code cannot confirm another session in the same time window.
  await call(
    "/v1/security/mfa/challenge",
    native.token,
    { code: validCode },
    403,
  );
  const nativeResult = await call("/v1/security/mfa/challenge", native.token, {
    code: enroll.backupCodes[0],
  });
  assert.equal(nativeResult.usedBackupCode, true);
  assert.equal(
    (await call("/v1/workspace", native.token)).user.id,
    engineer.id,
  );
  assert.equal(
    (await call("/v1/security/session", web.token)).challengeRequired,
    true,
  );
  const browserRequest = (path: string, body?: unknown) =>
    fetch(origin + path, {
      method: body === undefined ? "GET" : "POST",
      headers: {
        Origin: origin,
        Cookie: web.cookie,
        "Content-Type": "application/json",
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  assert.equal((await browserRequest("/v1/workspace")).status, 401);
  assert.equal((await browserRequest("/api/auth/list-sessions")).status, 401);
  assert.equal(
    (
      await browserRequest("/v1/security/mfa/challenge", {
        code: enroll.backupCodes[0],
      })
    ).status,
    403,
  );
  const correct = await browserRequest("/v1/security/mfa/challenge", {
    code: generateTotpCode(enroll.secret, Date.now(), 1),
  });
  assert.equal(correct.status, 201);
  assert.equal((await correct.json()).verified, true);
  assert.equal((await browserRequest("/v1/workspace")).status, 200);
  await call(
    "/v1/security/mfa/disable",
    engineer.token,
    { code: "INVALID-CODE" },
    403,
  );
  const dis = await call("/v1/security/mfa/disable", engineer.token, {
    code: enroll.backupCodes[1],
  });
  assert.equal(dis.enabled, false);
  await call("/v1/workspace", native.token, undefined, 401);
  assert.equal((await browserRequest("/v1/workspace")).status, 401);
  await call("/v1/workspace", engineer.token);
  // 3. Out-of-band identity recovery revokes all active sessions & allows new login (Q25)
  const recReq = await call("/v1/security/recovery/request", undefined, {
    email: manager.email,
  });
  assert.equal(recReq.accepted, true);
  assert.equal((recReq as any).token, undefined); // Never leak token in HTTP!
  const recToken = consumeLastRecoveryTokenForTest(manager.email);
  assert.ok(recToken);

  const newPassword = "Recovered-" + randomBytes(16).toString("hex") + "!";
  const recConfirm = await call("/v1/security/recovery/confirm", undefined, {
    token: recToken,
    newPassword,
  });
  assert.equal(recConfirm.recovered, true);
  assert.ok(recConfirm.revokedSessions >= 1);

  // Old bearer token immediately invalidated (401)
  await call("/v1/workspace", manager.token, undefined, 401);
  // Token cannot be reused (400)
  await call(
    "/v1/security/recovery/confirm",
    undefined,
    { token: recToken, newPassword },
    400,
  );
  // New password signs in cleanly
  const signRes = await fetch(`${origin}/api/auth/sign-in/email`, {
    method: "POST",
    headers: { Origin: origin, "content-type": "application/json" },
    body: JSON.stringify({ email: manager.email, password: newPassword }),
  });
  assert.equal(signRes.status, 200);
  const newMgrToken = signRes.headers.get("set-auth-token")!;
  assert.ok(newMgrToken);

  // 4. Legal holds, retention disposal governance, export governance & anonymization (Q24)
  const pHold = (
    await call(`/v1/companies/${companyId}/projects`, owner.token, {
      name: "Retention Legal Hold Project",
    })
  ).id as string;
  const pClean = (
    await call(`/v1/companies/${companyId}/projects`, owner.token, {
      name: "Retention Disposable Project",
    })
  ).id as string;

  const invHold = await call(`/v1/projects/${pHold}/invitations`, owner.token, {
    email: "expired.hold@example.test",
    role: "engineer",
  });
  const invClean = await call(
    `/v1/projects/${pClean}/invitations`,
    owner.token,
    {
      email: "expired.clean@example.test",
      role: "engineer",
    },
  );

  // Backdate both expired invitations; create AI telemetry log on both to verify immutable logs remain untouched!
  await db.query(
    "UPDATE invitations SET expires_at = now() - interval '90 days' WHERE project_id = ANY($1)",
    [[pHold, pClean]],
  );
  await call(`/v1/projects/${pHold}/intelligence/ask`, owner.token, {
    operation: randomUUID(),
    assistantRole: "search",
    query: "retention hold log",
  });
  await call(`/v1/projects/${pClean}/intelligence/ask`, owner.token, {
    operation: randomUUID(),
    assistantRole: "search",
    query: "retention clean log",
  });

  // Place legal hold on pHold (non-member denied 404)
  await call(
    `/v1/ops/projects/${pHold}/legal-hold`,
    newMgrToken,
    {
      operation: randomUUID(),
      active: true,
      reason: "Non-member non-owner blocked",
    },
    404,
  );
  const lh = await call(`/v1/ops/projects/${pHold}/legal-hold`, owner.token, {
    operation: randomUUID(),
    active: true,
    reason: "Pending litigation preservation hold",
  });
  assert.equal(lh.active, true);

  // Run retention pruning (> 30 days old); pHold must be untouched, pClean pruned
  const batch = await call(
    `/v1/ops/companies/${companyId}/retention-run`,
    owner.token,
    {
      operation: randomUUID(),
      dryRun: false,
      overrideRetentionDays: 30,
    },
  );
  assert.ok(batch.blocked_by_legal_hold_projects.includes(pHold));
  assert.ok(batch.pruned_invitations >= 1);
  assert.equal(batch.pruned_ai_logs, 0);

  const holdInvAfter = (
    await db.query(
      "SELECT count(*)::int AS c FROM invitations WHERE project_id=$1",
      [pHold],
    )
  ).rows[0].c;
  const cleanInvAfter = (
    await db.query(
      "SELECT count(*)::int AS c FROM invitations WHERE project_id=$1",
      [pClean],
    )
  ).rows[0].c;
  assert.equal(holdInvAfter, 1);
  assert.equal(cleanInvAfter, 0);

  // Export governance toggle blocks project export when disabled in org settings
  const loc = await call(
    `/v1/projects/${pClean}/dimensions/locations`,
    owner.token,
    {
      name: "Export Gate Loc",
    },
  );
  await call(`/v1/projects/${pClean}/documents`, owner.token, {
    name: "Gov Spec",
    expectedRevision: 0,
    audience: "project",
    image: photo,
  });
  await call(`/v1/companies/${companyId}/enterprise/settings`, owner.token, {
    operation: randomUUID(),
    defaultCurrency: "INR",
    timezone: "Asia/Kolkata",
    codePrefix: "COS",
    fiscalYearStartMonth: 4,
    retentionDays: 3650,
    exportWatermark: "RESTRICTED",
    allowExternalExports: false,
    reason: "Temporarily disable external exports under security review",
  });
  const preservedPolicy = await call(
    `/v1/companies/${companyId}/enterprise/settings`,
    owner.token,
    {
      operation: randomUUID(),
      defaultCurrency: "INR",
      timezone: "Asia/Kolkata",
      codePrefix: "COS",
      fiscalYearStartMonth: 4,
      retentionDays: 3651,
      reason: "Change retention without changing the export policy",
    },
  );
  assert.equal(preservedPolicy.allow_external_exports, false);
  assert.equal(preservedPolicy.export_watermark, "RESTRICTED");
  for (const endpoint of [
    "exports/commercial.xlsx",
    "control-tower/export.xlsx",
    "control-tower/export.pdf",
    "export",
    "activity-network/exchange",
    `transmittals/${randomUUID()}/as-built-manifest`,
    `payment-certificates/${randomUUID()}/export.pdf`,
  ]) {
    await call(
      `/v1/projects/${pClean}/${endpoint}`,
      owner.token,
      undefined,
      403,
    );
  }
  await call(`/v1/companies/${companyId}/enterprise/settings`, owner.token, {
    operation: randomUUID(),
    defaultCurrency: "INR",
    timezone: "Asia/Kolkata",
    codePrefix: "COS",
    fiscalYearStartMonth: 4,
    retentionDays: 3650,
    exportWatermark: "APPROVED",
    allowExternalExports: true,
    reason: "Re-enable external exports",
  });
  const expOk = await fetch(
    `${origin}/v1/projects/${pClean}/exports/commercial.xlsx`,
    {
      headers: { Origin: origin, authorization: `Bearer ${owner.token}` },
    },
  );
  assert.equal(expOk.status, 200);

  // Self-anonymization: owner blocked (403); non-owner member anonymized & session revoked
  await call(
    "/v1/security/account/anonymize",
    owner.token,
    { confirmEmail: owner.email, reason: "Owner blocked check" },
    403,
  );
  const anonRes = await call("/v1/security/account/anonymize", engineer.token, {
    confirmEmail: engineer.email,
    reason: "GDPR / DPDP erasure upon project offboarding",
  });
  assert.equal(anonRes.anonymized, true);
  assert.match(anonRes.erasedAlias, /^erased-.*@erased\.invalid$/);
  await call("/v1/workspace", engineer.token, undefined, 401);
  assert.ok(loc.id && invHold.id && invClean.id && newMgrToken);
}
