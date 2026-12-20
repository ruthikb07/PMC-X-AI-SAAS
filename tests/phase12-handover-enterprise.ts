import assert from "node:assert/strict";
import { createHmac, randomUUID } from "node:crypto";
import { readFile, writeFile, rename } from "node:fs/promises";
import { resolve, sep } from "node:path";
import { createServer } from "node:http";
import type { Pool } from "pg";
import { imageFixture } from "./image.mjs";

type Call = (
  path: string,
  token?: string,
  body?: unknown,
  expected?: number,
) => Promise<any>;

export async function checkPhase12HandoverEnterprise(
  call: Call,
  origin: string,
  db: Pool,
  accounts: {
    owner: { id: string; token: string; email: string };
    manager: { id: string; token: string; email: string };
    engineer: { id: string; token: string; email: string };
    outsider: { id: string; token: string; email: string };
  },
  companyId: string,
  evidence: string,
) {
  const { owner, manager, engineer, outsider } = accounts;
  const todayUtc = new Date().toISOString().slice(0, 10);
  const photo = imageFixture("png", 271);

  // 1. Organization settings (A08) & Configurable master data (A13)
  await call(
    `/v1/companies/${companyId}/enterprise`,
    outsider.token,
    undefined,
    404,
  );
  await call(
    `/v1/companies/${companyId}/enterprise/settings`,
    manager.token,
    {
      operation: randomUUID(),
      defaultCurrency: "INR",
      timezone: "Asia/Kolkata",
      codePrefix: "UNAUTH",
      fiscalYearStartMonth: 4,
      retentionDays: 3650,
      reason: "Unauthorized settings change",
    },
    403,
  );
  const s1 = await call(
    `/v1/companies/${companyId}/enterprise/settings`,
    owner.token,
    {
      operation: randomUUID(),
      defaultCurrency: "INR",
      timezone: "Asia/Kolkata",
      codePrefix: "COS",
      fiscalYearStartMonth: 4,
      retentionDays: 3650,
      exportWatermark: "HANDOVER AUDIT",
      allowExternalExports: true,
      reason: "Initial organization compliance policy",
    },
  );
  assert.equal(s1.revision, 1);

  const md1 = await call(
    `/v1/companies/${companyId}/enterprise/master-data`,
    owner.token,
    {
      operation: randomUUID(),
      catalog: "units",
      code: "M3",
      expectedRevision: 0,
      label: "m³",
      description: "SI volumetric pour unit",
      active: true,
      reason: "Register M3 unit v1",
    },
  );
  assert.equal(md1.revision, 1);

  // Create project + task using 'Cubic Meter' before revising master data to test historical meaning retention
  const p = (
    await call(`/v1/companies/${companyId}/projects`, owner.token, {
      name: "Handover & Enterprise Lifecycle",
    })
  ).id as string;
  const base = `/v1/projects/${p}`;
  const mgrInv = await call(`${base}/invitations`, owner.token, {
    email: manager.email,
    role: "manager",
  });
  await call("/v1/join", manager.token, { code: mgrInv.code });
  const engInv = await call(`${base}/invitations`, owner.token, {
    email: engineer.email,
    role: "engineer",
  });
  await call("/v1/join", engineer.token, { code: engInv.code });

  const loc = await call(`${base}/dimensions/locations`, owner.token, {
    name: "Tower 1",
  });
  const pkg = await call(`${base}/dimensions/packages`, owner.token, {
    name: "Handover Package Civil",
  });
  const task = await call(`${base}/tasks`, owner.token, {
    name: "Foundation Pour",
    location_id: loc.id,
    package_id: pkg.id,
    unit: "m³",
    planned: "40.000",
    due: todayUtc,
    assignee: engineer.id,
  });
  const rep = await call(`${base}/reports`, engineer.token, {
    operation: randomUUID(),
    task_id: task.id,
    work_date: todayUtc,
    quantity: "20.000",
    notes: "Initial pour recorded under m³ R1",
    photo,
  });
  await call(`${base}/reports/${rep.id}/review`, manager.token, {
    decision: "approved",
    reason: "Approved R1 pour",
    version: 1,
  });

  // Revise master data R1 -> R2; verify old report retains "m³"
  await call(
    `/v1/companies/${companyId}/enterprise/master-data`,
    owner.token,
    {
      operation: randomUUID(),
      catalog: "units",
      code: "M3",
      expectedRevision: 0, // stale check
      label: "Stale Label",
      reason: "Stale conflict test",
    },
    409,
  );
  const md2 = await call(
    `/v1/companies/${companyId}/enterprise/master-data`,
    owner.token,
    {
      operation: randomUUID(),
      catalog: "units",
      code: "M3",
      expectedRevision: 1,
      label: "Cubic Metre (Metric ISO)",
      description: "Updated display label",
      active: true,
      reason: "Standardize label wording",
    },
  );
  assert.equal(md2.revision, 2);
  const projOverview = await call(base, engineer.token);
  assert.equal(projOverview.reports[0].unit, "m³");

  // 2. Entitlement enforcement (A11): expired plan blocks handover compile & external APIs; active plan restores & enforces project quota
  // Earlier workflows share this tenant. Test the limit independently of expiry.
  const { active } = (
    await db.query(
      "SELECT count(*)::int AS active FROM projects p LEFT JOIN current_project_archive_state a ON a.project_id=p.id WHERE p.company_id=$1 AND NOT coalesce(a.archived,false)",
      [companyId],
    )
  ).rows[0];
  if (active > 1)
    await call(
      `/v1/companies/${companyId}/enterprise/entitlements`,
      owner.token,
      {
        operation: randomUUID(),
        planName: "Over capacity",
        status: "active",
        effectiveFrom: "2020-01-01",
        expiresOn: "2099-12-31",
        enabledModules: ["core"],
        maxActiveProjects: active - 1,
        reason: "Reject below current usage",
      },
      409,
    );
  await call(
    `/v1/companies/${companyId}/enterprise/entitlements`,
    owner.token,
    {
      operation: randomUUID(),
      planName: "Trial Expired",
      status: "expired",
      effectiveFrom: "2020-01-01",
      expiresOn: "2020-12-31",
      enabledModules: ["core", "handover", "integrations"],
      maxActiveProjects: Math.max(50, active),
      reason: "Simulate expired subscription entitlement",
    },
  );
  await call(
    `${base}/handover-packages`,
    owner.token,
    {
      operation: randomUUID(),
      code: "HO-01",
      title: "Blocked while expired",
    },
    403,
  );
  await call(
    `/v1/companies/${companyId}/enterprise/api-clients`,
    owner.token,
    {
      operation: randomUUID(),
      name: "Blocked while expired",
      scopes: ["read:handover"],
    },
    403,
  );

  // Restore active entitlement with tight active quota check
  await call(
    `/v1/companies/${companyId}/enterprise/entitlements`,
    owner.token,
    {
      operation: randomUUID(),
      planName: "Enterprise Plus",
      status: "active",
      effectiveFrom: "2026-01-01",
      expiresOn: "2099-12-31",
      enabledModules: [
        "core",
        "commercial",
        "procurement",
        "scheduling",
        "quality",
        "documents",
        "handover",
        "intelligence",
        "integrations",
      ],
      maxActiveProjects: 100,
      reason: "Activate Enterprise Plus plan",
    },
  );

  // 3. Handover artifacts: Checklist, Final Inspection (unclosed), Snag, Warranty, Certificate + Withdrawal -> Compile R1 -> Independent approval -> Later withdrawal & R2 -> Original R1 retrieval & manifest check (N06)
  const docR1 = await call(`${base}/documents`, owner.token, {
    name: "As-Built Handover Drawing",
    expectedRevision: 0,
    audience: "project",
    image: photo,
  });
  const certNotice = await call(`${base}/documents`, owner.token, {
    name: "Safety Certificate Notice",
    expectedRevision: 0,
    audience: "project",
    image: imageFixture("png", 272),
  });
  await call(`${base}/warranties`, owner.token, {
    operation: randomUUID(),
    expectedRevision: 0,
    code: "WAR-CHILLER",
    asset: "Main HVAC Chiller",
    issuer: "ThermoCo",
    issuerReference: "TC-991",
    location: loc.id,
    startsOn: todayUtc,
    endsOn: "2031-12-31",
    coverage: "5 year compressor warranty",
    claimInstructions: "Contact ThermoCo desk",
    document: docR1.id,
    documentRevision: 1,
    archived: false,
    reason: "Record chiller warranty",
  });
  const cert1 = await call(`${base}/certificates`, owner.token, {
    operation: randomUUID(),
    expectedRevision: 0,
    code: "CERT-FIRE",
    title: "Fire NOC Clearance",
    issuer: "Municipal Fire Authority",
    number: "FN-2026-88",
    scope: "Tower 1 Floor 1-5",
    package: pkg.id,
    issuedOn: todayUtc,
    expiresOn: "2028-12-31",
    document: docR1.id,
    documentRevision: 1,
    reason: "Initial NOC recorded",
  });

  // Inspection template + scheduled Final Inspection (incomplete!) + Handover checklist (incomplete!)
  await call(`${base}/inspections/templates`, owner.token, {
    operation: randomUUID(),
    expectedRevision: 0,
    code: "FI-CL",
    name: "Final Walkdown Checklist",
    items: ["Lobby finishes verified"],
  });
  await call(`${base}/final-inspections`, owner.token, {
    operation: randomUUID(),
    reference: "FI-2026-01",
    inspector: engineer.id,
    code: "FI-CL",
    revision: 1,
    package: pkg.id,
    due: "2099-01-15",
    area: "Tower 1 Lobby",
    instruction: "Inspect lobby handover readiness",
  });
  await call(`${base}/handover-checklists`, owner.token, {
    operation: randomUUID(),
    reference: "HC-01",
    title: "Civil Handover Dossier",
    due: "2099-01-20",
    package: pkg.id,
    items: ["As-built drawings signed"],
  });

  // Compile Handover Package R1 (Manager 1 = owner)
  const hp1 = await call(`${base}/handover-packages`, owner.token, {
    operation: randomUUID(),
    code: "HO-2026",
    title: "Phase 1 Tower Handover Dossier",
    packageNotes: "Compiled prior to final certificate verification",
  });
  assert.equal(hp1.revision, 1);
  assert.ok(hp1.unresolved_items.length >= 2); // incomplete checklist + scheduled final inspection

  // Self-approval denied
  await call(
    `${base}/handover-packages/${hp1.id}/review`,
    owner.token,
    {
      operation: randomUUID(),
      decision: "approved",
      reason: "Self approval blocked",
      expectedManifestDigest: hp1.manifest_digest,
    },
    403,
  );
  // The fixture API reads local files in its dedicated per-test evidence directory.
  const {
    rows: [pinned],
  } = await db.query(
    "SELECT object_key FROM document_revisions WHERE project_id=$1 AND document_id=$2 AND revision=1",
    [p, docR1.id],
  );
  const file = resolve(evidence, pinned.object_key);
  assert.ok(file.startsWith(resolve(evidence) + sep));
  const backup = file + "." + randomUUID();
  const originalBytes = await readFile(file);
  const manifestPath = `${base}/handover-packages/${hp1.id}/manifest`;
  await rename(file, backup);
  try {
    for (const expectedStatus of ["unavailable", "checksum_mismatch"]) {
      if (expectedStatus === "checksum_mismatch")
        await writeFile(file, Buffer.concat([originalBytes, Buffer.from([1])]));
      const result = await call(manifestPath, manager.token);
      assert.equal(result.metadataVerified, true);
      assert.equal(result.filesVerified, false);
      assert.equal(result.integrityVerified, false);
      assert.equal(
        result.files.find(
          (f: { documentId: string }) => f.documentId === docR1.id,
        ).status,
        expectedStatus,
      );
      await call(
        `${base}/handover-packages/${hp1.id}/review`,
        manager.token,
        {
          operation: randomUUID(),
          decision: "approved",
          reason: "Verify package before handover",
          expectedManifestDigest: hp1.manifest_digest,
        },
        409,
      );
    }
  } finally {
    await rename(backup, file);
  }
  const restored = await call(manifestPath, manager.token);
  assert.equal(restored.filesVerified, true);
  assert.equal(restored.integrityVerified, true);
  // Independent Manager 2 approval succeeds
  const hp1Rev = await call(
    `${base}/handover-packages/${hp1.id}/review`,
    manager.token,
    {
      operation: randomUUID(),
      decision: "approved",
      reason: "Verified R1 snapshot and unresolved-items disclosure",
      expectedManifestDigest: hp1.manifest_digest,
    },
  );
  assert.equal(hp1Rev.decision, "approved");

  // Mutate underlying state AFTER R1 approval: withdraw certificate & issue drawing R2!
  await call(`${base}/certificates/${cert1.id}/withdraw`, owner.token, {
    operation: randomUUID(),
    document: certNotice.id,
    documentRevision: 1,
    reason: "Withdrawn due to fire damper rework",
  });
  await call(`${base}/documents`, owner.token, {
    name: "As-Built Handover Drawing",
    expectedRevision: 1,
    audience: "project",
    image: imageFixture("png", 273),
  });

  // Verify original R1 package manifest STILL matches original immutable digest & R1 document revision!
  const man1 = await call(
    `${base}/handover-packages/${hp1.id}/manifest`,
    engineer.token,
  );
  assert.equal(man1.integrityVerified, true);
  assert.equal(man1.manifestDigest, hp1.manifest_digest);
  assert.equal(
    man1.package.certificate_snapshot[0].withdrawal_id,
    null,
    "Original R1 snapshot must remain untouched after later withdrawal",
  );

  // Compile R2 reflecting the withdrawn certificate
  const hp2 = await call(`${base}/handover-packages`, owner.token, {
    operation: randomUUID(),
    code: "HO-2026",
    title: "Phase 1 Tower Handover Dossier (Updated Post-Withdrawal)",
    packageNotes: "Flags withdrawn certificate CERT-FIRE",
    supersedesId: hp1.id,
  });
  assert.equal(hp2.revision, 2);
  assert.ok(
    hp2.unresolved_items.some((u: any) => u.kind === "withdrawn_certificate"),
  );

  // 4. Notifications (A09): preferences, list, unread count, mark read
  const entBefore = await call(
    `/v1/companies/${companyId}/enterprise`,
    owner.token,
  );
  assert.ok(entBefore.notifications.length >= 1);
  const firstNotif = entBefore.notifications[0];
  await call(
    `/v1/companies/${companyId}/enterprise/notifications/${firstNotif.id}/read`,
    owner.token,
    {},
  );
  await call(
    `/v1/companies/${companyId}/enterprise/notifications/preferences`,
    engineer.token,
    {
      operation: randomUUID(),
      channels: ["in_app", "email_digest"],
      events: ["handover_package", "archive"],
      muted: false,
    },
  );

  // 5. Project Archival & Read-Only Guard across API (N07)
  await call(`${base}/handover-packages/archive`, manager.token, {
    operation: randomUUID(),
    action: "archived",
    handoverPackageId: hp2.id,
    retentionUntil: "2036-12-31",
    reason: "Archival after handover submission R2",
  });
  const archOv = await call(base, engineer.token);
  assert.equal(archOv.archived, true);

  // Writes blocked while archived!
  await call(
    `${base}/reports`,
    engineer.token,
    {
      operation: randomUUID(),
      task_id: task.id,
      work_date: todayUtc,
      quantity: "5.000",
      notes: "Should fail because project is archived",
      photo,
    },
    409,
  );
  await call(
    `${base}/tasks`,
    owner.token,
    {
      name: "Blocked task",
      location_id: loc.id,
      package_id: pkg.id,
      unit: "m³",
      planned: "10.000",
      due: todayUtc,
      assignee: engineer.id,
    },
    409,
  );
  // Read & manifest verification remain allowed while archived
  const archMan = await call(
    `${base}/handover-packages/${hp1.id}/manifest`,
    engineer.token,
  );
  assert.equal(archMan.integrityVerified, true);

  // Non-owner manager cannot restore; company owner restores project to active!
  await call(
    `${base}/handover-packages/archive`,
    manager.token,
    {
      operation: randomUUID(),
      action: "restored_active",
      reason: "Unauthorized unarchive",
    },
    403,
  );
  await call(`${base}/handover-packages/archive`, owner.token, {
    operation: randomUUID(),
    action: "restored_active",
    reason: "Reopened for post-handover minor variation",
  });
  const postRestoreOv = await call(base, engineer.token);
  assert.equal(postRestoreOv.archived, false);

  // 6. Versioned External APIs & Signed Webhooks against local HTTP consumer (Q16)
  const receivedEvents: {
    headers: Record<string, string | string[] | undefined>;
    body: string;
  }[] = [];
  let failNext = true;
  const server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (d) => chunks.push(d));
    req.on("end", () => {
      const body = Buffer.concat(chunks).toString("utf8");
      if (failNext) {
        failNext = false;
        res.writeHead(503).end("Temporary consumer unavailability");
        return;
      }
      receivedEvents.push({ headers: req.headers, body });
      res
        .writeHead(200, { "Content-Type": "application/json" })
        .end('{"ok":true}');
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    const addr = server.address() as { port: number };
    const webhookUrl = `http://127.0.0.1:${addr.port}/hook`;
    const secret = "whsec_phase12_super_secret_key_99";

    await call(`/v1/companies/${companyId}/enterprise/webhooks`, owner.token, {
      operation: randomUUID(),
      name: "Local Consumer Hook",
      url: webhookUrl,
      events: ["handover.package.created", "enterprise.test"],
      secret,
    });

    // Attempt 1 -> 503 failure; then retry -> 200 delivered + HMAC verify; then duplicate dedupKey -> deduplicated!
    const dedupKey = `evt-${randomUUID()}`;
    const disp1 = await call(
      `/v1/companies/${companyId}/enterprise/webhooks/dispatch`,
      owner.token,
      {
        eventType: "handover.package.created",
        dedupKey,
        payload: { projectId: p, packageId: hp2.id, revision: 2 },
      },
    );
    assert.equal(disp1.dispatched, 1);
    assert.equal(disp1.results[0].delivery.status, "failed");
    assert.equal(disp1.results[0].delivery.last_http_status, 503);

    const retryRes = await call(
      `/v1/companies/${companyId}/enterprise/webhooks/deliveries/${disp1.results[0].delivery.id}/retry`,
      owner.token,
      {},
    );
    assert.equal(retryRes.delivery.status, "delivered");
    assert.equal(retryRes.delivery.attempt_count, 2);

    const dispDup = await call(
      `/v1/companies/${companyId}/enterprise/webhooks/dispatch`,
      owner.token,
      {
        eventType: "handover.package.created",
        dedupKey,
        payload: { projectId: p, packageId: hp2.id, revision: 2 },
      },
    );
    assert.equal(dispDup.results[0].deduplicated, true);
    assert.equal(receivedEvents.length, 1);

    const expectedHmac =
      "sha256=" +
      createHmac("sha256", secret).update(receivedEvents[0].body).digest("hex");
    assert.equal(
      receivedEvents[0].headers["x-cos-signature-256"],
      expectedHmac,
    );
    assert.equal(receivedEvents[0].headers["x-cos-api-version"], "v1");

    // External Scoped API Key verification (read:handover allowed, wrong scope 403, revoked 401)
    const keyHandover = await call(
      `/v1/companies/${companyId}/enterprise/api-clients`,
      owner.token,
      {
        operation: randomUUID(),
        name: "BI Connector Key",
        scopes: ["read:handover"],
      },
    );
    const keyWrongScope = await call(
      `/v1/companies/${companyId}/enterprise/api-clients`,
      owner.token,
      {
        operation: randomUUID(),
        name: "Project Only Key",
        scopes: ["read:projects"],
      },
    );

    const extOk = await fetch(
      `${origin}/v1/external/v1/projects/${p}/handover-summary`,
      { headers: { "x-api-key": keyHandover.plaintextKey } },
    );
    assert.equal(extOk.status, 200);
    assert.equal(extOk.headers.get("x-cos-api-version"), "v1");
    const extJson = await extOk.json();
    assert.equal(extJson.handoverPackages.length, 2);

    for (const allowExternalExports of [false, true]) {
      await call(
        `/v1/companies/${companyId}/enterprise/settings`,
        owner.token,
        {
          operation: randomUUID(),
          defaultCurrency: "INR",
          timezone: "Asia/Kolkata",
          codePrefix: "COS",
          fiscalYearStartMonth: 4,
          retentionDays: 3650,
          allowExternalExports,
          expectedRevision: allowExternalExports ? 2 : 1,
          reason: "Review external handover access",
        },
      );
      const response = await fetch(
        `${origin}/v1/external/v1/projects/${p}/handover-summary`,
        {
          headers: { "x-api-key": keyHandover.plaintextKey },
        },
      );
      assert.equal(response.status, allowExternalExports ? 200 : 403);
      const summary = await response.json();
      if (allowExternalExports)
        assert.equal(summary.handoverPackages.length, 2);
      else assert.ok(!("handoverPackages" in summary));
    }

    const filingFolder = await call(`${base}/documents/folders`, owner.token, {
      operation: randomUUID(),
      code: "HANDOVER",
      name: "Handover records",
      classification: "general",
      audience: "project",
    });
    await call(`${base}/documents/filing`, owner.token, {
      operation: randomUUID(),
      documentId: docR1.id,
      folderId: filingFolder.id,
      classification: "specification",
      discipline: "QA",
      managersOnly: true,
      note: "Management review in progress",
    });
    await call(
      `${base}/documents/${docR1.id}/1`,
      engineer.token,
      undefined,
      404,
    );
    await call(manifestPath, engineer.token, undefined, 404);
    const fieldList = await call(`${base}/handover-packages`, engineer.token);
    assert.equal(fieldList.packages.length, 0);
    assert.equal(
      fieldList.archiveEvents.find(
        (event: { action: string }) => event.action === "archived",
      ).handover_package_id,
      null,
    );
    const managerList = await call(`${base}/handover-packages`, manager.token);
    assert.equal(
      managerList.archiveEvents.find(
        (event: { action: string }) => event.action === "archived",
      ).handover_package_id,
      hp2.id,
    );
    const fieldGraph = await call(`${base}/execution/graph`, engineer.token);
    assert.ok(!JSON.stringify(fieldGraph).includes(docR1.id));
    const execution = await call(`${base}/execution`, engineer.token);
    assert.ok(
      !execution.documents.some((doc: { id: string }) => doc.id === docR1.id),
    );
    const managerGraph = await call(`${base}/execution/graph`, manager.token);
    assert.ok(JSON.stringify(managerGraph).includes(docR1.id));
    assert.equal(
      (await call(manifestPath, manager.token)).integrityVerified,
      true,
    );
    await call(
      `${base}/documents/${docR1.id}/1`,
      engineer.token,
      undefined,
      404,
    );
    const mgrDownload = await fetch(
      `${origin}${base}/documents/${docR1.id}/1`,
      { headers: { Origin: origin, authorization: `Bearer ${manager.token}` } },
    );
    assert.equal(mgrDownload.status, 200);
    const extAfterFiling = await fetch(
      `${origin}/v1/external/v1/projects/${p}/handover-summary`,
      {
        headers: { "x-api-key": keyHandover.plaintextKey },
      },
    );
    assert.equal(extAfterFiling.status, 200);
    assert.deepEqual((await extAfterFiling.json()).handoverPackages, []);

    const extForbidden = await fetch(
      `${origin}/v1/external/v1/projects/${p}/handover-summary`,
      { headers: { "x-api-key": keyWrongScope.plaintextKey } },
    );
    assert.equal(extForbidden.status, 403);

    await call(
      `/v1/companies/${companyId}/enterprise/api-clients/${keyHandover.id}/revoke`,
      owner.token,
      {},
    );
    const extRevoked = await fetch(
      `${origin}/v1/external/v1/projects/${p}/handover-summary`,
      { headers: { "x-api-key": keyHandover.plaintextKey } },
    );
    assert.equal(extRevoked.status, 401);
  } finally {
    server.close();
  }
}
