import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
type Account = { id: string; token: string; email: string };
type Call = (
  path: string,
  token?: string,
  body?: unknown,
  status?: number,
) => Promise<any>;
export async function checkDocumentApprovals(
  call: Call,
  origin: string,
  company: string,
  owner: Account,
  reviewer: Account,
  field: Account,
) {
  const project = (
    await call("/v1/companies/" + company + "/projects", owner.token, {
      name: "Document issue review",
    })
  ).id;
  const base = "/v1/projects/" + project,
    url = base + "/document-approvals",
    docs = base + "/documents";
  for (const [u, role] of [
    [reviewer, "manager"],
    [field, "engineer"],
  ] as const) {
    const invite = await call(base + "/invitations", owner.token, {
      email: u.email,
      role,
    });
    await call("/v1/join", u.token, { code: invite.code });
  }
  const pdf = await readFile("tests/fixtures/coordination-sheets.pdf"),
    corrected = await readFile("tests/fixtures/coordination-sheets-r2.pdf");
  const name = "Pump room issue",
    candidate = {
      operation: randomUUID(),
      name,
      reviewer: reviewer.id,
      note: "Check access clearance",
      pdf: pdf.toString("base64"),
      expectedRevision: 0,
      expectedAttempt: 0,
    };
  const first = await call(url, owner.token, candidate);
  assert.deepEqual(await call(url, owner.token, candidate), first);
  const read = (path: string, user: Account) =>
    fetch(origin + path, {
      headers: { Authorization: "Bearer " + user.token },
    });
  const visible = async () =>
    (await call(docs + "/search?status=all", field.token)).results;
  assert.deepEqual(await visible(), []);
  assert.equal((await read(url + "/" + first.id + "/file", field)).status, 403);
  assert.deepEqual(
    Buffer.from(
      await (
        await read(url + "/" + first.id + "/file", reviewer)
      ).arrayBuffer(),
    ),
    pdf,
  );
  await call(
    docs,
    owner.token,
    { name, pdf: candidate.pdf, expectedRevision: 0 },
    409,
  );
  const decision = {
    outcome: "revise",
    reason: "Show clearance on page one",
    operation: randomUUID(),
  };
  await call(url + "/" + first.id + "/review", owner.token, decision, 403);
  await call(url + "/" + first.id + "/review", reviewer.token, decision);
  assert.deepEqual(await visible(), []);
  const second = await call(url, owner.token, {
    ...candidate,
    expectedAttempt: 1,
    operation: randomUUID(),
  });
  await call(url + "/" + second.id + "/review", reviewer.token, {
    ...decision,
    outcome: "reject",
    operation: randomUUID(),
  });
  assert.deepEqual(await visible(), []);
  const third = await call(url, owner.token, {
    ...candidate,
    pdf: corrected.toString("base64"),
    expectedAttempt: 2,
    operation: randomUUID(),
  });
  const endpoint = url + "/" + third.id + "/review",
    decisions = [0, 1].map(() => ({
      operation: randomUUID(),
      outcome: "approve",
      reason: "Corrected details accepted",
    }));
  const raced = await Promise.all(
    decisions.map((body) =>
      fetch(origin + endpoint, {
        method: "POST",
        headers: {
          Authorization: "Bearer " + reviewer.token,
          "Content-Type": "application/json",
          Origin: origin,
        },
        body: JSON.stringify(body),
      }),
    ),
  );
  assert.deepEqual(raced.map((r) => r.status).sort(), [201, 409]);
  const index = raced.findIndex((r) => r.status === 201);
  assert.deepEqual(
    await call(endpoint, reviewer.token, decisions[index]),
    await raced[index].json(),
  );
  const history = (await call(url, owner.token)).candidates;
  assert.deepEqual(
    history.map((r: any) => r.status),
    ["approve", "reject", "revise"],
  );
  assert.equal((await visible()).length, 1);
  assert.deepEqual(
    Buffer.from(
      await (
        await read(docs + "/" + history[0].document_id + "/1", field)
      ).arrayBuffer(),
    ),
    corrected,
  );
  await call(
    docs,
    owner.token,
    { name, pdf: candidate.pdf, expectedRevision: 1 },
    409,
  );
  await call(base + "/members/" + reviewer.id + "/revoke", owner.token, {});
  assert.equal(
    (await read(url + "/" + third.id + "/file", reviewer)).status,
    404,
  );
}
