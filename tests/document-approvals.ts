import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { PNG } from "pngjs";
import { imageFixture } from "./image.mjs";
type Account = { id: string; token: string; email: string };
type Call = (
  path: string,
  token?: string,
  body?: unknown,
  status?: number,
) => Promise<any>;
export async function checkDocumentChains(
  call: Call,
  company: string,
  owner: Account,
  first: Account,
  last: Account,
) {
  const project = (
    await call("/v1/companies/" + company + "/projects", owner.token, {
      name: "Ordered issue",
    })
  ).id;
  const base = "/v1/projects/" + project,
    url = base + "/document-approvals",
    policies = url + "/policies",
    docs = base + "/documents";
  for (const person of [first, last]) {
    const invitation = await call(base + "/invitations", owner.token, {
      email: person.email,
      role: "manager",
    });
    await call("/v1/join", person.token, { code: invitation.code });
  }
  const makePolicy = (expectedRevision: number, reviewers: string[]) => ({
    operation: randomUUID(),
    audience: "project",
    reason: "Set drawing review responsibilities",
    expectedRevision,
    reviewers,
  });
  const image = imageFixture("png", 88),
    submission = {
      name: "Footing detail",
      expectedRevision: 0,
      expectedAttempt: 0,
      note: "Check construction detail",
      image,
    };
  const legacy = await call(url, owner.token, {
    ...submission,
    name: "Existing issue",
    reviewer: first.id,
    operation: randomUUID(),
  });
  const policy = makePolicy(0, [first.id, last.id]);
  await call(policies, first.token, policy, 403);
  await call(policies, owner.token, makePolicy(0, [first.id, first.id]), 400);
  const rev1 = await call(policies, owner.token, policy);
  assert.deepEqual(await call(policies, owner.token, policy), rev1);
  await call(policies, owner.token, makePolicy(0, [last.id]), 409);
  await call(
    docs,
    owner.token,
    { name: "Direct attempt", expectedRevision: 0, image },
    409,
  );
  await call(docs, owner.token, {
    name: "Private procurement",
    expectedRevision: 0,
    audience: "procurement",
    image,
  });
  await call(
    url,
    owner.token,
    { ...submission, reviewer: first.id, operation: randomUUID() },
    409,
  );
  await call(
    url,
    first.token,
    { ...submission, chain: rev1.id, operation: randomUUID() },
    403,
  );
  const doc = await call(url, owner.token, {
    ...submission,
    chain: rev1.id,
    operation: randomUUID(),
  });
  const decide = (
    id: string,
    user: Account,
    outcome = "approve",
    code = randomUUID(),
    expected = 201,
  ) =>
    call(
      url + "/" + id + "/review",
      user.token,
      { operation: code, outcome, reason: "Reviewed pinned sheet" },
      expected,
    );
  await decide(legacy.id, first);
  await decide(doc.id, last, "approve", randomUUID(), 403);
  const rev2 = await call(
    policies,
    owner.token,
    makePolicy(1, [last.id, first.id]),
  );
  const code = randomUUID(),
    inbox = base + "/workflow-inbox",
    list = (user: Account, query = "") => call(inbox + query, user.token),
    assignment = (await list(first)).items.find(
      (n: any) => n.candidate_id === doc.id,
    ),
    one = await decide(doc.id, first, "approve", code);
  assert.equal(assignment.actionable, true);
  assert.equal(assignment.step, 1);
  assert.equal(
    (await list(owner)).items.some((n: any) => n.id === assignment.id),
    false,
  );
  await call(inbox + "/" + assignment.id + "/read", last.token, {}, 404);
  const receipts = await Promise.all(
    [0, 1].map(() =>
      call(inbox + "/" + assignment.id + "/read", first.token, {}),
    ),
  );
  assert.deepEqual(receipts[0], receipts[1]);
  assert.equal(
    (await list(first, "?unread=true")).items.some(
      (n: any) => n.id === assignment.id,
    ),
    false,
  );
  assert.equal(
    (await list(first)).items.find((n: any) => n.id === assignment.id)
      .actionable,
    false,
  );
  const firstPage = await list(first, "?limit=1"),
    nextPage = await list(first, "?limit=1&before=" + firstPage.next);
  assert.notEqual(firstPage.items[0].id, nextPage.items[0].id);
  assert.deepEqual(await decide(doc.id, first, "approve", code), one);
  const waiting = (await list(last)).items.filter(
    (n: any) => n.candidate_id === doc.id,
  );
  assert.equal(waiting.length, 1);
  assert.equal(waiting[0].step, 2);
  assert.equal(waiting[0].actionable, true);
  const history = async (id: string) =>
    (await call(url, owner.token)).candidates.find((c: any) => c.id === id);
  const mid = await history(doc.id);
  assert.equal(mid.policy_revision, 1);
  assert.equal(mid.status, "pending");
  assert.equal(mid.document_id, null);
  assert.deepEqual(
    mid.steps.map((s: any) => s.outcome),
    ["approve", null],
  );
  await call(
    url,
    owner.token,
    {
      ...submission,
      expectedAttempt: 1,
      chain: rev2.id,
      operation: randomUUID(),
    },
    409,
  );
  await decide(doc.id, last);
  assert.deepEqual(
    (await list(owner)).items
      .filter((n: any) => n.candidate_id === doc.id)
      .map((n: any) => n.event),
    ["approve"],
  );
  assert.equal((await history(doc.id)).revision, 1);
  const revise = {
    ...submission,
    expectedAttempt: 1,
    expectedRevision: 1,
    operation: randomUUID(),
  };
  await call(url, owner.token, { ...revise, chain: rev1.id }, 409);
  const second = await call(url, owner.token, { ...revise, chain: rev2.id });
  await decide(second.id, last, "revise");
  assert.deepEqual(
    (await list(owner)).items
      .filter((n: any) => n.candidate_id === second.id)
      .map((n: any) => n.event),
    ["revise"],
  );
  await decide(second.id, first, "approve", randomUUID(), 409);
  assert.equal((await history(second.id)).document_id, null);
  const third = await call(url, owner.token, {
    ...revise,
    chain: rev2.id,
    expectedAttempt: 2,
    operation: randomUUID(),
  });
  await decide(third.id, last);
  await call(base + "/members/" + first.id + "/revoke", owner.token, {});
  await decide(third.id, first, "approve", randomUUID(), 404);
  await call(inbox, first.token, undefined, 404);
  await call(inbox + "/" + assignment.id + "/read", first.token, {}, 404);
  const rev3 = await call(policies, owner.token, makePolicy(2, [last.id]));
  const replacement = await call(url, owner.token, {
    ...revise,
    chain: rev3.id,
    expectedAttempt: 3,
    operation: randomUUID(),
  });
  await decide(replacement.id, last);
  assert.equal((await history(third.id)).status, "superseded");
  assert.equal((await history(replacement.id)).revision, 2);
  await call(policies, owner.token, makePolicy(3, []));
  await call(docs, owner.token, {
    name: "Uncontrolled series",
    expectedRevision: 0,
    image,
  });
  await call(
    docs,
    owner.token,
    { name: submission.name, expectedRevision: 2, image },
    409,
  );
  const backup = await call(base + "/export", owner.token);
  assert.equal(backup.document_review_chains.length, 4);
  assert.deepEqual(
    backup.document_candidate_reviews
      .filter((r: any) => r.candidate_id === doc.id)
      .sort((a: any, b: any) => a.step - b.step)
      .map((r: any) => r.actor),
    [first.id, last.id],
  );
}
export async function checkConditionalRoutes(
  call: Call,
  company: string,
  owner: Account,
  checker: Account,
  issuer: Account,
) {
  const project = await call(
    "/v1/companies/" + company + "/projects",
    owner.token,
    { name: "Conditional drawing review" },
  );
  const base = "/v1/projects/" + project.id,
    url = base + "/document-approvals";
  for (const person of [checker, issuer]) {
    const inv = await call(base + "/invitations", owner.token, {
      email: person.email,
      role: "manager",
    });
    await call("/v1/join", person.token, { code: inv.code });
  }
  const policy = (
    route: string,
    reviewers: string[],
    expectedRevision = 0,
  ) => ({
    audience: "project",
    route,
    reviewers,
    expectedRevision,
    operation: randomUUID(),
    reason: "Allocate drawing review",
  });
  const initial = policy("initial", [checker.id]);
  await call(url + "/policies", checker.token, initial, 403);
  const revise = await call(
    url + "/policies",
    owner.token,
    policy("revision", [issuer.id]),
  );
  // A revision-only rule also applies to a series that started with direct issue.
  const original = {
    name: "Direct original",
    image: imageFixture("png", 41),
    expectedRevision: 0,
  };
  await call(base + "/documents", owner.token, original);
  await call(
    base + "/documents",
    owner.token,
    { ...original, image: imageFixture("png", 42), expectedRevision: 1 },
    409,
  );
  const first = await call(url + "/policies", owner.token, initial);
  assert.deepEqual(await call(url + "/policies", owner.token, initial), first);
  await call(
    url + "/policies",
    owner.token,
    policy("initial", [issuer.id]),
    409,
  );
  assert.equal((await call(url, owner.token)).policies.length, 0);
  assert.equal(
    (await call(url + "?conditionalRoutes=true", owner.token)).policies.length,
    2,
  );
  const drawing = {
    name: "Riser detail",
    image: imageFixture("png", 127),
    expectedRevision: 0,
  };
  const submit = (
    chain: string,
    attempt: number,
    revision: number,
    status = 201,
  ) =>
    call(
      url,
      owner.token,
      {
        ...drawing,
        expectedRevision: revision,
        expectedAttempt: attempt,
        operation: randomUUID(),
        chain,
        note: "Check the riser",
      },
      status,
    );
  const review = (id: string, person: Account, outcome: string, status = 201) =>
    call(
      url + "/" + id + "/review",
      person.token,
      {
        operation: randomUUID(),
        outcome,
        reason: "Reviewed the riser detail",
      },
      status,
    );
  await call(base + "/documents", owner.token, drawing, 409);
  await call(base + "/documents", owner.token, {
    ...drawing,
    audience: "procurement",
  });
  await submit(revise.id, 0, 0, 409);
  const returned = await submit(first.id, 0, 0);
  await review(returned.id, checker, "revise");
  await submit(revise.id, 1, 0, 409);
  const candidate = await submit(first.id, 1, 0);
  const fallback = await call(
    url + "/policies",
    owner.token,
    policy("default", [issuer.id, checker.id]),
  );
  await call(url + "/policies", owner.token, policy("initial", [], 1));
  await review(candidate.id, issuer, "approve", 403);
  await review(candidate.id, checker, "approve");
  await submit(first.id, 2, 1, 409);
  await submit(fallback.id, 2, 1, 409);
  const updated = await submit(revise.id, 2, 1);
  await call(url + "/policies", owner.token, policy("revision", [], 1));
  await review(updated.id, issuer, "approve");
  const last = await submit(fallback.id, 3, 2);
  const records = (await call(url + "?conditionalRoutes=true", owner.token))
    .candidates;
  for (const [id, route, revision] of [
    [candidate.id, "initial", 1],
    [updated.id, "revision", 2],
    [last.id, "default", null],
  ]) {
    const row = records.find((c: any) => c.id === id);
    assert.equal(row.policy_route, route);
    assert.equal(row.revision, revision);
  }
  await call(
    url,
    owner.token,
    {
      ...drawing,
      name: "New series",
      expectedAttempt: 0,
      note: "Fallback",
      chain: first.id,
      operation: randomUUID(),
    },
    409,
  );
  await call(url, owner.token, {
    ...drawing,
    name: "New series",
    expectedAttempt: 0,
    note: "Fallback",
    chain: fallback.id,
    operation: randomUUID(),
  });
  await call(base + "/members/" + checker.id + "/revoke", owner.token, {});
  await call(base + "/members/" + issuer.id + "/revoke", owner.token, {});
}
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
  const candidatePath = url + "/" + first.id;
  assert.equal(
    (await call(candidatePath + "/detail", reviewer.token)).page_count,
    2,
  );
  await call(candidatePath + "/detail", field.token, undefined, 403);
  assert.equal(
    (await read(candidatePath + "/file/pages/1", field)).status,
    403,
  );
  const preview = await read(candidatePath + "/file/pages/2", reviewer);
  assert.equal(preview.headers.get("cache-control"), "private, no-store");
  const pixels = PNG.sync.read(Buffer.from(await preview.arrayBuffer()));
  const offset = 4 * (10 * pixels.width + 10);
  assert.deepEqual(
    [...pixels.data.subarray(offset, offset + 3)],
    [166, 83, 41],
  );
  assert.equal(
    (await read(candidatePath + "/file/pages/3", reviewer)).status,
    404,
  );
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
  assert.equal(
    (await read(candidatePath + "/file/pages/2", reviewer)).status,
    404,
  );
}
