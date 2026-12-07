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
export async function checkSubmittals(
  call: Call,
  db: Pool,
  company: string,
  owner: Account,
  field: Account,
  deputy: Account,
) {
  const p = (
    await call("/v1/companies/" + company + "/projects", owner.token, {
      name: "Submittal acceptance",
    })
  ).id;
  const site = "/v1/projects/" + p,
    url = site + "/submittals";
  for (const [person, role] of [
    [field, "engineer"],
    [deputy, "manager"],
  ] as const) {
    await call(url, person.token, undefined, 404);
    const { code } = await call(site + "/invitations", owner.token, {
      email: person.email,
      role,
    });
    await call("/v1/join", person.token, { code });
  }
  const pkg = (
    await call(site + "/dimensions/packages", owner.token, {
      name: "Pier access",
    })
  ).id;
  async function issue(
    name: string,
    seed: number,
    expectedRevision = 0,
    audience = "project",
  ) {
    const { id, revision } = await call(site + "/documents", owner.token, {
      name,
      image: imageFixture("png", seed),
      expectedRevision,
      audience,
    });
    return { document: id, revision };
  }
  const elevation = await issue("Elevation detail", 181),
    sheet = await issue("Material sheet", 182),
    restricted = await issue("Supplier offer", 183, 0, "procurement");
  const form = {
    reference: "SUB-27",
    title: "North pier package",
    category: "shop_drawing",
    package: pkg,
    operation: randomUUID(),
    reviewer: owner.id,
    due: "2027-04-11",
    particulars: "Please review the attached detail and sheet.",
    files: [elevation, sheet],
  };
  const invalid = async (files: typeof form.files, expected: number) =>
    call(
      url,
      field.token,
      { ...form, reference: "SUB-INVALID", operation: randomUUID(), files },
      expected,
    );
  await invalid([], 400);
  await invalid([sheet, sheet], 400);
  await invalid([sheet, restricted], 400);
  await invalid([{ document: randomUUID(), revision: 1 }], 400);
  assert.equal((await call(url, owner.token)).records.length, 0);
  const item = await call(url, field.token, form);
  assert.deepEqual(await call(url, field.token, form), item);
  await call(url, field.token, { ...form, title: "Changed replay" }, 409);
  await call(
    url,
    field.token,
    { ...form, reference: "sub-27", operation: randomUUID() },
    409,
  );
  await call(
    url,
    owner.token,
    { ...form, reference: "Self", operation: randomUUID() },
    403,
  );
  const review = url + "/" + item.id + "/reviews",
    revisions = url + "/" + item.id + "/revisions";
  const decision = {
    operation: randomUUID(),
    expectedRevision: 1,
    decision: "accepted",
    finding: "Materials checked",
  };
  await call(review, field.token, decision, 403);
  await call(review, deputy.token, decision, 403);
  const updated = await issue("Elevation detail", 184, 1);
  await call(review, owner.token, decision, 409);
  const returned = {
    ...decision,
    operation: randomUUID(),
    decision: "revise",
    finding: "Submit the latest elevation and retain the material sheet.",
  };
  await call(review, owner.token, returned);
  await call(review, owner.token, returned);
  const replacement = {
    operation: randomUUID(),
    expectedRevision: 1,
    reviewer: deputy.id,
    due: "2027-04-12",
    particulars: "Elevation updated",
    files: [updated, sheet],
  };
  await call(
    revisions,
    field.token,
    { ...replacement, files: [elevation, sheet] },
    409,
  );
  const [one, two] = await Promise.all(
    [0, 1].map(() => call(revisions, field.token, replacement)),
  );
  assert.deepEqual(one, two);
  await call(
    review,
    owner.token,
    { ...decision, operation: randomUUID(), expectedRevision: 2 },
    403,
  );
  const accepted = {
    ...decision,
    operation: randomUUID(),
    expectedRevision: 2,
  };
  const competing = await Promise.allSettled(
    [accepted, { ...accepted, operation: randomUUID() }].map((d) =>
      call(review, deputy.token, d),
    ),
  );
  assert.equal(competing.filter((r) => r.status === "fulfilled").length, 1);
  assert.match(
    String(
      (competing.find((r) => r.status === "rejected") as PromiseRejectedResult)
        .reason,
    ),
    /409/,
  );
  let view = await call(url, field.token);
  assert.equal(view.records[0].status, "accepted");
  assert.deepEqual(
    view.revisions.map((r: { decision: string }) => r.decision),
    ["accepted", "revise"],
  );
  assert.equal(view.files.length, 4);
  assert.equal(
    view.files.filter((f: { superseded: boolean }) => f.superseded).length,
    1,
  );
  const original = view.revisions[1].id;
  await assert.rejects(
    db.query(
      "INSERT INTO submittal_files(project_id,revision_id,document_id,document_revision) VALUES($1,$2,$3,1)",
      [p, original, restricted.document],
    ),
  );
  await assert.rejects(
    db.query("DELETE FROM submittal_files WHERE revision_id=$1", [original]),
  );
  const third = await issue("Elevation detail", 185, 2);
  view = await call(url, field.token);
  assert.equal(view.records[0].status, "accepted");
  assert.equal(view.records[0].superseded_files, true);
  const again = {
    ...replacement,
    operation: randomUUID(),
    expectedRevision: 2,
    files: [third, sheet],
  };
  await call(revisions, field.token, again);
  await call(site + "/members/" + deputy.id + "/revoke", owner.token, {});
  await call(url, deputy.token, undefined, 404);
  view = await call(url, field.token);
  assert.equal(view.records[0].can_resubmit, true);
  await call(revisions, field.token, {
    ...again,
    operation: randomUUID(),
    expectedRevision: 3,
    reviewer: owner.id,
  });
  await call(review, owner.token, {
    operation: randomUUID(),
    expectedRevision: 4,
    decision: "rejected",
    finding: "Use the replacement package.",
  });
  await call(
    revisions,
    field.token,
    {
      ...again,
      operation: randomUUID(),
      expectedRevision: 4,
      reviewer: owner.id,
    },
    409,
  );
  const exp = await call(site + "/export", owner.token);
  assert.equal(exp.submittals.length, 1);
  assert.equal(exp.submittal_revisions.length, 4);
  assert.equal(exp.submittal_reviews.length, 3);
  assert.equal(exp.submittal_files.length, 8);
  await call(site + "/members/" + field.id + "/revoke", owner.token, {});
  await call(url, field.token, undefined, 404);
}
