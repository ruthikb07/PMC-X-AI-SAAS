import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { Pool } from "pg";
type Account = { id: string; token: string; email: string };
type Call = (
  path: string,
  token?: string,
  body?: unknown,
  expected?: number,
) => Promise<any>;
export async function checkMeetings(
  call: Call,
  db: Pool,
  company: string,
  owner: Account,
  field: Account,
  other: Account,
) {
  const create = () =>
    call("/v1/companies/" + company + "/projects", owner.token, {
      name: "Coordination " + randomUUID(),
    });
  const project = (await create()).id,
    base = "/v1/projects/" + project,
    url = base + "/meetings",
    otherProject = (await create()).id;
  const register = () => call(url, owner.token);
  const form = {
    operation: randomUUID(),
    title: "Crane and gate coordination",
    reference: "M-004",
    heldOn: "2027-04-15",
    minutes: "Reviewed south gate access and delivery slots.",
    decisions: ["Use the south entrance.", "Keep pedestrian route clear."],
    attendees: [owner.id, field.id],
    actions: [
      {
        description: "Mark the access route",
        owner: field.id,
        due: "2027-04-16",
      },
      { description: "Book the delivery", owner: owner.id, due: "2027-04-19" },
    ],
  };
  await call(url, field.token, undefined, 404);
  await call(url, owner.token, form, 403);
  assert.equal((await register()).meetings.length, 0);
  for (const u of [field, other]) {
    const invite = await call(base + "/invitations", owner.token, {
      email: u.email,
    });
    await call("/v1/join", u.token, { code: invite.code });
  }
  await call(url, field.token, form, 403);
  await call(
    url,
    owner.token,
    { ...form, actions: [{ ...form.actions[0], owner: randomUUID() }] },
    403,
  );
  await call(
    url,
    owner.token,
    { ...form, attendees: [field.id, field.id] },
    400,
  );
  await call(
    url,
    owner.token,
    { ...form, actions: [{ ...form.actions[0], due: "2027-04-14" }] },
    400,
  );
  assert.equal((await register()).meetings.length, 0);
  const meeting = await call(url, owner.token, form);
  assert.deepEqual(meeting, await call(url, owner.token, form));
  await call(url, owner.token, { ...form, minutes: "Changed" }, 409);
  await call(
    url,
    owner.token,
    { ...form, operation: randomUUID(), reference: "m-004" },
    409,
  );
  const issued = await call(url, field.token),
    action = issued.actions[0].id,
    events = url + "/actions/" + action + "/events";
  assert.equal(issued.members.length, 0);
  assert.equal(issued.attendees.length, 2);
  assert.deepEqual(issued.meetings[0].decisions, form.decisions);
  const report = {
    operation: randomUUID(),
    kind: "update",
    expectedRevision: 0,
    note: "Route marked on the slab.",
  };
  await call(
    "/v1/projects/" + otherProject + "/meetings/actions/" + action + "/events",
    owner.token,
    report,
    404,
  );
  await call(events, other.token, report, 403);
  const first = await Promise.all([
    call(events, field.token, report),
    call(events, field.token, report),
  ]);
  assert.deepEqual(first[0], first[1]);
  await call(events, field.token, { ...report, note: "Changed" }, 409);
  const done = {
    operation: randomUUID(),
    kind: "complete",
    expectedRevision: 1,
    note: "Route marking finished.",
  };
  const results = await Promise.allSettled([
    call(events, field.token, done),
    call(events, field.token, { ...done, operation: randomUUID() }),
  ]);
  assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
  const stale = results.find((result) => result.status === "rejected");
  assert.ok(stale?.status === "rejected");
  assert.equal(stale.reason.actual, 409);
  assert.equal((await register()).actions[0].closed, true);
  const reopen = {
    operation: randomUUID(),
    kind: "reopen",
    expectedRevision: 2,
    note: "New gate limits need marking.",
  };
  await call(events, field.token, reopen, 403);
  await call(events, owner.token, reopen);
  await call(base + "/members/" + field.id + "/revoke", owner.token, {});
  await call(url, field.token, undefined, 404);
  const move = {
    operation: randomUUID(),
    kind: "reassign",
    expectedRevision: 3,
    note: "Shift change",
    owner: other.id,
    due: "2027-04-21",
  };
  await call(events, owner.token, { ...move, owner: field.id }, 403);
  await call(events, owner.token, move);
  await call(events, other.token, {
    ...done,
    operation: randomUUID(),
    expectedRevision: 4,
  });
  const end = await register();
  assert.deepEqual(end.meetings, issued.meetings);
  assert.deepEqual(end.attendees, issued.attendees);
  assert.equal(end.actions[0].original_owner, field.id);
  assert.equal(end.actions[0].original_due, "2027-04-16");
  assert.equal(end.actions[0].owner, other.id);
  assert.equal(end.actions[0].due, "2027-04-21");
  assert.equal(end.actions[0].closed, true);
  assert.equal(end.actions[1].revision, 0);
  assert.deepEqual(
    end.events.map((e: any) => e.kind),
    ["update", "complete", "reopen", "reassign", "complete"],
  );
  await assert.rejects(
    db.query("UPDATE meeting_minutes SET minutes='Replacement' WHERE id=$1", [
      meeting.id,
    ]),
  );
  await assert.rejects(
    db.query("DELETE FROM meeting_actions WHERE id=$1", [action]),
  );
  await assert.rejects(
    db.query(
      "INSERT INTO meeting_attendees(project_id,meeting_id,member_id) VALUES($1,$2,$3)",
      [project, meeting.id, other.id],
    ),
  );
  const exported = await call(base + "/export", owner.token);
  assert.equal(exported.meeting_actions.length, 2);
  assert.equal(exported.meeting_action_events.length, 5);
  const none = await call(url, owner.token, {
    ...form,
    attendees: [owner.id],
    operation: randomUUID(),
    reference: "M-005",
    actions: [],
    decisions: [],
  });
  assert.ok(none.id);
}
