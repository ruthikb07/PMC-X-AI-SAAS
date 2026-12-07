import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import type { Pool } from "pg";
import { imageFixture } from "./image.mjs";
type Account = { id: string; token: string; email: string };
type Call = (
  path: string,
  token?: string,
  body?: unknown,
  expected?: number,
) => Promise<any>;
export async function checkTransmittals(
  call: Call,
  db: Pool,
  origin: string,
  company: string,
  owner: Account,
  field: Account,
  other: Account,
) {
  const project = (
    await call("/v1/companies/" + company + "/projects", owner.token, {
      name: "Distribution checks",
    })
  ).id;
  const base = "/v1/projects/" + project,
    url = base + "/transmittals";
  for (const u of [field, other]) {
    await call(url, u.token, undefined, 404);
    const invite = await call(base + "/invitations", owner.token, {
      email: u.email,
    });
    await call("/v1/join", u.token, { code: invite.code });
  }
  const pkg = (
    await call(base + "/dimensions/packages", owner.token, {
      name: "Supplier data",
    })
  ).id;
  const name = "Product data sheet";
  async function issueDoc(
    seed: number,
    expectedRevision = 0,
    audience = "project",
  ) {
    const res = await call(base + "/documents", owner.token, {
      name,
      image: imageFixture("png", seed),
      expectedRevision,
      audience,
    });
    return { document: res.id, revision: res.revision };
  }
  const first = await issueDoc(201),
    privateDoc = await issueDoc(202, 0, "procurement");
  const form = {
    operation: randomUUID(),
    reference: "TR-001",
    purpose: "coordination",
    subject: "Sheet for coordination",
    instruction: "Read and acknowledge the attached revision.",
    acknowledgeBy: "2027-03-21",
    source: { kind: "documents", files: [first] },
    recipients: [field.id, other.id],
  };
  await call(url, field.token, form, 403);
  await call(url, owner.token, { ...form, recipients: [owner.id] }, 400);
  await call(
    url,
    owner.token,
    { ...form, recipients: [field.id, field.id] },
    400,
  );
  await call(url, owner.token, { ...form, recipients: [randomUUID()] }, 400);
  await call(
    url,
    owner.token,
    { ...form, source: { kind: "documents", files: [privateDoc] } },
    400,
  );
  assert.equal((await call(url, owner.token)).records.length, 0);
  const sent = await call(url, owner.token, form);
  assert.deepEqual(sent, await call(url, owner.token, form));
  await call(url, owner.token, { ...form, instruction: "different" }, 409);
  const route = url + "/" + sent.id,
    ack = route + "/acknowledgments",
    recall = route + "/recall";
  const get = (path: string, account: Account) =>
    fetch(origin + path, {
      headers: { Authorization: "Bearer " + account.token },
    });
  assert.equal((await call(url, field.token)).recipients.length, 1);
  assert.equal((await call(url, owner.token)).recipients.length, 2);
  const file = route + "/files/" + first.document;
  const newer = await issueDoc(203, 1);
  assert.equal((await call(url, field.token)).files[0].superseded, true);
  const received = await get(file, field);
  assert.equal(received.status, 200);
  assert.deepEqual(
    Buffer.from(await received.arrayBuffer()),
    Buffer.from(imageFixture("png", 201), "base64"),
  );
  const note = {
    operation: randomUUID(),
    note: "Read the distributed revision",
  };
  await call(ack, owner.token, note, 403);
  const [one, two] = await Promise.all(
    [0, 1].map(() => call(ack, field.token, note)),
  );
  assert.deepEqual(one, two);
  await call(ack, field.token, { ...note, operation: randomUUID() }, 409);
  await call(ack, field.token, { ...note, note: "changed" }, 409);
  const halt = {
    operation: randomUUID(),
    reason: "Replacement drawing issued",
  };
  await call(recall, field.token, halt, 403);
  await call(recall, owner.token, halt);
  await call(recall, owner.token, halt);
  await call(ack, other.token, { ...note, operation: randomUUID() }, 409);
  assert.equal((await get(file, field)).status, 409);
  assert.equal((await get(file, owner)).status, 200);
  assert.equal((await call(url, field.token)).records[0].acknowledged_count, 1);
  const sub = await call(base + "/submittals", field.token, {
    reference: "PACK-01",
    title: "Review site sheet",
    category: "product_data",
    package: pkg,
    operation: randomUUID(),
    reviewer: owner.id,
    due: "2027-03-10",
    particulars: "Data for issue",
    files: [newer],
  });
  const fromPackage = {
    ...form,
    operation: randomUUID(),
    reference: "TR-002",
    source: { kind: "submittal", submittal: sub.id, packageRevision: 1 },
    recipients: [field.id],
  };
  await call(url, owner.token, fromPackage, 409);
  await call(base + "/submittals/" + sub.id + "/reviews", owner.token, {
    operation: randomUUID(),
    expectedRevision: 1,
    decision: "accepted",
    finding: "Package reviewed",
  });
  const packet = await call(url, owner.token, fromPackage);
  const register = await call(url, field.token);
  assert.equal(register.records[0].package_reference, "PACK-01");
  assert.equal(
    register.files.find(
      (f: { transmittal_id: string }) => f.transmittal_id === packet.id,
    ).document_revision,
    2,
  );
  assert.equal((await call(url, other.token)).records.length, 1);
  const packetFile = url + "/" + packet.id + "/files/" + newer.document;
  assert.equal((await get(packetFile, other)).status, 404);
  await call(
    url + "/" + packet.id + "/acknowledgments",
    other.token,
    note,
    404,
  );
  await issueDoc(204, 2);
  await call(
    url,
    owner.token,
    { ...fromPackage, reference: "TR-stale", operation: randomUUID() },
    409,
  );
  await assert.rejects(
    db.query(
      "INSERT INTO transmittal_recipients(project_id,transmittal_id,member_id) VALUES($1,$2,$3)",
      [project, packet.id, other.id],
    ),
  );
  await assert.rejects(
    db.query("DELETE FROM transmittal_files WHERE transmittal_id=$1", [
      packet.id,
    ]),
  );
  const exp = await call(base + "/export", owner.token);
  assert.equal(exp.transmittals.length, 2);
  assert.equal(exp.transmittal_events.length, 2);
  const issueHandover = {
    ...fromPackage,
    operation: randomUUID(),
    reference: "AB-01",
    purpose: "as_built",
  };
  await call(
    url,
    owner.token,
    {
      ...issueHandover,
      source: {
        kind: "documents",
        files: [{ document: first.document, revision: 3 }],
      },
    },
    409,
  );
  await call(url, field.token, issueHandover, 403);
  const orig = await issueDoc(206, 3);
  const proposal = {
    reviewer: owner.id,
    due: "2027-05-10",
    particulars: "Installed pump and routing",
    files: [orig],
    title: "Installed pump records",
    package: pkg,
    operation: randomUUID(),
  };
  const ordinary = await call(base + "/submittals", field.token, {
    ...proposal,
    reference: "ORD",
    category: "shop_drawing",
  });
  const approve = {
    expectedRevision: 1,
    decision: "accepted",
    finding: "Checked recorded installation",
    operation: randomUUID(),
  };
  await call(
    base + "/submittals/" + ordinary.id + "/reviews",
    owner.token,
    approve,
  );
  await call(
    url,
    owner.token,
    {
      ...issueHandover,
      source: { kind: "submittal", submittal: ordinary.id, packageRevision: 1 },
    },
    409,
  );
  const asBuilt = await call(base + "/submittals", field.token, {
    ...proposal,
    reference: "AS-BUILT-01",
    category: "as_built",
    operation: randomUUID(),
  });
  const packetRequest = {
    ...issueHandover,
    source: { kind: "submittal", submittal: asBuilt.id, packageRevision: 1 },
  };
  await call(url, owner.token, packetRequest, 409);
  await call(base + "/submittals/" + asBuilt.id + "/reviews", owner.token, {
    ...approve,
    operation: randomUUID(),
  });
  const issued = await call(url, owner.token, packetRequest);
  assert.deepEqual(await call(url, owner.token, packetRequest), issued);
  const handover = url + "/" + issued.id,
    manifestPath = handover + "/as-built-manifest";
  const manifest = await call(manifestPath, field.token);
  assert.equal(manifest.reviewed_by, owner.id);
  assert.equal(manifest.submitted_by, field.id);
  assert.equal(manifest.finding, approve.finding);
  assert.equal(manifest.package_reference, "AS-BUILT-01");
  const digest = createHash("sha256")
    .update(Buffer.from(imageFixture("png", 206), "base64"))
    .digest("hex");
  assert.equal(manifest.files.length, 1);
  assert.equal(manifest.files[0].sha256, digest);
  await call(manifestPath, other.token, undefined, 404);
  await call(manifestPath, "", undefined, 401);
  await issueDoc(207, 4);
  assert.deepEqual(await call(manifestPath, field.token), manifest);
  const originalFile = await get(manifest.files[0].download, field);
  assert.equal(originalFile.status, 200);
  assert.equal(
    createHash("sha256")
      .update(Buffer.from(await originalFile.arrayBuffer()))
      .digest("hex"),
    digest,
  );
  await call(
    url,
    owner.token,
    { ...packetRequest, reference: "AB-02", operation: randomUUID() },
    409,
  );
  await call(handover + "/acknowledgments", field.token, {
    note: "Archived as-built pack",
    operation: randomUUID(),
  });
  await call(handover + "/recall", owner.token, {
    reason: "Superseded handover pack",
    operation: randomUUID(),
  });
  await call(manifestPath, field.token, undefined, 409);
  assert.equal(
    (await call(manifestPath, owner.token)).recall_reason,
    "Superseded handover pack",
  );
  await call(base + "/members/" + field.id + "/revoke", owner.token, {});
  await call(manifestPath, field.token, undefined, 404);
  await call(url, field.token, undefined, 404);
  assert.equal((await get(packetFile, field)).status, 404);
}
