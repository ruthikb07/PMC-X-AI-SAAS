import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { Pool } from "pg";
import { imageFixture } from "./image.mjs";

type Account = { id: string; token: string; email: string };
type Call = (
  path: string,
  token?: string,
  body?: unknown,
  expected?: number,
) => Promise<any>;
export async function checkInformationRequests(
  call: Call,
  db: Pool,
  company: string,
  owner: Account,
  field: Account,
  other: Account,
) {
  const project = (
    await call("/v1/companies/" + company + "/projects", owner.token, {
      name: "Clarification register",
    })
  ).id;
  const base = "/v1/projects/" + project,
    url = base + "/rfis";
  for (const u of [field, other]) {
    await call(url, u.token, undefined, 404);
    const { code } = await call(base + "/invitations", owner.token, {
      email: u.email,
    });
    await call("/v1/join", u.token, { code });
  }
  const location = (
    await call(base + "/dimensions/locations", owner.token, {
      name: "North pier",
    })
  ).id;
  const workPackage = (
    await call(base + "/dimensions/packages", owner.token, {
      name: "Soffit works",
    })
  ).id;
  const drawing = {
    name: "Issued section",
    image: imageFixture("png", 152),
    expectedRevision: 0,
  };
  const doc = await call(base + "/documents", owner.token, drawing);
  const source = { document: doc.id, revision: 1 };
  const form = {
    operation: randomUUID(),
    reference: "RFI-07",
    subject: "Clarify the detail reference",
    question: "Which issued revision covers the north pier?",
    location,
    package: workPackage,
    respondent: owner.id,
    responseDue: "2027-03-04",
    source,
    costImpact: "unknown",
    scheduleImpact: "possible",
  };
  const created = await call(url, field.token, form);
  assert.deepEqual(await call(url, field.token, form), created);
  await call(url, field.token, { ...form, question: "Changed original" }, 409);
  await call(
    url,
    field.token,
    { ...form, operation: randomUUID(), reference: "rfi-07" },
    409,
  );
  await call(
    url,
    field.token,
    {
      ...form,
      operation: randomUUID(),
      reference: "RFI-scope",
      location: randomUUID(),
    },
    400,
  );
  const event = url + "/" + created.id + "/events";
  assert.equal((await call(url, other.token)).records.length, 0);
  const assign = {
    operation: randomUUID(),
    action: "reassigned",
    respondent: other.id,
    responseDue: "2027-03-05",
    expectedRevision: 0,
    reason: "Detail issued by appointed coordinator",
  };
  await call(event, other.token, assign, 404);
  await call(event, field.token, assign, 403);
  await call(event, owner.token, assign);
  const answer = {
    operation: randomUUID(),
    expectedRevision: 1,
    action: "answered",
    answer: "Use the north elevation detail",
    evidence: { ...source },
  };
  const newest = await call(base + "/documents", owner.token, {
    ...drawing,
    expectedRevision: 1,
    image: imageFixture("png", 153),
  });
  await call(event, owner.token, answer, 403);
  await call(event, other.token, answer, 409);
  answer.evidence.revision = newest.revision;
  const same = await Promise.all(
    [0, 1].map(() => call(event, other.token, answer)),
  );
  assert.deepEqual(same[0], same[1]);
  let register = await call(url, field.token);
  assert.equal(register.records[0].document_revision, 1);
  assert.equal(register.events[1].document_revision, 2);
  assert.equal(register.records[0].can_review, true);
  await call(
    event,
    other.token,
    {
      action: "closed",
      expectedRevision: 2,
      operation: randomUUID(),
      reason: "self",
    },
    403,
  );
  const returned = {
    operation: randomUUID(),
    action: "returned",
    expectedRevision: 2,
    reason: "Identify the section on the issued sheet",
  };
  await call(event, field.token, returned);
  await call(event, field.token, { ...returned, operation: randomUUID() }, 409);
  const refined = {
    ...answer,
    operation: randomUUID(),
    expectedRevision: 3,
    answer: "Use section four in revision two",
  };
  await call(event, other.token, refined);
  const close = {
    operation: randomUUID(),
    action: "closed",
    expectedRevision: 4,
    reason: "Section and revision confirmed",
  };
  await call(event, field.token, close);
  await call(event, field.token, close);
  await call(
    event,
    owner.token,
    { ...assign, expectedRevision: 5, operation: randomUUID() },
    409,
  );
  register = await call(url, owner.token);
  assert.equal(register.records[0].status, "closed");
  assert.deepEqual(
    register.events.map((e: { action: string }) => e.action),
    ["reassigned", "answered", "returned", "answered", "closed"],
  );
  assert.equal(register.records[0].cost_impact, "unknown");
  assert.equal(register.records[0].schedule_impact, "possible");
  await assert.rejects(
    db.query("DELETE FROM information_requests WHERE id=$1", [created.id]),
  );
  await assert.rejects(
    db.query(
      "UPDATE information_request_events SET note='overwrite' WHERE request_id=$1",
      [created.id],
    ),
  );
  const exported = await call(base + "/export", owner.token);
  assert.equal(exported.information_requests.length, 1);
  assert.equal(exported.information_request_events.length, 5);
  await call(base + "/members/" + field.id + "/revoke", owner.token, {});
  await call(url, field.token, undefined, 404);
}
