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
export async function checkWarranties(
  call: Call,
  origin: string,
  company: string,
  owner: Account,
  field: Account,
  outsider: Account,
  db: Pool,
) {
  const project = async (name: string) =>
    (
      await call("/v1/companies/" + company + "/projects", owner.token, {
        name,
      })
    ).id;
  const id = await project("Handover acceptance"),
    base = "/v1/projects/" + id,
    url = base + "/warranties";
  const { code } = await call(base + "/invitations", owner.token, {
    email: field.email,
  });
  await call("/v1/join", field.token, { code });
  const original = imageFixture("png", 202),
    document = { name: "Pump guarantee", image: original, expectedRevision: 0 };
  const issued = await call(base + "/documents", owner.token, document);
  const privateSource = await call(base + "/documents", owner.token, {
    ...document,
    audience: "procurement",
  });
  const foreign = await call(
    "/v1/projects/" + (await project("Separate handover")) + "/documents",
    owner.token,
    document,
  );
  const terms = {
    code: "p-01",
    expectedRevision: 0,
    asset: "Sump pump",
    issuer: "Pump works",
    issuerReference: "GU-889",
    location: null,
    startsOn: "2025-01-01",
    endsOn: null,
    coverage: "Replacement motor",
    claimInstructions: "Quote serial number",
    document: issued.id,
    documentRevision: 1,
    archived: false,
    reason: "Handover",
    operation: randomUUID(),
  };
  const get = (account: Account) => call(url, account.token);
  assert.deepEqual(await get(field), []);
  await call(url, "", undefined, 401);
  await call(url, outsider.token, undefined, 404);
  await call(url, field.token, terms, 403);
  await call(url, owner.token, { ...terms, archived: true }, 409);
  await call(url, owner.token, { ...terms, endsOn: "2024-01-01" }, 400);
  await call(url, owner.token, { ...terms, document: foreign.id }, 409);
  await call(url, owner.token, { ...terms, document: privateSource.id }, 409);
  await call(url, owner.token, { ...terms, documentRevision: 99 }, 400);
  const result = await call(url, owner.token, terms);
  assert.deepEqual(result, { code: "P-01", revision: 1 });
  assert.deepEqual(await call(url, owner.token, terms), result);
  await call(url, owner.token, { ...terms, asset: "Changed" }, 409);
  assert.equal((await get(field))[0].date_status, "End date unspecified");
  await call(base + "/documents", owner.token, {
    ...document,
    expectedRevision: 1,
    image: imageFixture("png", 203),
  });
  const second = {
    ...terms,
    expectedRevision: 1,
    endsOn: "2025-06-30",
    documentRevision: 2,
    reason: "Amended conditions",
    operation: randomUUID(),
  };
  const requests = await Promise.all(
    [second, { ...second, operation: randomUUID() }].map((body) =>
      fetch(origin + url, {
        method: "POST",
        headers: {
          Origin: origin,
          "Content-Type": "application/json",
          Authorization: "Bearer " + owner.token,
        },
        body: JSON.stringify(body),
      }),
    ),
  );
  assert.deepEqual(requests.map((r) => r.status).sort(), [201, 409]);
  const [latest, prior] = await get(field);
  assert.equal(latest.revision, 2);
  assert.equal(latest.date_status, "Ended");
  assert.equal(prior.document_revision, 1);
  assert.equal(prior.latest_document_revision, 2);
  assert.equal(prior.current, false);
  assert.equal(prior.ends_on, null);
  const bytes = await fetch(
    origin + base + "/documents/" + prior.document_id + "/1",
    { headers: { Authorization: "Bearer " + field.token } },
  );
  assert.equal(bytes.status, 200);
  assert.deepEqual(
    Buffer.from(await bytes.arrayBuffer()),
    Buffer.from(original, "base64"),
  );
  await call(url, owner.token, {
    ...second,
    expectedRevision: 2,
    archived: true,
    operation: randomUUID(),
  });
  assert.equal((await get(field))[0].date_status, "Archived");
  const utcDay = (
    await db.query("SELECT (now() AT TIME ZONE 'UTC')::date::text AS day")
  ).rows[0].day;
  await call(url, owner.token, {
    ...second,
    expectedRevision: 3,
    startsOn: utcDay,
    endsOn: utcDay,
    operation: randomUUID(),
  });
  assert.equal((await get(field))[0].date_status, "Within recorded dates");
  await call(url, owner.token, {
    ...second,
    expectedRevision: 4,
    startsOn: "9999-01-01",
    endsOn: null,
    operation: randomUUID(),
  });
  assert.equal((await get(field))[0].date_status, "Upcoming");
  assert.equal(
    (await call(base + "/export", owner.token)).warranty_revisions.length,
    5,
  );
  assert.equal(
    (
      await db.query(
        "SELECT count(*) FROM audit WHERE project_id=$1 AND action='handover.warranty.recorded'",
        [id],
      )
    ).rows[0].count,
    "5",
  );
  await assert.rejects(
    db.query("UPDATE warranty_revisions SET issuer='x' WHERE project_id=$1", [
      id,
    ]),
  );
  await call(base + "/members/" + field.id + "/revoke", owner.token, {});
  await call(url, field.token, undefined, 404);
}
