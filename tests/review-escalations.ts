import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import type { Pool } from "pg";
import { imageFixture } from "./image.mjs";
type Account = { id: string; email: string; token: string };
type Call = (
  path: string,
  token?: string,
  body?: unknown,
  status?: number,
) => Promise<any>;
export async function prepareEscalations(
  call: Call,
  db: Pool,
  company: string,
  owner: Account,
  reviewer: Account,
  observer: Account,
) {
  const project = (
    await call("/v1/companies/" + company + "/projects", owner.token, {
      name: "Review timing",
    })
  ).id;
  const base = "/v1/projects/" + project,
    docs = base + "/document-approvals";
  for (const user of [reviewer, observer]) {
    const invitation = await call(base + "/invitations", owner.token, {
      email: user.email,
      role: "manager",
    });
    await call("/v1/join", user.token, { code: invitation.code });
  }
  const policy = {
    operation: randomUUID(),
    expectedRevision: 0,
    audience: "project",
    reviewers: [reviewer.id],
    reason: "Office monitoring",
    deadlineMinutes: 1,
    escalationRecipient: observer.id,
  };
  await call(
    docs + "/policies",
    owner.token,
    { ...policy, deadlineMinutes: 0 },
    400,
  );
  await call(
    docs + "/policies",
    owner.token,
    { ...policy, reviewers: [] },
    400,
  );
  await call(
    docs + "/policies",
    owner.token,
    { ...policy, escalationRecipient: undefined },
    400,
  );
  const old = await call(docs + "/policies", owner.token, policy);
  const submit = (name: string, chain: string) =>
    call(docs, owner.token, {
      name,
      chain,
      expectedRevision: 0,
      expectedAttempt: 0,
      operation: randomUUID(),
      note: "Inspect",
      image: imageFixture("png", 111),
    });
  const denied = await submit("Revoked escalation recipient", old.id);
  const now = await call(docs + "/policies", owner.token, {
    ...policy,
    operation: randomUUID(),
    expectedRevision: 1,
    escalationRecipient: owner.id,
  });
  const pending = await submit("Outstanding review", now.id),
    closed = await submit("Returned on time", now.id);
  await call(docs + "/" + closed.id + "/review", reviewer.token, {
    outcome: "revise",
    reason: "Update required",
    operation: randomUUID(),
  });
  await call(docs + "/policies", owner.token, {
    ...policy,
    operation: randomUUID(),
    expectedRevision: 2,
    deadlineMinutes: 90,
  });
  await call(base + "/members/" + observer.id + "/revoke", owner.token, {});
  const inbox = (person: Account) =>
    call(base + "/workflow-inbox?includeOverdue=true", person.token);
  const item = (await inbox(reviewer)).items.find(
    (n: any) => n.candidate_id === pending.id,
  );
  assert.equal(Date.parse(item.due_at) - Date.parse(item.delivered_at), 60000);
  const pass = async () =>
    Number(
      (await db.query("SELECT deliver_overdue_document_reviews() AS n")).rows[0]
        .n,
    );
  assert.equal(await pass(), 0);
  return async () => {
    await delay(Math.max(0, Date.parse(item.due_at) - Date.now() + 50));
    const lock = await db.connect();
    try {
      await lock.query("BEGIN");
      await lock.query("SELECT pg_advisory_xact_lock(hashtextextended($1,9))", [
        project,
      ]);
      assert.equal(await pass(), 0);
    } finally {
      await lock.query("ROLLBACK");
      lock.release();
    }
    assert.equal(
      (await Promise.all([pass(), pass()])).reduce((a, b) => a + b, 0),
      1,
    );
    assert.equal(await pass(), 0);
    const late = (await inbox(owner)).items.filter(
      (x: any) => x.event === "overdue",
    );
    assert.equal(late.length, 1);
    assert.equal(late[0].candidate_id, pending.id);
    assert.equal(late[0].due_at, item.due_at);
    assert.equal(late[0].actionable, false);
    assert.ok(
      !(await call(base + "/workflow-inbox", owner.token)).items.some(
        (n: any) => n.event === "overdue",
      ),
    );
    assert.equal(
      (
        await db.query(
          "SELECT id FROM document_review_notifications WHERE candidate_id=ANY($1::uuid[]) AND event='overdue'",
          [[denied.id, closed.id]],
        )
      ).rowCount,
      0,
    );
    await call(
      docs + "/" + pending.id + "/review",
      owner.token,
      { outcome: "approve", reason: "Overdue", operation: randomUUID() },
      403,
    );
    await call(docs + "/" + pending.id + "/review", reviewer.token, {
      outcome: "approve",
      reason: "Checked",
      operation: randomUUID(),
    });
    assert.equal(await pass(), 0);
    await call(base + "/members/" + reviewer.id + "/revoke", owner.token, {});
  };
}
