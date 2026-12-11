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
      headers: {
        Origin: origin,
        "Content-Type": "application/json",
        "X-GCP-Connecting-IP": "192.0.2.61",
      },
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
  // Issuing two tokens then confirming the second must invalidate ALL earlier outstanding tokens!
  const staleReq = await call("/v1/security/recovery/request", undefined, {
    email: manager.email,
  });
  assert.equal(staleReq.deliveryMode, "local-mailbox");
  const staleToken = consumeLastRecoveryTokenForTest(manager.email);
  assert.ok(staleToken);

  const recReq = await call("/v1/security/recovery/request", undefined, {
    email: manager.email,
  });
  assert.equal(recReq.accepted, true);
  assert.equal((recReq as any).token, undefined); // Never leak token in HTTP!
  const recToken = consumeLastRecoveryTokenForTest(manager.email);
  assert.ok(recToken);
  assert.notEqual(recToken, staleToken);

  const newPassword = "Recovered-" + randomBytes(16).toString("hex") + "!";
  const recConfirm = await call("/v1/security/recovery/confirm", undefined, {
    token: recToken,
    newPassword,
  });
  assert.equal(recConfirm.recovered, true);
  assert.ok(recConfirm.revokedSessions >= 1);

  // Old bearer token immediately invalidated (401)
  await call("/v1/workspace", manager.token, undefined, 401);
  // Used AND superseded earlier recovery tokens both rejected (400)
  await call(
    "/v1/security/recovery/confirm",
    undefined,
    { token: recToken, newPassword },
    400,
  );
  await call(
    "/v1/security/recovery/confirm",
    undefined,
    { token: staleToken, newPassword },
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

  // Non-enumerating parity on absent email + private owner-only recovery delivery outbox diagnostics
  const absentRecovery = await call(
    "/v1/security/recovery/request",
    undefined,
    {
      email: `nonexistent-${randomUUID()}@example.test`,
    },
  );
  assert.equal(absentRecovery.accepted, true);
  assert.equal(absentRecovery.deliveryMode, recReq.deliveryMode);
  assert.equal(absentRecovery.message, recReq.message);

  await call(
    `/v1/ops/companies/${companyId}/recovery-deliveries`,
    newMgrToken,
    undefined,
    403,
  );
  await call(
    `/v1/ops/companies/${companyId}/recovery-deliveries`,
    outsider.token,
    undefined,
    403,
  );
  // Dispatch a recovery request for the company owner (without confirming) so it appears
  // in company-scoped diagnostics while unrelated users stay excluded.
  await call("/v1/security/recovery/request", undefined, {
    email: owner.email,
  });
  consumeLastRecoveryTokenForTest(owner.email);

  const opsDeliveries = (await call(
    `/v1/ops/companies/${companyId}/recovery-deliveries`,
    owner.token,
  )) as Array<{
    userId: string;
    deliveryMode: string;
    status: string;
    tokenCiphertext?: unknown;
  }>;
  assert.ok(
    !opsDeliveries.some((d) => d.userId === manager.id),
    "Unscoped user must not appear in another company's delivery diagnostics",
  );
  assert.ok(
    opsDeliveries.some(
      (d) => d.userId === owner.id && d.status === "delivered",
    ),
  );
  assert.ok(opsDeliveries.every((d) => !("tokenCiphertext" in d)));
  const retryResult = await call(
    `/v1/ops/companies/${companyId}/recovery-deliveries/retry`,
    owner.token,
    {},
  );
  assert.equal(typeof retryResult.attempted, "number");
  assert.equal(typeof retryResult.remainingPending, "number");

  // A second current assignment still grants access; historical assignments alone do not.
  const scopeCompany = await call("/v1/companies", owner.token, {
    name: "Recovery grant regression",
  });
  const scopeRoute = `/v1/ops/companies/${scopeCompany.id}/recovery-deliveries`;
  const projects: string[] = [];
  for (const name of ["East site", "West site"]) {
    const project = await call(
      `/v1/companies/${scopeCompany.id}/projects`,
      owner.token,
      { name },
    );
    const site = "/v1/projects/" + project.id;
    const invitation = await call(site + "/invitations", owner.token, {
      email: outsider.email,
      role: "engineer",
    });
    await call("/v1/join", outsider.token, { code: invitation.code });
    projects.push(site);
  }
  await call("/v1/security/recovery/request", undefined, {
    email: outsider.email,
  });
  consumeLastRecoveryTokenForTest(outsider.email);
  const deliveryForMember = async () =>
    (await call(scopeRoute, owner.token)).find(
      (row: { userId: string }) => row.userId === outsider.id,
    );
  await call(
    projects[0] + "/members/" + outsider.id + "/revoke",
    owner.token,
    {},
  );
  const memberDelivery = await deliveryForMember();
  assert.ok(memberDelivery, "Another active project still grants diagnostics");
  await call(
    projects[1] + "/members/" + outsider.id + "/revoke",
    owner.token,
    {},
  );
  assert.equal(
    await deliveryForMember(),
    undefined,
    "Revocation from the last project removes diagnostics",
  );
  // Put this isolated fixture in the retry queue. An unauthorized run must not touch it.
  await db.query(
    "UPDATE identity_recovery_deliveries SET status='failed' WHERE id=$1",
    [memberDelivery.id],
  );
  const formerMemberRetry = await call(scopeRoute + "/retry", owner.token, {});
  assert.equal(formerMemberRetry.attempted, 0);
  assert.equal(formerMemberRetry.remainingPending, 0);
  assert.equal(
    (
      await db.query(
        "SELECT status FROM identity_recovery_deliveries WHERE id=$1",
        [memberDelivery.id],
      )
    ).rows[0].status,
    "failed",
  );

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

  // 4b. Retention replay & concurrency matrix (Q24): 30/30/60 conflict, mixed preview/execute, concurrent identical & legal-hold race
  const opDry = randomUUID();
  const r30a = await call(
    `/v1/ops/companies/${companyId}/retention-run`,
    owner.token,
    { operation: opDry, dryRun: true, overrideRetentionDays: 30 },
  );
  const r30b = await call(
    `/v1/ops/companies/${companyId}/retention-run`,
    owner.token,
    { operation: opDry, dryRun: true, overrideRetentionDays: 30 },
  );
  assert.equal(r30b.id, r30a.id);
  assert.equal(r30b.retention_days, 30);
  // Changed parameter with same operation MUST return 409 Conflict, NOT replay the 30-day batch
  await call(
    `/v1/ops/companies/${companyId}/retention-run`,
    owner.token,
    { operation: opDry, dryRun: true, overrideRetentionDays: 60 },
    409,
  );
  // Mixed preview/execute with same operation MUST fail 409 Conflict
  await call(
    `/v1/ops/companies/${companyId}/retention-run`,
    owner.token,
    { operation: opDry, dryRun: false, overrideRetentionDays: 30 },
    409,
  );
  // Concurrent identical replays produce exactly 1 batch and 1 audit event
  const opConcurrent = randomUUID();
  const [rc1, rc2] = await Promise.all([
    call(`/v1/ops/companies/${companyId}/retention-run`, owner.token, {
      operation: opConcurrent,
      dryRun: true,
      overrideRetentionDays: 45,
    }),
    call(`/v1/ops/companies/${companyId}/retention-run`, owner.token, {
      operation: opConcurrent,
      dryRun: true,
      overrideRetentionDays: 45,
    }),
  ]);
  assert.equal(rc1.id, rc2.id);
  const concAudits = Number(
    (
      await db.query(
        "SELECT count(*) FROM audit WHERE company_id=$1 AND entity=$2 AND action='ops.retention.dry_run'",
        [companyId, rc1.id],
      )
    ).rows[0].count,
  );
  assert.equal(concAudits, 1);

  // Effective org setting change rejects same operation ID when overrideRetentionDays was omitted
  const opSetting = randomUUID();
  const rs1 = await call(
    `/v1/ops/companies/${companyId}/retention-run`,
    owner.token,
    { operation: opSetting, dryRun: true },
  );
  await call(`/v1/companies/${companyId}/enterprise/settings`, owner.token, {
    operation: randomUUID(),
    defaultCurrency: "INR",
    timezone: "Asia/Kolkata",
    codePrefix: "COS",
    fiscalYearStartMonth: 4,
    retentionDays: 120,
    reason: "Update default org retention days for policy-change replay check",
  });
  await call(
    `/v1/ops/companies/${companyId}/retention-run`,
    owner.token,
    { operation: opSetting, dryRun: true },
    409,
  );
  assert.ok(rs1.id);

  // Concurrent legal-hold placement vs executing retention on a disposable project must serialize cleanly
  const pRace = (
    await call(`/v1/companies/${companyId}/projects`, owner.token, {
      name: "Retention Hold Race Fixture",
    })
  ).id as string;
  await call(`/v1/projects/${pRace}/invitations`, owner.token, {
    email: "race.hold@example.test",
    role: "engineer",
  });
  await db.query(
    "UPDATE invitations SET expires_at = now() - interval '90 days' WHERE project_id=$1",
    [pRace],
  );
  const [holdRace, runRace] = await Promise.all([
    call(`/v1/ops/projects/${pRace}/legal-hold`, owner.token, {
      operation: randomUUID(),
      active: true,
      reason: "Concurrent preservation hold vs disposal race verification",
    }),
    call(`/v1/ops/companies/${companyId}/retention-run`, owner.token, {
      operation: randomUUID(),
      dryRun: false,
      overrideRetentionDays: 30,
    }),
  ]);
  const raceInvAfter = Number(
    (
      await db.query(
        "SELECT count(*)::int AS c FROM invitations WHERE project_id=$1",
        [pRace],
      )
    ).rows[0].c,
  );
  if (runRace.blocked_by_legal_hold_projects.includes(pRace)) {
    assert.equal(raceInvAfter, 1);
  } else {
    // Disposal strictly preceded hold placement; verify hold timestamp >= batch timestamp
    const seqs = (
      await db.query(
        "SELECT action,seq FROM audit WHERE entity IN ($1,$2) ORDER BY seq",
        [holdRace.id, runRace.id],
      )
    ).rows;
    assert.equal(seqs[0].action, "ops.retention.executed");
    assert.equal(seqs[1].action, "project.legal_hold.placed");
  }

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
  await db.query(
    `UPDATE "session" SET "createdAt"=now()-interval '1 day' WHERE "userId"=$1`,
    [engineer.id],
  );
  await call(
    "/v1/security/account/anonymize",
    engineer.token,
    { confirmEmail: engineer.email, reason: "Stale session" },
    403,
  );
  const freshDeletion = await login();
  const anonRes = await call(
    "/v1/security/account/anonymize",
    freshDeletion.token,
    {
      confirmEmail: engineer.email,
      reason: "GDPR / DPDP erasure upon project offboarding",
    },
  );
  assert.equal(anonRes.anonymized, true);
  assert.equal(
    (await db.query('SELECT 1 FROM "account" WHERE "userId"=$1', [engineer.id]))
      .rowCount,
    0,
  );
  assert.equal(
    (
      await db.query("SELECT 1 FROM identity_mfa_devices WHERE user_id=$1", [
        engineer.id,
      ])
    ).rowCount,
    0,
  );
  assert.match(anonRes.erasedAlias, /^erased-.*@erased\.invalid$/);
  await call("/v1/workspace", engineer.token, undefined, 401);
  assert.ok(loc.id && invHold.id && invClean.id && newMgrToken);
}
