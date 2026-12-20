import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as sql from "../packages/sync/outbox.ts";
import {
  newObservation,
  inspectionPayload,
  staleObservation,
} from "../apps/mobile/inspection-draft.ts";
import type {
  InspectionRecord,
  InspectionRegister,
} from "../packages/contracts/inspections.ts";
import { randomUUID } from "node:crypto";
import { imageFixture } from "./image.mjs";
import { fieldDay } from "../packages/contracts/field-day.ts";

test("native API preserves HTTP status when an unavailable gateway returns plain text", async (t) => {
  const previous = process.env.EXPO_PUBLIC_API_ORIGIN;
  const priorWeb = process.env.EXPO_PUBLIC_WEB_ORIGIN;
  process.env.EXPO_PUBLIC_WEB_ORIGIN = process.env.EXPO_PUBLIC_API_ORIGIN =
    "https://field.cos-qa.in";
  try {
    const { api, serviceUnavailable } = await import("../apps/mobile/api.ts");
    let status = 503;
    t.mock.method(
      globalThis,
      "fetch",
      async () => new Response("Internal Server Error", { status }),
    );
    await assert.rejects(api("/v1/workspace", null), {
      message: serviceUnavailable,
      status,
    });
    status = 403;
    await assert.rejects(api("/v1/workspace", null), {
      message: "Access to this resource was denied.",
      status,
    });
  } finally {
    if (priorWeb === undefined) delete process.env.EXPO_PUBLIC_WEB_ORIGIN;
    else process.env.EXPO_PUBLIC_WEB_ORIGIN = priorWeb;
    if (previous === undefined) delete process.env.EXPO_PUBLIC_API_ORIGIN;
    else process.env.EXPO_PUBLIC_API_ORIGIN = previous;
  }
});
import { defectInput } from "../packages/contracts/defects.ts";
import { repairPayload } from "../apps/mobile/snag-repair.ts";
import {
  eligibleIncidentSources,
  fieldIncidentRegister,
  incidentPayload,
} from "../apps/mobile/incident-draft.ts";
import type { IncidentRegister } from "../packages/contracts/safety-incidents.ts";

test("native incident intake filters related hazards and keeps office-only data out of field storage", () => {
  const location = randomUUID(),
    pkg = randomUUID(),
    source = randomUUID();
  const draft = {
    reference: "NM-014",
    category: "near_miss" as const,
    operation: randomUUID(),
    location,
    package: pkg,
    observation: source,
    observedAt: "2025-11-20T09:00:00+05:30",
    account: "Gate moved",
    actualImpact: "No injury",
    immediateAction: "Reported",
  };
  const prior = {
    id: source,
    hazard: "Gate latch",
    location_id: location,
    package_id: pkg,
    observed_at: "2025-11-20T08:00:00+05:30",
    field_visible: true,
  };
  const privateSource = {
    ...prior,
    id: randomUUID(),
    hazard: "Restricted observation",
    field_visible: false,
  };
  const incident = {
    id: randomUUID(),
    reference: draft.reference,
    category: draft.category,
    account: draft.account,
    actual_impact: draft.actualImpact,
    immediate_action: draft.immediateAction,
    photo_hash: null,
    occurred_at: draft.observedAt,
    offset_minutes: 330,
    location: "Podium",
    work_package: "Concrete",
    reporter: "Engineer",
    investigator: null,
    due_on: null,
    status: "reported" as const,
    revision: 0,
    mine: false,
    own: true,
    can_review: false,
    observation_id: privateSource.id,
    related_hazard: privateSource.hazard,
  };
  const unseen = { ...incident, id: randomUUID(), own: false };
  const register: IncidentRegister = {
    manager: true,
    incidents: [incident, unseen],
    events: [],
    observations: [
      prior,
      privateSource,
      { ...prior, id: randomUUID(), observed_at: "2025-11-20T09:01:00+05:30" },
      { ...prior, id: randomUUID(), location_id: randomUUID() },
    ],
    locations: [],
    packages: [],
    members: [{ id: "office", name: "Manager" }],
    documents: [{ id: "memo", name: "Office memo", revision: 1 }],
  };
  const snapshot = fieldIncidentRegister(register);
  assert.deepEqual(snapshot.incidents, [
    { ...incident, observation_id: null, related_hazard: null },
  ]);
  assert.deepEqual(snapshot.members, []);
  assert.deepEqual(snapshot.documents, []);
  assert.deepEqual(
    eligibleIncidentSources(snapshot, draft).map((o) => o.id),
    [source],
  );
  assert.deepEqual(incidentPayload(draft, snapshot), draft);
  assert.throws(
    () =>
      incidentPayload({ ...draft, observation: privateSource.id }, snapshot),
    /available prior observation/,
  );
  assert.throws(
    () => incidentPayload(draft, snapshot, Date.parse(draft.observedAt) - 1),
    /future/,
  );
  assert.deepEqual(
    incidentPayload(
      { ...draft, observation: undefined, photo: imageFixture("png", 141) },
      snapshot,
    ).photo,
    imageFixture("png", 141),
  );
});
import {
  observedTime,
  safetyPayload,
  fieldSafetyRegister,
} from "../apps/mobile/safety-draft.ts";
import type { SafetyRegister } from "../packages/contracts/safety-observations.ts";

test("offline safety reporting preserves local observation time, optional evidence and restricted cache", () => {
  const instant = new Date("2026-11-19T18:45:00Z"),
    at = observedTime(instant, 330);
  assert.equal(at, "2026-11-20T00:15:00+05:30");
  assert.equal(observedTime(instant, -210), "2026-11-19T15:15:00-03:30");
  const draft = {
    operation: randomUUID(),
    location: randomUUID(),
    package: randomUUID(),
    hazard: "Open access gate",
    severity: "high" as const,
    immediateAction: "Reported to site manager",
    observedAt: at,
  };
  const db = new DatabaseSync(":memory:");
  try {
    db.exec(sql.schema);
    const key = "safety-observation:" + draft.operation,
      payload = safetyPayload(draft, instant.valueOf());
    assert.equal("photo" in payload, false);
    db.prepare(sql.saveDraft).run(
      "engineer",
      "site",
      key,
      JSON.stringify(payload),
    );
    db.prepare(sql.changeState).run(
      "queued",
      "",
      "engineer",
      "site",
      key,
      "draft",
    );
    db.prepare(sql.saveDraft).run(
      "engineer",
      "site",
      key,
      JSON.stringify({ ...draft, photo: imageFixture("png", 138) }),
    );
    const saved = db.prepare(sql.listDrafts).get("engineer");
    assert.deepEqual(JSON.parse(String(saved?.body)), payload);
    assert.throws(() => safetyPayload(draft, instant.valueOf() - 1), /future/);
    assert.throws(
      () =>
        safetyPayload({ ...draft, observedAt: "2026-11-20T00:15:00+14:01" }),
      /UTC offset/,
    );
  } finally {
    db.close();
  }
  const record = {
    id: "mine",
    mine: true,
    own: false,
    hazard: "Loose gate",
    severity: "high",
    immediate_action: "Reported",
    observed_at: at,
    observed_offset_minutes: 330,
    photo_hash: null,
    revision: 1,
    status: "assigned",
    due_on: null,
    can_review: false,
    location: "Podium",
    work_package: "Concrete",
    observer: "Engineer",
    owner: "Manager",
  } as const;
  const event = {
    observation_id: "mine",
    revision: 1,
    action: "assigned",
    note: "Inspect gate",
    recorded_at: at,
    due_on: null,
    author: "Lead",
    owner: "Manager",
    document_id: null,
    document_revision: null,
    document_name: null,
  } as const;
  const register: SafetyRegister = {
    manager: true,
    records: [
      record,
      { ...record, id: "reported", mine: false, own: true },
      { ...record, id: "other", mine: false },
    ],
    events: [event, { ...event, observation_id: "other" }],
    members: [{ id: "admin", name: "Manager" }],
    documents: [{ id: "memo", name: "Site memo", revision: 1 }],
    locations: [],
    packages: [],
  };
  const snapshot = fieldSafetyRegister(register);
  assert.deepEqual(
    snapshot.records.map((r) => r.id),
    ["mine", "reported"],
  );
  assert.deepEqual(snapshot.events, [event]);
  assert.deepEqual(snapshot.members, []);
  assert.deepEqual(snapshot.documents, []);
  assert.equal(snapshot.manager, false);
});

test("queued snag repairs keep the assigned item, original revision and exactly one evidence source", () => {
  const db = new DatabaseSync(":memory:");
  try {
    db.exec(sql.schema);
    const draft = {
      item: randomUUID(),
      operation: randomUUID(),
      expectedRevision: 2,
      reason: "Repaired edge",
      photo: imageFixture("png", 131),
      document: "",
      documentRevision: 0,
    };
    const key = "snag-repair:" + draft.item;
    db.prepare(sql.saveDraft).run("field", "site", key, JSON.stringify(draft));
    db.prepare(sql.changeState).run(
      "queued",
      "",
      "field",
      "site",
      key,
      "draft",
    );
    db.prepare(sql.saveDraft).run(
      "field",
      "site",
      key,
      JSON.stringify({ ...draft, expectedRevision: 7 }),
    );
    const queued = JSON.parse(
      String(db.prepare(sql.listDrafts).get("field")?.body),
    );
    assert.deepEqual(repairPayload(queued), {
      operation: draft.operation,
      expectedRevision: 2,
      reason: draft.reason,
      action: "repaired",
      photo: draft.photo,
    });
    const document = randomUUID();
    assert.throws(() =>
      repairPayload({ ...queued, document, documentRevision: 1 }),
    );
    assert.throws(() => repairPayload({ ...queued, photo: "" }));
    assert.deepEqual(
      repairPayload({ ...queued, photo: "", document, documentRevision: 3 }),
      {
        operation: draft.operation,
        expectedRevision: 2,
        reason: draft.reason,
        action: "repaired",
        document,
        documentRevision: 3,
      },
    );
  } finally {
    db.close();
  }
});

test("defect observations retain the device civil day and offset through queued delivery", () => {
  const now = new Date("2026-12-06T20:00:00Z");
  assert.equal(fieldDay(now, 330).day, "2026-12-07");
  assert.equal(
    fieldDay(new Date("2026-12-07T04:00:00Z"), -480).day,
    "2026-12-06",
  );
  const d = defectInput.parse({
    operation: randomUUID(),
    title: "Chipped edge",
    description: "Panel corner",
    severity: "major",
    location: randomUUID(),
    package: randomUUID(),
    ...fieldDay(now, 330),
    photo: imageFixture("png", 126),
  });
  const db = new DatabaseSync(":memory:");
  try {
    db.exec(sql.schema);
    const key = "defect:" + d.operation;
    db.prepare(sql.saveDraft).run("field", "site", key, JSON.stringify(d));
    db.prepare(sql.changeState).run(
      "queued",
      "",
      "field",
      "site",
      key,
      "draft",
    );
    db.prepare(sql.saveDraft).run(
      "field",
      "site",
      key,
      JSON.stringify({ ...d, offsetMinutes: -480 }),
    );
    const saved = db.prepare(sql.listDrafts).get("field")!;
    assert.deepEqual(JSON.parse(String(saved.body)), d);
    assert.equal(saved.state, "queued");
  } finally {
    db.close();
  }
});

test("native inspections freeze original questions offline and distinguish stale drafts from returned-work follow-ups", () => {
  const db = new DatabaseSync(":memory:");
  try {
    db.exec(sql.schema);
    const t = {
      code: "EDGE",
      name: "Edge checklist",
      revision: 1,
      items: ["Edge finish"],
    };
    const d = newObservation(t, randomUUID(), "2026-11-20");
    d.package = randomUUID();
    d.area = "Pier 4";
    d.photo = imageFixture("png", 117);
    assert.throws(() => inspectionPayload(d));
    d.answers = [{ outcome: "fail", note: "" }];
    assert.throws(() => inspectionPayload(d));
    d.answers = [{ outcome: "fail", note: "Spall" }];
    const key = "inspection:" + d.operation;
    db.prepare(sql.saveDraft).run("field", "site", key, JSON.stringify(d));
    db.prepare(sql.changeState).run(
      "queued",
      "",
      "field",
      "site",
      key,
      "draft",
    );
    db.prepare(sql.saveDraft).run("field", "site", key, "changed");
    const persisted = JSON.parse(
      String(db.prepare(sql.listDrafts).get("field")?.body),
    );
    assert.deepEqual(inspectionPayload(persisted), {
      operation: d.operation,
      code: t.code,
      templateRevision: 1,
      package: d.package,
      day: d.day,
      area: d.area,
      answers: d.answers,
      photo: d.photo,
      previous: null,
    });
    const r: InspectionRegister = {
      templates: [{ ...t, revision: 2, items: ["Edge finish", "Joint mark"] }],
      records: [],
      packages: [],
      manager: false,
    };
    assert.equal(staleObservation(d, r), true);
    const appointment = {
      id: randomUUID(),
      reference: "FI-01",
      area: d.area,
      instruction: "Inspect finish",
      due_on: d.day,
      code: t.code,
      template_revision: 1,
      template_name: t.name,
      items: t.items,
      package_id: d.package,
      work_package: "Concrete",
      inspector: "field",
      inspector_name: "Observer",
      assigned_to_me: true,
      issuer: "Manager",
      issued_at: "2026-11-18T08:00:00Z",
      cancellation: null,
      cancelled_at: null,
      inspection_id: null,
      work_date: null,
      review_reason: null,
      status: "scheduled" as const,
    };
    const appointed = { ...d, finalAppointment: appointment.id };
    assert.equal(staleObservation(appointed, r), true);
    r.appointments = [appointment];
    assert.equal(staleObservation(appointed, r), false);
    assert.equal(inspectionPayload(appointed).finalAppointment, appointment.id);
    assert.equal(inspectionPayload(appointed).templateRevision, 1);
    assert.equal(
      staleObservation({ ...appointed, area: "Different pier" }, r),
      true,
    );
    r.appointments = [{ ...appointment, assigned_to_me: false }];
    assert.equal(staleObservation(appointed, r), true);
    r.appointments = [{ ...appointment, status: "cancelled" }];
    assert.equal(staleObservation(appointed, r), true);
    const source: InspectionRecord = {
      id: randomUUID(),
      code: t.code,
      name: t.name,
      items: t.items,
      template_revision: 1,
      package_id: d.package,
      work_package: "Concrete",
      area: d.area,
      work_date: d.day,
      outcomes: ["fail"],
      notes: ["Spall"],
      author: "Observer",
      own: true,
      photo_hash: "",
      follow_up: null,
      previous_id: null,
      decision: "returned",
      reason: "Repair",
      reviewer: "Manager",
    };
    r.records.push(source);
    const follow = newObservation(t, randomUUID(), "2026-11-21", source);
    assert.deepEqual(
      [follow.area, follow.package, follow.photo, follow.answers[0].outcome],
      [d.area, d.package, "", ""],
    );
    assert.equal(staleObservation(follow, r), false);
    source.follow_up = randomUUID();
    assert.equal(staleObservation(follow, r), true);
  } finally {
    db.close();
  }
});
test("Android worker reads only this owner's queued submissions in stable project and task order", () => {
  const db = new DatabaseSync(":memory:");
  try {
    db.exec(sql.schema);
    const save = db.prepare(sql.saveDraft);
    const queue = db.prepare(sql.changeState);
    for (const [owner, project, task, state] of [
      ["alice", "north", "floor", "draft"],
      ["alice", "south", "bay", "queued"],
      ["alice", "north", "pier", "queued"],
      ["bob", "north", "stair", "queued"],
      ["alice", "north", "wall", "queued"],
      ["alice", "south", "beam", "conflict"],
    ]) {
      save.run(owner, project, task, "{}");
      queue.run(state, "", owner, project, task, "draft");
    }
    const next = db.prepare(sql.nextQueued);
    assert.equal(next.get("alice", "", "")?.task, "pier");
    assert.equal(next.get("alice", "north", "pier")?.task, "wall");
    assert.equal(next.get("alice", "north", "wall")?.task, "bay");
    assert.equal(next.get("alice", "south", "bay"), undefined);
  } finally {
    db.close();
  }
});

test("on-disk SQLite queue preserves an interrupted report and freezes its payload until reviewed", async () => {
  const dir = await mkdtemp(join(tmpdir(), "construction-os-outbox-"));
  const file = join(dir, "test.db");
  let db = new DatabaseSync(file);
  try {
    db.exec(sql.schema);
    const body = JSON.stringify({
      operation: "stable-operation",
      notes: "First bay",
      photo: "fixture",
    });
    db.prepare(sql.saveDraft).run("alice", "site", "task", body);
    db.close();
    db = new DatabaseSync(file);
    assert.equal(db.prepare(sql.listDrafts).all("alice")[0].body, body);
    assert.equal(db.prepare(sql.listDrafts).all("bob").length, 0);
    db.prepare(sql.changeState).run(
      "queued",
      "",
      "alice",
      "site",
      "task",
      "draft",
    );
    db.prepare(sql.saveDraft).run("alice", "site", "task", "changed");
    db.close();
    db = new DatabaseSync(file);
    assert.equal(db.prepare(sql.listDrafts).all("alice")[0].body, body);
    db.prepare(sql.changeState).run(
      "conflict",
      "Review newer version",
      "alice",
      "site",
      "task",
      "queued",
    );
    db.prepare(sql.acknowledge).run("alice", "site", "task", body);
    assert.equal(db.prepare(sql.listDrafts).all("alice")[0].state, "conflict");
    db.prepare(sql.changeState).run(
      "draft",
      "",
      "alice",
      "site",
      "task",
      "conflict",
    );
    db.prepare(sql.saveDraft).run("alice", "site", "task", "reconciled");
    db.prepare(sql.changeState).run(
      "queued",
      "",
      "alice",
      "site",
      "task",
      "draft",
    );
    assert.equal(
      db.prepare(sql.acknowledge).run("alice", "site", "task", body).changes,
      0,
    );
    assert.equal(
      db
        .prepare(sql.rejectQueued)
        .run("Returned", "alice", "site", "task", body).changes,
      0,
    );
    const current = db.prepare(sql.listDrafts).get("alice");
    assert.equal(current?.state, "queued");
    assert.equal(current?.body, "reconciled");
    db.prepare(sql.acknowledge).run("alice", "site", "task", "reconciled");
    assert.equal(db.prepare(sql.listDrafts).all("alice").length, 0);
  } finally {
    db.close();
    await rm(dir, { recursive: true, force: true });
  }
});

test("discarding a reviewed draft cannot delete a later autosave with the same operation", () => {
  const db = new DatabaseSync(":memory:");
  try {
    db.exec(sql.schema);
    const key = ["engineer", "west", "attendance:2026-12-06:W-17"] as const;
    const reviewed = { operation: "first", minutes: 455 };
    const updated = JSON.stringify({ ...reviewed, minutes: 456 });
    const save = db.prepare(sql.saveDraft);
    save.run(...key, JSON.stringify(reviewed));
    save.run(...key, updated);
    const discard = db.prepare(sql.discardReviewedEdit);
    assert.equal(
      discard.run(...key, reviewed.operation, "draft", JSON.stringify(reviewed))
        .changes,
      0,
    );
    assert.equal(db.prepare(sql.listDrafts).get(key[0])?.body, updated);
    assert.equal(
      discard.run(...key, reviewed.operation, "draft", updated).changes,
      1,
    );
  } finally {
    db.close();
  }
});

test("crew-day conflicts survive acknowledgment and project cache removal respects the account and project boundary", () => {
  const db = new DatabaseSync(":memory:");
  try {
    db.exec(sql.schema);
    const put = db.prepare(sql.saveDraft),
      change = db.prepare(sql.changeState),
      drop = db.prepare(sql.discardReviewedEdit);
    const task = "attendance:2026-12-06:W-17";
    const body = JSON.stringify({
      operation: "first",
      worker: "W-17",
      day: "2026-12-06",
      minutes: 455,
    });
    put.run("engineer", "west", task, body);
    change.run("queued", "", "engineer", "west", task, "draft");
    drop.run("engineer", "west", task, "first", "conflict", body);
    assert.equal(db.prepare(sql.listDrafts).get("engineer")?.state, "queued");
    change.run(
      "conflict",
      "manager corrected day",
      "engineer",
      "west",
      task,
      "queued",
    );
    db.prepare(sql.acknowledge).run("engineer", "west", task, body);
    drop.run("engineer", "west", task, "stale-operation", "conflict", body);
    assert.equal(db.prepare(sql.listDrafts).get("engineer")?.body, body);
    drop.run("engineer", "west", task, "first", "conflict", body);
    assert.equal(db.prepare(sql.listDrafts).all("engineer").length, 0);
    put.run("engineer", "west", task, body);
    drop.run("engineer", "west", task, "first", "conflict", body);
    assert.equal(db.prepare(sql.listDrafts).get("engineer")?.state, "draft");
    drop.run("engineer", "west", task, "first", "draft", body);
    assert.equal(db.prepare(sql.listDrafts).all("engineer").length, 0);
    for (const owner of ["engineer", "manager"]) {
      for (const key of [
        "west",
        "west:attendance:2026-12-05",
        "west:attendance:2026-12-06",
        "west:receiving",
        "western:attendance:2026-12-06",
        "workspace",
      ]) {
        db.prepare("INSERT INTO snapshots VALUES (?,?,?)").run(
          owner,
          key,
          "{}",
        );
      }
    }
    db.prepare(sql.purgeProjectSnapshots).run("engineer", "west", "west:");
    assert.deepEqual(
      db
        .prepare(
          "SELECT key FROM snapshots WHERE owner='engineer' ORDER BY key",
        )
        .all()
        .map((r) => r.key),
      ["western:attendance:2026-12-06", "workspace"],
    );
    assert.equal(
      db.prepare("SELECT count(*) n FROM snapshots WHERE owner='manager'").get()
        ?.n,
      6,
    );
  } finally {
    db.close();
  }
});

test("mobile Option D release icons, splash, AAB config and WCAG contrast meet release gates", async () => {
  const appJson = JSON.parse(
    await readFile(join(process.cwd(), "apps/mobile/app.json"), "utf8"),
  );
  const easJson = JSON.parse(
    await readFile(join(process.cwd(), "apps/mobile/eas.json"), "utf8"),
  );
  assert.equal(appJson.expo.icon, "./assets/icon.png");
  assert.equal(appJson.expo.splash.image, "./assets/splash-icon.png");
  assert.equal(
    appJson.expo.android.adaptiveIcon.foregroundImage,
    "./assets/adaptive-icon.png",
  );
  assert.equal(appJson.expo.android.versionCode, 1);
  assert.equal(appJson.expo.ios.buildNumber, "1");
  assert.equal(easJson.build.production.android.buildType, "app-bundle");

  const expectedSizes = new Map([
    ["icon.png", 1024],
    ["adaptive-icon.png", 1024],
    ["splash-icon.png", 1024],
    ["favicon.png", 48],
  ]);
  for (const [file, dim] of expectedSizes) {
    const buf = await readFile(join(process.cwd(), "apps/mobile/assets", file));
    assert.deepEqual(
      [...buf.subarray(0, 8)],
      [137, 80, 78, 71, 13, 10, 26, 10],
      `Expected PNG signature for ${file}`,
    );
    assert.equal(buf.readUInt32BE(16), dim);
    assert.equal(buf.readUInt32BE(20), dim);
  }
});

test("A stalled device connection releases queued delivery on timeout, including a stalled response body", async (t) => {
  const { api } = await import("../apps/mobile/api.ts");
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let body = false;
  t.mock.method(globalThis, "fetch", (_path: unknown, options: RequestInit) => {
    const hang = () =>
      new Promise((_resolve, reject) =>
        options.signal?.addEventListener("abort", () =>
          reject(Error("aborted")),
        ),
      );
    return body
      ? Promise.resolve({ ok: true, status: 201, json: hang })
      : hang();
  });
  for (body of [false, true]) {
    const result = api("/v1/workspace", null);
    await Promise.resolve();
    await Promise.resolve();
    t.mock.timers.tick(31000);
    await assert.rejects(
      Promise.race([
        result,
        new Promise((_, reject) =>
          setImmediate(() =>
            reject(Error("Connection still pending after 31 seconds")),
          ),
        ),
      ]),
      { code: "NETWORK_UNAVAILABLE" },
    );
  }
});

test("site drafts survive reopen and transition once from the exact user's copy", async () => {
  const dir = await mkdtemp(join(tmpdir(), "site-draft-"));
  const path = join(dir, "test.db");
  let db = new DatabaseSync(path);
  try {
    db.exec(sql.schema);
    const key = "site:issues:id",
      body = '{"operation":"id","code":""}',
      updated = '{"operation":"next","code":"ABC"}';
    db.prepare(sql.saveDraft).run("owner", "project", key, body);
    db.close();
    db = new DatabaseSync(path);
    assert.equal(db.prepare(sql.listDrafts).all("owner").length, 1);
    assert.equal(db.prepare(sql.listDrafts).all("another").length, 0);
    assert.equal(db.prepare(sql.nextQueued).get("owner", "", ""), undefined);
    const change = db.prepare(sql.replaceSiteEntry);
    const write = (
      owner = "owner",
      project = "project",
      kind = "issues",
      expected = body,
      prior = "draft",
      state = "queued",
    ) =>
      change.run(
        "site:issues:next",
        updated,
        state,
        owner,
        project,
        key,
        expected,
        prior,
        "site:" + kind + ":%",
      );
    for (const args of [
      ["other"],
      ["owner", "else"],
      ["owner", "project", "work-logs"],
      ["owner", "project", "issues", "stale"],
      ["owner", "project", "issues", body, "conflict"],
      ["owner", "project", "issues", body, "draft", "conflict"],
    ])
      assert.equal(write(...args).changes, 0);
    assert.equal(
      write("owner", "project", "issues", body, "draft", "draft").changes,
      1,
    );
    assert.equal(write().changes, 0);
    const queue = () =>
      change.run(
        "site:issues:final",
        updated,
        "queued",
        "owner",
        "project",
        "site:issues:next",
        updated,
        "draft",
        "site:issues:%",
      );
    assert.equal(queue().changes, 1);
    assert.equal(queue().changes, 0);
    assert.equal(
      db.prepare(sql.nextQueued).get("owner", "", "")?.body,
      updated,
    );
    const del = db.prepare(sql.deleteSiteDraft);
    assert.equal(
      del.run("owner", "project", "site:issues:final", updated).changes,
      0,
    );
    db.prepare(sql.saveDraft).run("owner", "project", key, body);
    assert.equal(del.run("owner", "project", key, "stale").changes, 0);
    assert.equal(del.run("owner", "project", key, body).changes, 1);
    assert.equal(db.prepare(sql.listDrafts).all("owner").length, 1);
  } finally {
    db.close();
    await rm(dir, { recursive: true, force: true });
  }
});

test("reopening a rejected draft never replaces a changed entry or another project", () => {
  const db = new DatabaseSync(":memory:");
  try {
    db.exec(sql.schema);
    const body = JSON.stringify({
      operation: "first",
      photo: "immutable",
      quantity: "2.250",
    });
    for (const project of ["east", "west"]) {
      db.prepare(sql.saveDraft).run("user", project, "task", body);
      db.prepare(sql.changeState).run(
        "conflict",
        "Denied",
        "user",
        project,
        "task",
        "draft",
      );
    }
    const reopen = db.prepare(sql.reopenConflict);
    const revised = JSON.stringify({
      ...JSON.parse(body),
      operation: "second",
    });
    const apply = (old: string) =>
      reopen.run(revised, "user", "east", "task", old).changes;
    assert.equal(apply("different"), 0);
    assert.equal(apply(body), 1);
    assert.equal(apply(body), 0);
    assert.equal(apply(revised), 0);
    const rows = db.prepare(sql.listDrafts).all("user");
    assert.deepEqual(
      rows.map((r) => [r.project, r.state, r.body, r.message]),
      [
        ["east", "draft", revised, ""],
        ["west", "conflict", body, "Denied"],
      ],
    );
    db.prepare(sql.changeState).run(
      "queued",
      "",
      "user",
      "east",
      "task",
      "draft",
    );
    assert.equal(apply(revised), 0);
  } finally {
    db.close();
  }
});

test("queuing a site photo only changes the exact active draft once", () => {
  const db = new DatabaseSync(":memory:");
  try {
    db.exec(sql.schema);
    db.prepare(sql.saveDraft).run("a", "p", "t", "new");
    const submit = db.prepare(sql.queueReport);
    for (const key of [
      ["b", "p", "t", "new"],
      ["a", "q", "t", "new"],
      ["a", "p", "x", "new"],
      ["a", "p", "t", "old"],
    ])
      assert.equal(submit.run(...key).changes, 0);
    assert.equal(submit.run("a", "p", "t", "new").changes, 1);
    assert.equal(submit.run("a", "p", "t", "new").changes, 0);
    assert.equal(db.prepare(sql.listDrafts).get("a")?.body, "new");
  } finally {
    db.close();
  }
});
