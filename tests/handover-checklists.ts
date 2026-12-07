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
export async function checkCloseout(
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
    { name: "Checklist acceptance" },
  );
  const base = "/v1/projects/" + p,
    url = base + "/handover-checklists";
  const grant = await call(base + "/invitations", owner.token, {
    email: field.email,
  });
  await call("/v1/join", field.token, { code: grant.code });
  const { id: pkg } = await call(base + "/dimensions/packages", owner.token, {
    name: "Plant room",
  });
  const issue = {
    reference: "CL-01",
    title: "Chiller installation",
    package: pkg,
    due: "2027-03-29",
    items: ["Operating manual", "Controls test"],
    operation: randomUUID(),
  };
  await call(url, field.token, issue, 403);
  await call(url, other.token, undefined, 404);
  await call(
    url,
    owner.token,
    { ...issue, items: ["Manual", " MANUAL "] },
    400,
  );
  const list = await call(url, owner.token, issue),
    items = url + "/" + list.id + "/items",
    close = url + "/" + list.id + "/close";
  assert.deepEqual(await call(url, owner.token, issue), list);
  const closure = {
    reason: "Both checks independently verified",
    operation: randomUUID(),
  };
  await call(close, owner.token, closure, 409);
  const doc = async (n: number, who = "project") =>
    call(base + "/documents", owner.token, {
      name: "Plant evidence",
      image: imageFixture("png", 150 + n),
      expectedRevision: n - 1,
      audience: who,
    });
  const first = await doc(1),
    secret = await doc(1, "procurement");
  const submit = {
    item: 1,
    expectedRevision: 0,
    action: "submitted",
    document: first.id,
    documentRevision: 1,
    reason: "Manufacturer instructions",
    operation: randomUUID(),
  };
  await call(items, field.token, { ...submit, document: secret.id }, 400);
  await call(items, field.token, { ...submit, item: 3 }, 400);
  const created = await call(items, field.token, submit);
  assert.deepEqual(await call(items, field.token, submit), created);
  await call(items, field.token, { ...submit, reason: "Other" }, 409);
  const review = {
    item: 1,
    expectedRevision: 1,
    action: "verified",
    reason: "Match checked",
    operation: randomUUID(),
  };
  await call(items, field.token, review, 403);
  await call(items, owner.token, {
    ...review,
    action: "returned",
    reason: "Attach corrected instructions",
  });
  const resub = { ...submit, expectedRevision: 2, operation: randomUUID() };
  await call(items, owner.token, resub);
  await call(
    items,
    owner.token,
    { ...review, expectedRevision: 3, operation: randomUUID() },
    403,
  );
  const managerInvite = await call(base + "/invitations", owner.token, {
    email: other.email,
    role: "manager",
  });
  await call("/v1/join", other.token, { code: managerInvite.code });
  const verify = { ...review, expectedRevision: 3, operation: randomUUID() };
  await call(items, other.token, verify);
  await call(close, owner.token, closure, 409);
  await call(items, field.token, {
    ...submit,
    item: 2,
    operation: randomUUID(),
  });
  const outcomes = await Promise.all(
    [owner, other].map(async (account) => {
      try {
        await call(items, account.token, {
          ...review,
          item: 2,
          operation: randomUUID(),
        });
        return 201;
      } catch (e) {
        if ((e as { actual?: number }).actual === 409) return 409;
        throw e;
      }
    }),
  );
  assert.deepEqual(outcomes.sort(), [201, 409]);
  await doc(2);
  await call(close, owner.token, closure, 409);
  for (const [item, rev] of [
    [1, 4],
    [2, 2],
  ]) {
    await call(items, owner.token, {
      ...review,
      item,
      expectedRevision: rev,
      action: "reopened",
      operation: randomUUID(),
    });
    await call(items, field.token, {
      ...submit,
      item,
      expectedRevision: rev + 1,
      documentRevision: 2,
      operation: randomUUID(),
    });
    await call(items, owner.token, {
      ...review,
      item,
      expectedRevision: rev + 2,
      operation: randomUUID(),
    });
  }
  await call(close, field.token, closure, 403);
  const done = await call(close, owner.token, closure);
  assert.deepEqual(await call(close, owner.token, closure), done);
  await call(
    items,
    owner.token,
    {
      ...review,
      item: 2,
      expectedRevision: 5,
      action: "reopened",
      operation: randomUUID(),
    },
    409,
  );
  const register = await call(url, field.token);
  assert.equal(register.lists[0].closure_reason, closure.reason);
  assert.equal(
    register.events.filter(
      (e: any) =>
        e.action === "submitted" && e.document_revision === 1 && e.superseded,
    ).length,
    3,
  );
  assert.equal(
    (await call(base + "/export", owner.token)).handover_checklist_closures
      .length,
    1,
  );
  await assert.rejects(
    db.query("DELETE FROM handover_check_events WHERE project_id=$1", [p]),
  );
  await call(base + "/members/" + field.id + "/revoke", owner.token, {});
  await call(url, field.token, undefined, 404);
}
