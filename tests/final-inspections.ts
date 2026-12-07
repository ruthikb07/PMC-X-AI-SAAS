import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { Pool } from "pg";
import { imageFixture } from "./image.mjs";
type Account = { id: string; email: string; token: string };
type Call = (
  path: string,
  token?: string,
  body?: unknown,
  expected?: number,
) => Promise<any>;

export async function checkFinalInspections(
  call: Call,
  db: Pool,
  company: string,
  owner: Account,
  field: Account,
  other: Account,
) {
  const { id: p } = await call(
    "/v1/companies/" + company + "/projects",
    owner.token,
    { name: "Final walkdown" },
  );
  const base = "/v1/projects/" + p,
    url = base + "/final-inspections",
    inspect = base + "/inspections";
  const invite = async (a: Account) => {
    const grant = await call(base + "/invitations", owner.token, {
      email: a.email,
    });
    await call("/v1/join", a.token, { code: grant.code });
  };
  await invite(field);
  const { id: pkg } = await call(base + "/dimensions/packages", owner.token, {
    name: "Pump installation",
  });
  const issue = {
    code: "PUMP",
    name: "Commissioning checks",
    items: ["Label", "Rotation"],
    expectedRevision: 0,
    operation: randomUUID(),
  };
  await call(inspect + "/templates", owner.token, issue);
  const plan = {
    reference: "FI-01",
    code: "PUMP",
    revision: 1,
    package: pkg,
    area: "Pump bay 2",
    inspector: field.id,
    due: "2027-03-06",
    instruction: "Check installed pump ID and rotation",
    operation: randomUUID(),
  };
  await call(url, field.token, plan, 403);
  await call(url, other.token, undefined, 404);
  await call(url, owner.token, { ...plan, inspector: other.id }, 400);
  const booked = await call(url, owner.token, plan);
  assert.deepEqual(await call(url, owner.token, plan), booked);
  await invite(other);
  assert.deepEqual(await call(url, other.token), []);
  const cancel = { reason: "Area inaccessible", operation: randomUUID() };
  const unused = await call(url, owner.token, {
    ...plan,
    reference: "FI-02",
    operation: randomUUID(),
  });
  const discard = url + "/" + unused.id + "/cancel";
  await call(discard, field.token, cancel, 403);
  const withdrawn = await call(discard, owner.token, cancel);
  assert.deepEqual(await call(discard, owner.token, cancel), withdrawn);
  const observe = {
    code: "PUMP",
    templateRevision: 1,
    package: pkg,
    area: plan.area,
    day: "2026-12-07",
    answers: [
      { outcome: "pass", note: "Installed ID P-02" },
      { outcome: "fail", note: "Rotation arrow obscured" },
    ],
    finalAppointment: booked.id,
    photo: imageFixture("png", 154),
    operation: randomUUID(),
  };
  await call(
    inspect,
    field.token,
    { ...observe, finalAppointment: unused.id },
    409,
  );
  await call(inspect, other.token, observe, 409);
  await call(inspect, field.token, { ...observe, area: "Other bay" }, 409);
  await call(inspect + "/templates", owner.token, {
    ...issue,
    items: ["New edition checks"],
    expectedRevision: 1,
    operation: randomUUID(),
  });
  await call(
    url,
    owner.token,
    { ...plan, reference: "FI-03", operation: randomUUID() },
    409,
  );
  const { finalAppointment, ...ordinary } = observe;
  await call(inspect, field.token, ordinary, 409);
  const fieldRecord = await call(inspect, field.token, observe);
  assert.deepEqual(await call(inspect, field.token, observe), fieldRecord);
  await call(
    url + "/" + booked.id + "/cancel",
    owner.token,
    { ...cancel, operation: randomUUID() },
    409,
  );
  const status = async () =>
    (await call(url, owner.token)).find((a: any) => a.id === booked.id);
  assert.equal((await status()).status, "awaiting_review");
  await call(
    inspect + "/" + fieldRecord.id + "/review",
    owner.token,
    { decision: "recorded", reason: "Unable" },
    400,
  );
  await call(inspect + "/" + fieldRecord.id + "/review", owner.token, {
    decision: "returned",
    reason: "Mark rotation and reinspect",
  });
  assert.equal((await status()).status, "returned");
  const follow = {
    ...ordinary,
    answers: [
      { outcome: "pass", note: "P-02" },
      { outcome: "pass", note: "Arrow verified" },
    ],
    previous: fieldRecord.id,
    operation: randomUUID(),
  };
  await call(
    inspect,
    field.token,
    { ...follow, finalAppointment: unused.id },
    409,
  );
  const corrected = await call(inspect, field.token, follow);
  await call(inspect + "/" + corrected.id + "/review", owner.token, {
    decision: "recorded",
    reason: "Original scope reviewed",
  });
  const final = await status();
  assert.equal(final.status, "recorded");
  assert.equal(final.inspection_id, corrected.id);
  assert.equal(final.template_revision, 1);
  const visible = await call(inspect, field.token);
  assert.equal(visible.appointments.length, 2);
  assert.equal(
    visible.records.filter((r: any) => r.final_appointment_id === booked.id)
      .length,
    2,
  );
  const exported = await call(base + "/export", owner.token);
  assert.equal(exported.final_inspection_appointments.length, 2);
  assert.equal(
    exported.quality_inspections.filter(
      (r: any) => r.final_appointment_id === booked.id,
    ).length,
    2,
  );
  await assert.rejects(
    db.query("DELETE FROM final_inspection_cancellations WHERE project_id=$1", [
      p,
    ]),
  );
  await call(base + "/members/" + field.id + "/revoke", owner.token, {});
  await call(url, field.token, undefined, 404);
}
