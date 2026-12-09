import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import type { Pool } from "pg";
import { imageFixture } from "./image.mjs";

type CallFn = (
  path: string,
  token: string,
  body?: unknown,
  status?: number,
) => Promise<any>;

type User = { id: string; token: string; email: string; name?: string };

export async function checkPhase9DocumentsWorkflowLifecycle(
  call: CallFn,
  db: Pool,
  users: { owner: User; mgr1: User; mgr2: User; eng: User; outsider: User },
  companyId: string,
) {
  const { owner, mgr1, mgr2, eng, outsider } = users;
  const project = await call(
    "/v1/companies/" + companyId + "/projects",
    owner.token,
    { name: "Phase 9 Document Repository & Configurable Workflows" },
  );
  const base = "/v1/projects/" + project.id;

  const inviteAndJoin = async (u: User, role: "manager" | "engineer") => {
    const inv = await call(base + "/invitations", owner.token, {
      email: u.email,
      role,
    });
    await call("/v1/join", u.token, { code: inv.code });
  };
  await inviteAndJoin(mgr1, "manager");
  await inviteAndJoin(mgr2, "manager");
  await inviteAndJoin(eng, "engineer");

  const loc = await call(base + "/dimensions/locations", owner.token, {
    name: "Turbine Hall",
  });
  const pkg = await call(base + "/dimensions/packages", owner.token, {
    name: "Civil Foundation",
  });
  const task = await call(base + "/tasks", owner.token, {
    name: "Pour foundation slab per WI",
    assignee: eng.id,
    location_id: loc.id,
    package_id: pkg.id,
    unit: "m³",
    planned: "50",
    due: "2027-06-30",
  });

  // L01: Document repository folders, filing & access boundaries
  const wiFolder = await call(base + "/documents/folders", owner.token, {
    operation: randomUUID(),
    code: "WI-01",
    name: "Site Work Instructions",
    classification: "work_instruction",
    audience: "project",
  });
  const secFolder = await call(base + "/documents/folders", owner.token, {
    operation: randomUUID(),
    code: "COMM-01",
    name: "Commercial Tenders",
    classification: "commercial",
    audience: "procurement",
  });
  // Engineer cannot create repository folders
  await call(
    base + "/documents/folders",
    eng.token,
    {
      operation: randomUUID(),
      code: "ENG-TRY",
      name: "Unauthorized",
      classification: "general",
      audience: "project",
    },
    403,
  );
  // Second tenant isolated
  await call(base + "/documents/repository", outsider.token, undefined, 404);

  const imgR1 = imageFixture("png", 211);
  const hashR1 = createHash("sha256")
    .update(Buffer.from(imgR1, "base64"))
    .digest("hex");
  const imgR2 = imageFixture("png", 212);
  const secretImg = imageFixture("png", 213);

  const wiDoc = await call(base + "/documents", owner.token, {
    name: "WI-SLAB-01",
    audience: "project",
    expectedRevision: 0,
    image: imgR1,
  });
  const secretDoc = await call(base + "/documents", owner.token, {
    name: "TENDER-RATES",
    audience: "procurement",
    expectedRevision: 0,
    image: secretImg,
  });
  const mgrOnlyProjDoc = await call(base + "/documents", owner.token, {
    name: "INTERNAL-MEMO",
    audience: "project",
    expectedRevision: 0,
    image: secretImg,
  });

  await call(base + "/documents/filing", owner.token, {
    operation: randomUUID(),
    documentId: wiDoc.id,
    folderId: wiFolder.id,
    classification: "work_instruction",
    discipline: "Structural",
    tags: ["concrete", "slab"],
    managersOnly: false,
    note: "Filed under Site Work Instructions",
  });
  await call(base + "/documents/filing", owner.token, {
    operation: randomUUID(),
    documentId: secretDoc.id,
    folderId: secFolder.id,
    classification: "commercial",
    discipline: "Commercial",
    tags: ["confidential"],
    managersOnly: true,
    note: "Commercial rates restricted to managers",
  });
  await call(base + "/documents/filing", owner.token, {
    operation: randomUUID(),
    documentId: mgrOnlyProjDoc.id,
    folderId: wiFolder.id,
    classification: "specification",
    discipline: "QA",
    managersOnly: true,
    note: "Manager-only QA memo",
  });

  const mgrSearch = await call(
    base + `/documents/search?folderId=${wiFolder.id}&status=current`,
    mgr1.token,
  );
  assert.equal(mgrSearch.results.length, 2);
  const engSearch = await call(
    base + `/documents/search?folderId=${wiFolder.id}&status=current`,
    eng.token,
  );
  assert.equal(engSearch.results.length, 1);
  assert.equal(engSearch.results[0].name, "WI-SLAB-01");
  await call(
    base + `/documents/${mgrOnlyProjDoc.id}/1`,
    eng.token,
    undefined,
    404,
  );
  await call(base + `/documents/${secretDoc.id}/1`, eng.token, undefined, 404);

  // L11 & L12: Controlled distribution, read receipts, withdrawal & superseded protection
  const dist1 = await call(
    base + "/documents/controlled-distributions",
    owner.token,
    {
      operation: randomUUID(),
      documentId: wiDoc.id,
      documentRevision: 1,
      copySeries: "CC-SLAB-01",
      purpose: "work_instruction",
      instruction: "Follow slab pour sequence and vibrate edges",
      acknowledgeBy: "2027-06-15",
      recipients: [eng.id, mgr1.id],
    },
  );
  // Digest mismatch rejected
  await call(
    base + `/documents/controlled-distributions/${dist1.id}/acknowledge`,
    eng.token,
    {
      operation: randomUUID(),
      note: "Bad digest",
      verifiedDigest: "0".repeat(64),
    },
    400,
  );
  // Non-recipient cannot acknowledge
  await call(
    base + `/documents/controlled-distributions/${dist1.id}/acknowledge`,
    mgr2.token,
    {
      operation: randomUUID(),
      note: "Not addressed",
      verifiedDigest: hashR1,
    },
    403,
  );
  // Named recipient confirms read receipt with SHA-256 verification
  await call(
    base + `/documents/controlled-distributions/${dist1.id}/acknowledge`,
    eng.token,
    {
      operation: randomUUID(),
      note: "Read R1 work instruction",
      verifiedDigest: hashR1,
    },
  );
  // Active R1 work instruction allowed in field report
  await call(base + "/reports", eng.token, {
    operation: randomUUID(),
    task_id: task.id,
    work_date: "2026-12-08",
    quantity: "10",
    notes: "Executed pour against R1",
    photo: imgR1,
    workInstructionId: wiDoc.id,
    workInstructionRevision: 1,
  });

  // Issue Revision 2 of WI-SLAB-01 (superseding R1)
  await call(base + "/documents", owner.token, {
    name: "WI-SLAB-01",
    audience: "project",
    expectedRevision: 1,
    image: imgR2,
  });
  const wiCheckR1 = await call(
    base + `/documents/${wiDoc.id}/1/work-instruction-check`,
    eng.token,
  );
  assert.equal(wiCheckR1.superseded, true);
  await call(
    base + "/documents/controlled-distributions/" + dist1.id + "/file",
    eng.token,
    undefined,
    409,
  );
  assert.equal(wiCheckR1.usableAsWorkInstruction, false);
  assert.equal(wiCheckR1.currentRevision, 2);

  // L12 blocks superseded R1 in field execution, new controlled copy, and pending read receipt
  await call(
    base + "/reports",
    eng.token,
    {
      operation: randomUUID(),
      task_id: task.id,
      work_date: "2026-12-08",
      quantity: "5",
      notes: "Should fail on superseded R1",
      photo: imgR1,
      workInstructionId: wiDoc.id,
      workInstructionRevision: 1,
    },
    409,
  );
  await call(
    base + "/documents/controlled-distributions",
    owner.token,
    {
      operation: randomUUID(),
      documentId: wiDoc.id,
      documentRevision: 1,
      copySeries: "CC-SLAB-OLD",
      purpose: "work_instruction",
      instruction: "Superseded issue must block",
      acknowledgeBy: "2027-06-15",
      recipients: [eng.id],
    },
    409,
  );
  await call(
    base + `/documents/controlled-distributions/${dist1.id}/acknowledge`,
    mgr1.token,
    {
      operation: randomUUID(),
      note: "Too late - R1 superseded",
      verifiedDigest: hashR1,
    },
    409,
  );
  // Verify R2 controlled copy can be issued & withdrawn by manager
  const dist2 = await call(
    base + "/documents/controlled-distributions",
    owner.token,
    {
      operation: randomUUID(),
      documentId: wiDoc.id,
      documentRevision: 2,
      copySeries: "CC-SLAB-02",
      purpose: "work_instruction",
      instruction: "Follow R2 slab pour sequence",
      acknowledgeBy: "2027-06-20",
      recipients: [eng.id],
    },
  );
  await call(
    base + `/documents/controlled-distributions/${dist2.id}/withdraw`,
    eng.token,
    { operation: randomUUID(), reason: "Engineer cannot withdraw" },
    403,
  );
  await call(
    base + `/documents/controlled-distributions/${dist2.id}/withdraw`,
    owner.token,
    { operation: randomUUID(), reason: "Hold for reinforcement change" },
  );
  await call(
    base + `/documents/controlled-distributions/${dist2.id}/acknowledge`,
    eng.token,
    { operation: randomUUID(), note: "Should fail after withdrawal" },
    409,
  );

  // Historical R1 bytes remain accessible to authorized members with exact SHA-256
  const fieldCheck =
    base + "/documents/" + wiDoc.id + "/2/work-instruction-check";
  const recalled = await call(fieldCheck, eng.token);
  assert.equal(recalled.superseded, false);
  assert.equal(recalled.usableAsWorkInstruction, false);
  const fieldReport = {
    operation: randomUUID(),
    task_id: task.id,
    work_date: "2026-12-08",
    quantity: "1",
    notes: "Checked R2 work copy",
    photo: imgR2,
    workInstructionId: wiDoc.id,
    workInstructionRevision: 2,
  };
  await call(base + "/reports", eng.token, fieldReport, 409);
  const replacement = await call(
    base + "/documents/controlled-distributions",
    owner.token,
    {
      operation: randomUUID(),
      documentId: wiDoc.id,
      documentRevision: 2,
      copySeries: "CC-SLAB-REISSUE",
      purpose: "work_instruction",
      instruction: "Resume work with the reviewed opening",
      acknowledgeBy: "2027-06-21",
      recipients: [eng.id],
    },
  );
  assert.equal(
    (await call(fieldCheck, eng.token)).usableAsWorkInstruction,
    true,
  );
  const submitted = await call(base + "/reports", eng.token, fieldReport);
  await call(
    base +
      "/documents/controlled-distributions/" +
      replacement.id +
      "/withdraw",
    owner.token,
    {
      operation: randomUUID(),
      reason: "Field work complete",
    },
  );
  assert.equal(
    (await call(base + "/reports", eng.token, fieldReport)).id,
    submitted.id,
  );
  await call(
    base + "/documents/controlled-distributions/" + dist2.id + "/file",
    eng.token,
    undefined,
    409,
  );
  await call(
    base + "/documents/controlled-distributions/" + dist2.id + "/file",
    outsider.token,
    undefined,
    404,
  );
  const repoCheck = await call(base + "/documents/repository", eng.token);
  assert.ok(
    repoCheck.documents.some(
      (d: any) => d.id === wiDoc.id && d.current_revision === 2,
    ),
  );

  // M01-M08: Configurable Workflow Engine & Visual Policy Validation
  // Invalid chain rejected: no unconditional ('always') step
  await call(
    base + "/document-approvals/policies",
    owner.token,
    {
      operation: randomUUID(),
      audience: "project",
      expectedRevision: 0,
      workflowName: "Invalid Dead-end Chain",
      steps: [
        {
          stepLabel: "High Value Gate",
          reviewerId: mgr2.id,
          requiredRole: "manager",
          conditionType: "min_amount",
          conditionAmount: "50000.00",
          conditionCurrency: "INR",
          requireEvidence: false,
        },
      ],
      reason: "Reject unreachable policy",
    },
    400,
  );
  // Invalid chain rejected: owner role assigned to non-owner manager
  await call(
    base + "/document-approvals/policies",
    owner.token,
    {
      operation: randomUUID(),
      audience: "project",
      expectedRevision: 0,
      workflowName: "Invalid Owner Step",
      steps: [
        {
          stepLabel: "Fake Owner Signoff",
          reviewerId: mgr2.id,
          requiredRole: "owner",
          conditionType: "always",
          requireEvidence: false,
        },
      ],
      reason: "Reject wrong owner role assignment",
    },
    400,
  );

  // Set financial authority ceiling for mgr2: INR 50,000.00
  await call(base + "/document-approvals/authorities", owner.token, {
    operation: randomUUID(),
    memberId: mgr2.id,
    currency: "INR",
    maxAmount: "50000.00",
    active: true,
    expectedRevision: 0,
    reason: "Initial manager approval ceiling INR 50k",
  });

  // Valid Chain Revision 1: Step 1 (always, mgr2, limit 50k, evidence required, deadline 1m -> escalate owner),
  // Step 2 (conditional min_amount >= INR 40k, owner, requiredRole='owner')
  const chainRev1 = await call(
    base + "/document-approvals/policies",
    owner.token,
    {
      operation: randomUUID(),
      audience: "project",
      expectedRevision: 0,
      workflowName: "Two-Stage Value & Evidence Chain",
      steps: [
        {
          stepLabel: "Technical & Commercial Check",
          reviewerId: mgr2.id,
          requiredRole: "manager",
          maxAmount: "50000.00",
          currency: "INR",
          requireEvidence: true,
          conditionType: "always",
          deadlineMinutes: 1,
          escalationRecipient: owner.id,
        },
        {
          stepLabel: "Executive Owner Signoff",
          reviewerId: owner.id,
          requiredRole: "owner",
          requireEvidence: false,
          conditionType: "min_amount",
          conditionAmount: "40000.00",
          conditionCurrency: "INR",
        },
      ],
      deadlineMinutes: 1,
      escalationRecipient: owner.id,
      reason: "Configured multi-step conditional chain",
    },
  );

  // Conditional skip test: amount INR 10,000 skips Step 2 -> 1-step chain [mgr2]
  const lowCand = await call(base + "/document-approvals", mgr1.token, {
    operation: randomUUID(),
    name: "SUB-LOW-10K",
    audience: "project",
    classification: "drawing",
    folderId: wiFolder.id,
    amount: "10000.00",
    currency: "INR",
    expectedRevision: 0,
    expectedAttempt: 0,
    chain: chainRev1.id,
    note: "Sub-threshold submission should skip owner step",
    image: imgR1,
  });
  const lowDetailBefore = await call(
    base + `/document-approvals/${lowCand.id}/detail`,
    mgr2.token,
  );
  assert.equal(lowDetailBefore.steps.length, 1);
  // M06: Approve without mandatory evidence fails
  await call(
    base + `/document-approvals/${lowCand.id}/review`,
    mgr2.token,
    {
      operation: randomUUID(),
      outcome: "approve",
      reason: "Missing evidence attachment",
    },
    400,
  );
  // Approve with evidence succeeds and publishes R1 in 1 step
  await call(base + `/document-approvals/${lowCand.id}/review`, mgr2.token, {
    operation: randomUUID(),
    outcome: "approve",
    reason: "Checked with signed markup photo",
    image: imgR2,
  });
  const lowDetailAfter = await call(
    base + `/document-approvals/${lowCand.id}/detail`,
    mgr1.token,
  );
  assert.equal(lowDetailAfter.status, "approve");
  assert.equal(lowDetailAfter.revision, 1);
  assert.ok(lowDetailAfter.steps[0].evidenceDigest);

  // High-value submission (INR 45,000): activates BOTH Step 1 (mgr2) and Step 2 (owner)
  const highCand1 = await call(base + "/document-approvals", mgr1.token, {
    operation: randomUUID(),
    name: "SPEC-HIGH-45K",
    audience: "project",
    classification: "work_instruction",
    folderId: wiFolder.id,
    amount: "45000.00",
    currency: "INR",
    expectedRevision: 0,
    expectedAttempt: 0,
    chain: chainRev1.id,
    note: "High-value instruction requiring 2 steps",
    image: imgR1,
  });

  // Owner updates Policy Revision 2 to single-step (removing owner step) WHILE highCand1 is in-flight
  await call(base + "/document-approvals/policies", owner.token, {
    operation: randomUUID(),
    audience: "project",
    expectedRevision: 1,
    workflowName: "Simplified Chain Rev 2",
    steps: [
      {
        stepLabel: "Manager Single Gate",
        reviewerId: mgr2.id,
        requiredRole: "manager",
        requireEvidence: true,
        conditionType: "always",
      },
    ],
    reason: "Policy updated mid-flight",
  });
  const highInFlight = await call(
    base + `/document-approvals/${highCand1.id}/detail`,
    mgr2.token,
  );
  // Pinned policy preserves all 2 steps for highCand1!
  assert.equal(highInFlight.policy_revision, 1);
  assert.equal(highInFlight.steps.length, 2);

  // Overdue deadline & single-notification guarantee (no duplicates across inbox reloads or retries)
  const notifRow = await db.query(
    "SELECT id, event, delivered_at, due_at FROM document_review_notifications WHERE candidate_id = $1 ORDER BY id",
    [highCand1.id],
  );
  assert.equal(notifRow.rows.length, 1);
  assert.equal(notifRow.rows[0].event, "assigned");
  assert.equal(
    Date.parse(notifRow.rows[0].due_at) -
      Date.parse(notifRow.rows[0].delivered_at),
    60000,
  );
  const inboxBefore = await call(
    base + "/workflow-inbox?includeOverdue=true",
    mgr2.token,
  );
  const inboxAfterReload = await call(
    base + "/workflow-inbox?includeOverdue=true",
    mgr2.token,
  );
  assert.equal(
    inboxBefore.items.filter((n: any) => n.candidate_id === highCand1.id)
      .length,
    1,
  );
  assert.equal(
    inboxAfterReload.items.filter((n: any) => n.candidate_id === highCand1.id)
      .length,
    1,
  );
  await call(
    base + `/workflow-inbox/${notifRow.rows[0].id}/read`,
    mgr2.token,
    {},
  );

  // Return ('revise') highCand1 by mgr2
  await call(base + `/document-approvals/${highCand1.id}/review`, mgr2.token, {
    operation: randomUUID(),
    outcome: "revise",
    reason: "Clarify concrete curing hold points",
  });

  // Lower mgr2's delegated authority to INR 20,000 BEFORE resubmission, then approve fails at decision time (403)
  await call(base + "/document-approvals/authorities", owner.token, {
    operation: randomUUID(),
    memberId: mgr2.id,
    currency: "INR",
    maxAmount: "20000.00",
    active: true,
    expectedRevision: 1,
    reason: "Reduced manager authority to 20k",
  });
  // Configure Policy Rev 3 restoring 2-step chain with 60k step limit so policy allows submission, testing runtime actor authority limit
  const chainRev3 = await call(
    base + "/document-approvals/policies",
    owner.token,
    {
      operation: randomUUID(),
      audience: "project",
      expectedRevision: 2,
      workflowName: "Two-Stage Policy Rev 3",
      steps: [
        {
          stepLabel: "Technical Check",
          reviewerId: mgr2.id,
          requiredRole: "manager",
          maxAmount: "60000.00",
          currency: "INR",
          requireEvidence: true,
          conditionType: "always",
        },
        {
          stepLabel: "Owner Release",
          reviewerId: owner.id,
          requiredRole: "owner",
          requireEvidence: false,
          conditionType: "min_amount",
          conditionAmount: "40000.00",
          conditionCurrency: "INR",
        },
      ],
      reason: "Restore 2-step approval chain",
    },
  );

  const highCand2 = await call(base + "/document-approvals", mgr1.token, {
    operation: randomUUID(),
    name: "SPEC-HIGH-45K",
    audience: "project",
    classification: "work_instruction",
    folderId: wiFolder.id,
    amount: "45000.00",
    currency: "INR",
    expectedRevision: 0,
    expectedAttempt: 1,
    chain: chainRev3.id,
    note: "Attempt 2 after addressing comments",
    image: imgR2,
  });
  // Decision-time check blocks mgr2 while authority limit (20k) < 45k
  await call(
    base + `/document-approvals/${highCand2.id}/review`,
    mgr2.token,
    {
      operation: randomUUID(),
      outcome: "approve",
      reason: "Attempt approve over authority limit",
      image: imgR2,
    },
    403,
  );

  // Restore mgr2's delegated authority to INR 100,000 -> Step 1 succeeds -> Step 2 owner signs off -> Issued!
  await call(base + "/document-approvals/authorities", owner.token, {
    operation: randomUUID(),
    memberId: mgr2.id,
    currency: "INR",
    maxAmount: "100000.00",
    active: true,
    expectedRevision: 2,
    reason: "Restored manager authority to 100k",
  });
  await call(base + `/document-approvals/${highCand2.id}/review`, mgr2.token, {
    operation: randomUUID(),
    outcome: "approve",
    reason: "Technical check passed with restored authority",
    image: imgR2,
  });
  // Non-owner mgr1 cannot complete owner-required Step 2
  await call(
    base + `/document-approvals/${highCand2.id}/review`,
    mgr1.token,
    {
      operation: randomUUID(),
      outcome: "approve",
      reason: "Unauthorized non-owner step 2",
    },
    403,
  );
  await call(base + `/document-approvals/${highCand2.id}/review`, owner.token, {
    operation: randomUUID(),
    outcome: "approve",
    reason: "Owner final release",
  });
  const issuedFinal = await call(
    base + `/document-approvals/${highCand2.id}/detail`,
    mgr1.token,
  );
  assert.equal(issuedFinal.status, "approve");
  assert.equal(issuedFinal.revision, 1);
  assert.equal(issuedFinal.steps.length, 2);
  assert.ok(issuedFinal.steps[0].evidenceDigest);
  assert.equal(issuedFinal.steps[1].requiredRole, "owner");

  // Verify revocation blocks engineer repository access
  await call(base + "/members/" + eng.id + "/revoke", owner.token, {});
  await call(base + "/documents/repository", eng.token, undefined, 404);
}
