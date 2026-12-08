import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import type { Pool } from "pg";
import { imageFixture } from "./image.mjs";

type Call = (
  path: string,
  token?: string,
  body?: unknown,
  expected?: number,
) => Promise<any>;

export async function checkPhase15Execution(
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
) {
  const { owner, manager, engineer, outsider } = accounts;
  const issuePngB64 = imageFixture("png", 311);
  const issuePngBytes = Buffer.from(issuePngB64, "base64");
  const issuePngHash = createHash("sha256").update(issuePngBytes).digest("hex");
  const siPngB64 = imageFixture("png", 312);
  const siPngBytes = Buffer.from(siPngB64, "base64");
  const siPngHash = createHash("sha256").update(siPngBytes).digest("hex");

  // Provision isolated project with owner, delegated manager, and assigned engineer
  const p = (
    await call(`/v1/companies/${companyId}/projects`, owner.token, {
      name: "Phase 15 Execution Site",
    })
  ).id;
  const base = `/v1/projects/${p}`;
  const mgrInv = await call(`${base}/invitations`, owner.token, {
    email: manager.email,
    role: "manager",
  });
  await call("/v1/join", manager.token, { code: mgrInv.code });
  const engInv = await call(`${base}/invitations`, manager.token, {
    email: engineer.email,
    role: "engineer",
  });
  await call("/v1/join", engineer.token, { code: engInv.code });

  const loc = (
    await call(`${base}/dimensions/locations`, manager.token, {
      name: "Tower A Core",
    })
  ).id;
  const pkg = (
    await call(`${base}/dimensions/packages`, manager.token, {
      name: "Superstructure",
    })
  ).id;
  const taskId = (
    await call(`${base}/tasks`, manager.token, {
      name: "Core Wall Formwork",
      assignee: engineer.id,
      location_id: loc,
      package_id: pkg,
      unit: "m²",
      planned: "240.000",
      due: "2027-06-30",
    })
  ).id;

  // Issue a drawing revision + cost code + BOQ + approved budget so B10/B15 relationship graph links everything
  const doc = await call(`${base}/documents`, manager.token, {
    name: "Core Wall GA-01",
    expectedRevision: 0,
    audience: "project",
    image: issuePngB64,
  });
  const costCodeOp = randomUUID();
  await call(`${base}/cost-codes`, manager.token, {
    operation: costCodeOp,
    code: "STR-10",
    name: "Structural Concrete",
    description: "Structural concrete work",
    active: true,
    expectedRevision: 0,
  });
  await call(`${base}/boq`, manager.token, {
    operation: randomUUID(),
    expectedRevision: 0,
    currency: "INR",
    items: [
      {
        code: "STR-10",
        description: "Core Wall Pour",
        unit: "m²",
        quantity: "240.000",
        rate: "1500.00",
      },
    ],
  });
  await call(`${base}/boq/1/approve`, manager.token, {});
  const prop = await call(`${base}/budgets`, manager.token, {
    operation: randomUUID(),
    expectedRevision: 0,
    currency: "INR",
    basis: "Approved core wall budget",
    lines: [{ code: "STR-10", revision: 1, amount: "360000.00" }],
  });
  await call(`${base}/budgets/limits`, owner.token, {
    operation: randomUUID(),
    reviewer: owner.id,
    currency: "INR",
    ceiling: "1000000.00",
    expectedRevision: 0,
    reason: "Authorize owner budget approval limit",
  });
  await call(`${base}/budgets/${prop.id}/review`, owner.token, {
    operation: randomUUID(),
    decision: "approved",
    reason: "Aligned with BOQ total 360000.00 INR",
  });

  // 1. Hierarchical WBS (C01) & RBAC / replay safety
  const wbsRootOp = randomUUID();
  const wbsRoot = await call(`${base}/execution/wbs`, manager.token, {
    operation: wbsRootOp,
    parentId: null,
    code: "1.0",
    title: "Tower Structure",
    locationId: loc,
    packageId: pkg,
    costCode: "STR-10",
    sortOrder: 1,
  });
  const wbsReplay = await call(`${base}/execution/wbs`, manager.token, {
    operation: wbsRootOp,
    parentId: null,
    code: "1.0",
    title: "Tower Structure",
    locationId: loc,
    packageId: pkg,
    costCode: "STR-10",
    sortOrder: 1,
  });
  assert.equal(wbsReplay.id, wbsRoot.id);
  await call(
    `${base}/execution/wbs`,
    manager.token,
    {
      operation: wbsRootOp,
      parentId: null,
      code: "1.0",
      title: "Tampered WBS",
      locationId: loc,
      packageId: pkg,
      costCode: "STR-10",
      sortOrder: 1,
    },
    409,
  );
  await call(
    `${base}/execution/wbs`,
    engineer.token,
    {
      operation: randomUUID(),
      parentId: null,
      code: "2.0",
      title: "Engineer blocked",
    },
    403,
  );
  await call(
    `${base}/execution/wbs`,
    outsider.token,
    {
      operation: randomUUID(),
      parentId: null,
      code: "3.0",
      title: "Outsider blocked",
    },
    404,
  );
  const wbsChild = await call(`${base}/execution/wbs`, manager.token, {
    operation: randomUUID(),
    parentId: wbsRoot.id,
    code: "1.1",
    title: "Core Shear Walls",
    locationId: loc,
    packageId: pkg,
    costCode: "STR-10",
    sortOrder: 2,
  });

  // 2. Subtasks (C02) & Kanban Board (C05, C06) + trigger immutability
  const sub = await call(`${base}/execution/subtasks`, manager.token, {
    operation: randomUUID(),
    taskId,
    title: "Inspect tie rods and props",
    assignee: engineer.id,
    dueOn: "2027-06-15",
    sortOrder: 1,
  });
  await call(
    `${base}/execution/subtasks/${sub.id}/toggle`,
    outsider.token,
    { completed: true },
    404,
  );
  const toggled = await call(
    `${base}/execution/subtasks/${sub.id}/toggle`,
    engineer.token,
    { completed: true },
  );
  assert.equal(toggled.completed, true);

  // Engineer moves own task todo -> in_progress -> review, blocked from done
  await call(`${base}/execution/kanban`, engineer.token, {
    operation: randomUUID(),
    taskId,
    toColumn: "in_progress",
    priority: "high",
    wbsNodeId: wbsChild.id,
    reason: "Shutters mobilized",
  });
  await call(
    `${base}/execution/kanban`,
    engineer.token,
    {
      operation: randomUUID(),
      taskId,
      toColumn: "done",
      priority: "high",
      wbsNodeId: wbsChild.id,
      reason: "Unauthorized engineer close",
    },
    403,
  );
  const movedDone = await call(`${base}/execution/kanban`, manager.token, {
    operation: randomUUID(),
    taskId,
    toColumn: "done",
    priority: "high",
    wbsNodeId: wbsChild.id,
    reason: "Verified on site",
  });
  assert.equal(movedDone.boardColumn, "done");

  await assert.rejects(
    db.query("DELETE FROM task_board_events WHERE project_id=$1", [p]),
    /Immutable project record/,
  );

  // 3. Project & Field Issues (C08, J07) with real private evidence photo + RBAC
  const iss = await call(`${base}/execution/issues`, engineer.token, {
    operation: randomUUID(),
    code: "ISS-01",
    title: "Starter rebar clash at elevator opening",
    description: "Rebar fouls embed plate on Grid C3.",
    category: "coordination",
    severity: "high",
    locationId: loc,
    packageId: pkg,
    wbsNodeId: wbsChild.id,
    ownerId: engineer.id,
    dueOn: "2027-06-10",
    photo: issuePngB64,
  });
  const photoRes = await fetch(
    `${origin}${base}/execution/issues/${iss.id}/photo`,
    { headers: { Origin: origin, authorization: `Bearer ${manager.token}` } },
  );
  assert.equal(photoRes.status, 200);
  const gotBytes = Buffer.from(await photoRes.arrayBuffer());
  assert.equal(
    createHash("sha256").update(gotBytes).digest("hex"),
    issuePngHash,
  );
  const outsiderPhoto = await fetch(
    `${origin}${base}/execution/issues/${iss.id}/photo`,
    { headers: { Origin: origin, authorization: `Bearer ${outsider.token}` } },
  );
  assert.equal(outsiderPhoto.status, 404);

  await call(`${base}/execution/issues/${iss.id}/events`, engineer.token, {
    operation: randomUUID(),
    action: "resolved",
    note: "Trimmed clash per structural markup",
    nextOwnerId: null,
  });
  await call(
    `${base}/execution/issues/${iss.id}/events`,
    engineer.token,
    {
      operation: randomUUID(),
      action: "closed",
      note: "Engineer cannot close issue",
      nextOwnerId: null,
    },
    403,
  );
  const closedIss = await call(
    `${base}/execution/issues/${iss.id}/events`,
    manager.token,
    {
      operation: randomUUID(),
      action: "closed",
      note: "Closed after field inspection",
      nextOwnerId: null,
    },
  );
  assert.equal(closedIss.status, "closed");
  await assert.rejects(
    db.query(
      "UPDATE project_issue_events SET note='tamper' WHERE project_id=$1",
      [p],
    ),
    /Immutable project record/,
  );

  // 4. Site Instructions (J06) pinned to drawing revision + notification + field photo ack
  const si = await call(`${base}/execution/site-instructions`, manager.token, {
    operation: randomUUID(),
    code: "SI-01",
    title: "Add kickers along Lift Core North",
    body: "Install 100mm concrete kickers per drawing GA-01 R1.",
    issuedOn: "2026-12-09",
    locationId: loc,
    packageId: pkg,
    wbsNodeId: wbsChild.id,
    documentId: doc.id,
    documentRevision: 1,
    recipientId: engineer.id,
  });
  const siAck = await call(
    `${base}/execution/site-instructions/${si.id}/events`,
    engineer.token,
    {
      operation: randomUUID(),
      action: "acknowledged",
      responseNote: "Formwork carpenters briefed on GA-01 R1.",
    },
  );
  assert.equal(siAck.status, "acknowledged");
  const siComp = await call(
    `${base}/execution/site-instructions/${si.id}/events`,
    engineer.token,
    {
      operation: randomUUID(),
      action: "completed",
      responseNote: "Kickers poured and cured.",
      photo: siPngB64,
    },
  );
  assert.equal(siComp.status, "completed");
  const siPhotoRes = await fetch(
    `${origin}${base}/execution/site-instructions/${si.id}/events/${siComp.id}/photo`,
    { headers: { Origin: origin, authorization: `Bearer ${manager.token}` } },
  );
  assert.equal(siPhotoRes.status, 200);
  const gotSiBytes = Buffer.from(await siPhotoRes.arrayBuffer());
  assert.equal(
    createHash("sha256").update(gotSiBytes).digest("hex"),
    siPngHash,
  );

  // 5. Daily Work Log (J03) + Collaboration & @mentions (C09)
  const wLog = await call(`${base}/execution/work-logs`, engineer.token, {
    operation: randomUUID(),
    logDate: "2026-12-09",
    shift: "day",
    locationId: loc,
    packageId: pkg,
    wbsNodeId: wbsChild.id,
    weather: "Dry / 29C",
    crewCount: 14,
    equipmentCount: 2,
    summary: "Installed core shutters and kicker Starter bars.",
    hindranceNotes: "Crane swing pause 30m during windy gust.",
    reportId: null,
  });
  assert.ok(wLog.id);

  const rootComment = await call(`${base}/execution/comments`, manager.token, {
    operation: randomUUID(),
    entityType: "issue",
    entityId: iss.id,
    parentCommentId: null,
    body: "@Engineer please upload closeout reference before next lift.",
    mentionedUserIds: [engineer.id, outsider.id],
  });
  const replyComment = await call(
    `${base}/execution/comments`,
    engineer.token,
    {
      operation: randomUUID(),
      entityType: "issue",
      entityId: iss.id,
      parentCommentId: rootComment.id,
      body: "Uploaded and closed.",
      mentionedUserIds: [manager.id],
    },
  );
  assert.ok(replyComment.id);
  const outsiderNotifs = (
    await db.query(
      `SELECT count(*)::int AS c FROM enterprise_notifications WHERE company_id=$1 AND recipient_id=$2`,
      [companyId, outsider.id],
    )
  ).rows[0].c;
  assert.equal(
    outsiderNotifs,
    0,
    "Foreign user must never be mentioned or notified",
  );
  const engEnterprise = await call(
    `/v1/companies/${companyId}/enterprise`,
    engineer.token,
  );
  assert.ok(
    engEnterprise.notifications.some(
      (n: any) => n.category === "mention" && n.entity_id === iss.id,
    ),
  );
  assert.ok(
    engEnterprise.notifications.some(
      (n: any) => n.category === "site_instruction" && n.entity_id === si.id,
    ),
  );
  await assert.rejects(
    db.query("DELETE FROM entity_comments WHERE project_id=$1", [p]),
    /Immutable project record/,
  );

  // 6. Unified Relationship Graph (B15 + B10 budget linkage)
  const mgrGraph = await call(`${base}/execution/graph`, manager.token);
  assert.ok(
    mgrGraph.nodes.some((n: any) => n.kind === "wbs" && n.code === "1.1"),
  );
  assert.ok(mgrGraph.nodes.some((n: any) => n.kind === "subtask"));
  assert.ok(mgrGraph.nodes.some((n: any) => n.kind === "budget"));
  assert.ok(
    mgrGraph.nodes.some((n: any) => n.kind === "issue" && n.code === "ISS-01"),
  );
  assert.ok(
    mgrGraph.nodes.some(
      (n: any) => n.kind === "site_instruction" && n.code === "SI-01",
    ),
  );
  assert.ok(mgrGraph.edges.some((e: any) => e.relation === "CHILD_WBS"));
  assert.ok(mgrGraph.edges.some((e: any) => e.relation === "BUDGET_FOR"));
  assert.ok(
    mgrGraph.edges.some((e: any) => e.relation === "REFERENCES_DOCUMENT"),
  );

  const engGraph = await call(`${base}/execution/graph`, engineer.token);
  assert.ok(
    !engGraph.nodes.some(
      (n: any) => n.kind === "budget" || n.kind === "work_order",
    ),
    "Engineer graph must exclude manager-only commercial budgets & work orders",
  );

  // 7. Archival read-only lock check across execution writes
  await call(`${base}/handover-packages/archive`, manager.token, {
    operation: randomUUID(),
    action: "archived",
    reason: "Lock for Phase 15 archival audit",
  });
  await call(
    `${base}/execution/issues`,
    engineer.token,
    {
      operation: randomUUID(),
      code: "ISS-ARCH",
      title: "Blocked after archive",
      description: "Must fail read-only lock",
      category: "site",
      severity: "low",
      locationId: loc,
      packageId: pkg,
    },
    409,
  );
}
