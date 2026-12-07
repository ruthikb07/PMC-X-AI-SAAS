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
export async function checkCertificates(
  call: Call,
  origin: string,
  company: string,
  owner: Account,
  field: Account,
  outsider: Account,
  db: Pool,
) {
  const newProject = async (name: string) =>
    "/v1/projects/" +
    (
      await call("/v1/companies/" + company + "/projects", owner.token, {
        name,
      })
    ).id;
  const base = await newProject("Lift handover"),
    url = base + "/certificates";
  const grant = await call(base + "/invitations", owner.token, {
    email: field.email,
  });
  await call("/v1/join", field.token, { code: grant.code });
  const pkg = await call(base + "/dimensions/packages", owner.token, {
    name: "Lift installation",
  });
  const original = imageFixture("png", 141);
  const firstFile = {
    name: "Lift inspection record",
    image: original,
    expectedRevision: 0,
  };
  const { id: doc } = await call(base + "/documents", owner.token, firstFile);
  const foreign = await call(
    (await newProject("Isolated register")) + "/documents",
    owner.token,
    firstFile,
  );
  const restricted = await call(base + "/documents", owner.token, {
    ...firstFile,
    audience: "procurement",
  });
  const issue = {
    code: "lift-a",
    expectedRevision: 0,
    title: "Lift inspection certificate",
    issuer: "Inspection office",
    number: "L-201",
    scope: "Car A and shaft",
    package: pkg.id,
    issuedOn: "2026-11-12",
    expiresOn: null,
    document: doc,
    documentRevision: 1,
    reason: "Received from issuer",
    operation: randomUUID(),
  };
  await call(url, "", undefined, 401);
  await call(url, outsider.token, undefined, 404);
  await call(url, field.token, issue, 403);
  await call(url, owner.token, { ...issue, expiresOn: "2026-11-01" }, 400);
  for (const source of [foreign, restricted])
    await call(url, owner.token, { ...issue, document: source.id }, 409);
  const first = await call(url, owner.token, issue);
  assert.deepEqual(await call(url, owner.token, issue), first);
  await call(url, owner.token, { ...issue, title: "Mismatched retry" }, 409);
  await call(base + "/documents", owner.token, {
    ...firstFile,
    image: imageFixture("png", 142),
    expectedRevision: 1,
  });
  const revise = {
    ...issue,
    number: "L-201/2",
    expectedRevision: 1,
    documentRevision: 2,
    expiresOn: "2027-11-12",
    reason: "Issuer correction",
  };
  const competing = await Promise.all(
    [0, 1].map(() =>
      fetch(origin + url, {
        method: "POST",
        headers: {
          Origin: origin,
          Authorization: "Bearer " + owner.token,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ ...revise, operation: randomUUID() }),
      }),
    ),
  );
  assert.deepEqual(competing.map((r) => r.status).sort(), [201, 409]);
  const [current, prior] = await call(url, field.token);
  assert.equal(current.certificate_number, "L-201/2");
  assert.equal(current.work_package, "Lift installation");
  assert.equal(current.current, true);
  assert.equal(prior.current, false);
  assert.equal(prior.document_revision, 1);
  assert.equal(prior.expires_on, null);
  const memo = await call(base + "/documents", owner.token, {
    ...firstFile,
    name: "Issuer withdrawal notice",
    image: imageFixture("png", 143),
  });
  const withdrawal = {
    reason: "Issuer withdrew the certificate",
    document: memo.id,
    documentRevision: 1,
    operation: randomUUID(),
  };
  const endpoint = url + "/" + current.id + "/withdraw";
  await call(url + "/" + prior.id + "/withdraw", owner.token, withdrawal, 409);
  await call(endpoint, field.token, withdrawal, 403);
  await call(
    endpoint,
    owner.token,
    { ...withdrawal, document: restricted.id },
    409,
  );
  const receipt = await call(endpoint, owner.token, withdrawal);
  assert.deepEqual(await call(endpoint, owner.token, withdrawal), receipt);
  await call(
    url,
    owner.token,
    { ...revise, expectedRevision: 2, operation: randomUUID() },
    409,
  );
  const [withdrawn, historical] = await call(url, field.token);
  assert.equal(withdrawn.withdrawal_document, memo.id);
  assert.equal(withdrawn.withdrawal_reason, withdrawal.reason);
  assert.equal(historical.withdrawal_reason, null);
  const old = await fetch(
    origin +
      base +
      "/documents/" +
      historical.document_id +
      "/" +
      historical.document_revision,
    { headers: { Authorization: "Bearer " + field.token } },
  );
  assert.equal(old.status, 200);
  assert.deepEqual(
    Buffer.from(await old.arrayBuffer()),
    Buffer.from(original, "base64"),
  );
  const snapshot = await call(base + "/export", owner.token);
  assert.equal(snapshot.handover_certificate_revisions.length, 2);
  assert.equal(snapshot.handover_certificate_withdrawals.length, 1);
  await assert.rejects(
    db.query("DELETE FROM handover_certificate_revisions WHERE id=$1", [
      first.id,
    ]),
  );
  await assert.rejects(
    db.query(
      "UPDATE handover_certificate_withdrawals SET reason='Changed' WHERE id=$1",
      [receipt.id],
    ),
  );
  await call(base + "/members/" + field.id + "/revoke", owner.token, {});
  await call(url, field.token, undefined, 404);
}
