import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { Pool } from "pg";
import { imageFixture } from "./image.mjs";

type CallFn = (
  path: string,
  token: string,
  body?: unknown,
  status?: number,
) => Promise<any>;

type User = { id: string; token: string; email: string; name?: string };

export async function checkPhase6SchedulingLifecycle(
  call: CallFn,
  db: Pool,
  users: { owner: User; mgr1: User; eng: User; outsider: User },
  companyId: string,
) {
  const { owner, mgr1, eng, outsider } = users;
  const project = await call(
    "/v1/companies/" + companyId + "/projects",
    owner.token,
    { name: "Phase 6 CPM Dependencies & Recovery" },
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
  await inviteAndJoin(eng, "engineer");

  const loc = await call(base + "/dimensions/locations", owner.token, {
    name: "Tower Core",
  });
  const pkg = await call(base + "/dimensions/packages", owner.token, {
    name: "Substructure",
  });
  const taskMain = await call(base + "/tasks", owner.token, {
    name: "Raft Foundation Pour",
    location_id: loc.id,
    package_id: pkg.id,
    assignee: eng.id,
    planned: "100",
    unit: "m³",
    due: "2099-12-31",
  });

  // Outsider isolated project task/calendar lookup test
  const outsiderProject = await call(
    "/v1/companies/" +
      (await call("/v1/companies", outsider.token, { name: "Foreign Co" })).id +
      "/projects",
    outsider.token,
    { name: "Foreign Site" },
  );
  const outsiderLoc = await call(
    "/v1/projects/" + outsiderProject.id + "/dimensions/locations",
    outsider.token,
    { name: "Yard" },
  );
  const outsiderPkg = await call(
    "/v1/projects/" + outsiderProject.id + "/dimensions/packages",
    outsider.token,
    { name: "Works" },
  );
  const foreignInv = await call(
    "/v1/projects/" + outsiderProject.id + "/invitations",
    outsider.token,
    { email: eng.email, role: "engineer" },
  );
  await call("/v1/join", eng.token, { code: foreignInv.code });
  const foreignTask = await call(
    "/v1/projects/" + outsiderProject.id + "/tasks",
    outsider.token,
    {
      name: "Foreign Task",
      location_id: outsiderLoc.id,
      package_id: outsiderPkg.id,
      assignee: eng.id,
      planned: "10",
      unit: "m",
      due: "2099-12-31",
    },
  );
  await call(
    "/v1/projects/" + outsiderProject.id + "/members/" + eng.id + "/revoke",
    outsider.token,
    {},
  );

  // Calendar with holiday on 2027-03-15
  await call(base + "/calendars", owner.token, {
    operation: randomUUID(),
    expectedRevision: 0,
    code: "STD",
    name: "Standard Mon-Fri + Holiday",
    timeZone: "UTC",
    workingDays: [1, 2, 3, 4, 5],
    exceptions: [
      { date: "2027-03-15", working: false, reason: "Public holiday" },
    ],
    reason: "Base construction calendar with public holiday",
  });

  // Shared planning resource
  await call(base + "/activity-network/resources", owner.token, {
    operation: randomUUID(),
    expectedRevision: 0,
    code: "CREW-R1",
    kind: "crew",
    name: "Rebar & Concrete Crew",
    timeZone: "UTC",
    capacity: 2,
    effectiveFrom: "2027-03-01",
    reason: "Initial site gang availability",
  });

  // Build network with parallel paths, SS, FS+lag, FF, SF, holiday
  const saveAct = (body: Record<string, unknown>, status?: number) =>
    call(
      base + "/activity-network",
      owner.token,
      {
        operation: randomUUID(),
        expectedRevision: 0,
        calendar: "STD",
        calendarRevision: 1,
        earliestStart: "2027-03-12",
        reason: "Initial dependency schedule",
        ...body,
      },
      status,
    );

  // 1. EXCAV (2d): Mar 12, Mar 16 (skips Sat/Sun + Mon Mar 15 holiday)
  await saveAct({
    code: "EXCAV",
    name: "Excavation",
    task: null,
    duration: 2,
    predecessors: [],
    dependencyLinks: [],
  });
  // 2. REBAR (2d) SS +1 from EXCAV: Mar 16..Mar 17
  await saveAct({
    code: "REBAR",
    name: "Fix Rebar",
    task: null,
    duration: 2,
    predecessors: ["EXCAV"],
    dependencyLinks: [{ code: "EXCAV", type: "SS", lag: 1 }],
  });
  // 3. SHUTTER (1d) FS +1 from EXCAV: starts Mar 18 (1 working day after EXCAV Mar 16)
  await saveAct({
    code: "SHUTTER",
    name: "Formwork Shutter",
    task: null,
    duration: 1,
    predecessors: ["EXCAV"],
    dependencyLinks: [{ code: "EXCAV", type: "FS", lag: 1 }],
  });
  // 4. POUR (2d) linked to REBAR (FF +2 -> finishes >= REBAR finish + 2wd = Mar 19, starts Mar 18..Mar 19) & SHUTTER (FS +0)
  await saveAct({
    code: "POUR",
    name: "Pour Concrete",
    task: taskMain.id,
    duration: 2,
    predecessors: ["REBAR", "SHUTTER"],
    dependencyLinks: [
      { code: "REBAR", type: "FF", lag: 2 },
      { code: "SHUTTER", type: "FS", lag: 0 },
    ],
  });
  // 5. SIGN (1d) SF +3 from POUR (finishes >= POUR start Mar 18 + 3wd = Mar 23 -> Mar 23..23)
  await saveAct({
    code: "SIGN",
    name: "Quality Signoff",
    task: null,
    duration: 1,
    predecessors: ["POUR"],
    dependencyLinks: [{ code: "POUR", type: "SF", lag: 3 }],
  });

  // Exercise invalid inputs: missing predecessor, self-link, cycle, unauthorized cross-project task & outsider access
  await saveAct(
    {
      code: "BAD1",
      name: "Missing pred",
      task: null,
      duration: 1,
      predecessors: ["NO_SUCH"],
      dependencyLinks: [{ code: "NO_SUCH", type: "FS", lag: 0 }],
    },
    400,
  );
  await saveAct(
    {
      code: "SELF1",
      name: "Self link",
      task: null,
      duration: 1,
      predecessors: ["SELF1"],
      dependencyLinks: [{ code: "SELF1", type: "SS", lag: 0 }],
    },
    400,
  );
  await saveAct(
    {
      expectedRevision: 1,
      code: "EXCAV",
      name: "Cycle create",
      task: null,
      duration: 2,
      predecessors: ["SIGN"],
      dependencyLinks: [{ code: "SIGN", type: "FS", lag: 0 }],
    },
    400,
  );
  await call(
    base + "/activity-network",
    owner.token,
    {
      operation: randomUUID(),
      expectedRevision: 0,
      code: "CROSS",
      name: "Cross project task rejected",
      task: foreignTask.id,
      calendar: "STD",
      calendarRevision: 1,
      earliestStart: "2027-03-12",
      duration: 1,
      predecessors: [],
      reason: "Invalid cross-project ref",
    },
    400,
  );
  await call(base + "/activity-network", outsider.token, undefined, 404);

  // Verify hand-calculated dates & float
  const net = await call(base + "/activity-network", owner.token);
  assert.equal(net.finish, "2027-03-24");
  const portfolioRow = async () =>
    (await call(base + "/portfolio", owner.token)).find(
      (row: { id: string }) => row.id === project.id,
    );
  assert.equal((await portfolioRow()).forecast_finish, net.finish);
  const dateOf = (c: string) => net.dates.find((d: any) => d.code === c);
  assert.equal(dateOf("EXCAV").earlyStart, "2027-03-12");
  assert.equal(dateOf("EXCAV").earlyFinish, "2027-03-16");
  assert.equal(dateOf("REBAR").earlyStart, "2027-03-16");
  assert.equal(dateOf("REBAR").earlyFinish, "2027-03-17");
  assert.equal(dateOf("REBAR").float, 1);
  assert.equal(dateOf("SHUTTER").earlyStart, "2027-03-18");
  assert.equal(dateOf("SHUTTER").float, 0);
  assert.equal(dateOf("POUR").earlyStart, "2027-03-19");
  assert.equal(dateOf("POUR").earlyFinish, "2027-03-22");
  assert.equal(dateOf("SIGN").earlyStart, "2027-03-24");
  assert.equal(dateOf("SIGN").drivesFinish, true);

  // Reserve shared resource during POUR (Mar 19-22)
  const previewAlloc = await call(
    base + "/activity-network/resources/preview",
    owner.token,
    {
      expectedRevision: 0,
      reference: "ALLOC-POUR",
      resource: "CREW-R1",
      activity: "POUR",
      starts: "2027-03-19",
      ends: "2027-03-22",
      quantity: 1,
    },
  );
  await call(base + "/activity-network/resources/reserve", owner.token, {
    operation: randomUUID(),
    expectedRevision: 0,
    reference: "ALLOC-POUR",
    resource: "CREW-R1",
    activity: "POUR",
    starts: "2027-03-19",
    ends: "2027-03-22",
    quantity: 1,
    reason: "Assign crew to foundation pour",
    preview: previewAlloc.preview,
  });

  // Freeze Baseline V1 (owner submits -> mgr1 approves independently)
  const baseSub = await call(
    base + "/activity-network/baselines",
    owner.token,
    {
      operation: randomUUID(),
      name: "Baseline Rev 1",
      reason: "Approved CPM baseline with dependency logic",
      networkHash: net.networkHash,
    },
  );
  await call(base + "/activity-network/baselines/reviews", mgr1.token, {
    operation: randomUUID(),
    version: baseSub.version,
    decision: "approved",
    reason: "Reviewed all FS/SS/FF/SF links and float",
  });

  // Field engineer submits progress report on linked task & manager approves
  const today = new Date().toISOString().slice(0, 10);
  const rep = await call(base + "/reports", eng.token, {
    operation: randomUUID(),
    task_id: taskMain.id,
    work_date: today,
    quantity: "40",
    notes: "First lift raft concrete placed",
    photo: imageFixture("png", 64),
  });
  await call(base + "/reports/" + rep.id + "/review", mgr1.token, {
    decision: "approved",
    reason: "Verified batch ticket",
    version: 1,
  });
  const engProgress = await call(
    base + "/activity-network/field-progress",
    eng.token,
  );
  assert.equal(engProgress.tasks[0].activities[0].code, "POUR");
  assert.equal(engProgress.tasks[0].activities[0].start, "2027-03-19");

  // Trigger a 1-day delay on EXCAV (duration 2 -> 3): pushes finish forward and affects dates
  await call(base + "/activity-network", owner.token, {
    operation: randomUUID(),
    expectedRevision: 1,
    code: "EXCAV",
    name: "Excavation",
    task: null,
    calendar: "STD",
    calendarRevision: 1,
    earliestStart: "2027-03-12",
    duration: 3,
    predecessors: [],
    dependencyLinks: [],
    reason: "Dewatering delay extended excavation by 1 working day",
  });
  const delayedNet = await call(base + "/activity-network", owner.token);
  assert.equal(delayedNet.finish, "2027-03-25");
  const delayedPortfolio = await portfolioRow();
  assert.equal(delayedPortfolio.baseline_finish, net.finish);
  assert.equal(delayedPortfolio.forecast_finish, delayedNet.finish);
  assert.equal(delayedPortfolio.finish_variance_days, 1);
  assert.equal(delayedNet.finish > net.finish, true);

  // Record Delay event with evidence document
  const delayDoc = await call(base + "/documents", owner.token, {
    audience: "project",
    name: "Dewatering log",
    expectedRevision: 0,
    image: imageFixture("png", 64),
  });
  await call(base + "/activity-network/delays", owner.token, {
    operation: randomUUID(),
    reference: "DEL-01",
    expectedRevision: 0,
    baseline: baseSub.version,
    activity: "SIGN",
    networkHash: delayedNet.networkHash,
    started: today,
    observedThrough: today,
    status: "ongoing",
    cause: "Groundwater inflow delayed excavation",
    followUpOwner: "Site Manager",
    document: delayDoc.id,
    documentRevision: 1,
    reason: "Baseline finish impact logged",
  });

  // Run What-If Scenario reducing POUR duration from 2 to 1 & verify live DB dates stay untouched
  const scen = await call(base + "/activity-network/scenarios", owner.token, {
    operation: randomUUID(),
    name: "Accelerate POUR lift",
    reason: "Check finish recovery with second pump",
    networkHash: delayedNet.networkHash,
    changes: [{ code: "POUR", earliestStart: "2027-03-12", duration: 1 }],
  });
  const scenDetail = await call(
    base + "/activity-network/scenarios/" + scen.id,
    owner.token,
  );
  assert.equal(scenDetail.original_finish, delayedNet.finish);
  assert.equal(
    (await call(base + "/activity-network", owner.token)).networkHash,
    delayedNet.networkHash,
  );

  // Create Recovery Plan & independently approve it
  const plan = await call(
    base + "/activity-network/recovery-plans",
    owner.token,
    {
      operation: randomUUID(),
      delay: "DEL-01",
      revision: 1,
      scenario: scen.id,
      mitigation: "Deploy standby concrete pump and crew split",
      owner: "Construction Lead",
      target: delayedNet.finish,
    },
  );
  await call(base + "/activity-network/recovery-plans/reviews", mgr1.token, {
    operation: randomUUID(),
    plan: plan.id,
    decision: "approved",
    reason: "Mitigation verified against resource plan",
  });

  // Schedule exchange round-trip + unsupported input diagnostic check
  const exported = await call(base + "/activity-network/exchange", owner.token);
  const exportedPour = exported.activities.find((a: any) => a.code === "POUR");
  assert.equal(exportedPour.dependencyLinks.length, 2);
  await call(
    base + "/activity-network/exchange/inspect",
    owner.token,
    { format: "legacy.mpp", version: 1, activities: [] },
    400,
  );
  // Assert PostgreSQL immutability on activity_revisions dependency_links
  await assert.rejects(
    db.query(
      "UPDATE activity_revisions SET dependency_links='[]'::jsonb WHERE project_id=$1",
      [project.id],
    ),
  );
}
