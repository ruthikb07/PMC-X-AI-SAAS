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

export async function workPermitAcceptance(
  call: Call,
  db: Pool,
  company: string,
  owner: Account,
  field: Account,
  issuer: Account,
) {
  const p = (
    await call("/v1/companies/" + company + "/projects", owner.token, {
      name: "Permit acceptance",
    })
  ).id;
  const base = "/v1/projects/" + p,
    url = base + "/work-permits";
  const invite = async (u: Account) => {
    const { code } = await call(base + "/invitations", owner.token, {
      email: u.email,
    });
    await call("/v1/join", u.token, { code });
  };
  await invite(field);
  await call(url, issuer.token, undefined, 404);
  await invite(issuer);
  const location = (
    await call(base + "/dimensions/locations", owner.token, {
      name: "East wing",
    })
  ).id;
  const pkg = (
    await call(base + "/dimensions/packages", owner.token, {
      name: "Service inspection",
    })
  ).id;
  const drawing = {
    name: "Site review record",
    expectedRevision: 0,
    image: imageFixture("png", 146),
  };
  const doc = await call(base + "/documents", owner.token, drawing);
  const appointment = {
    operation: randomUUID(),
    expectedRevision: 0,
    permitType: "Site access",
    member: issuer.id,
    active: true,
    reason: "Site supervisor nomination",
  };
  await call(url + "/appointments", field.token, appointment, 403);
  const ap = await call(url + "/appointments", owner.token, appointment);
  assert.deepEqual(
    await call(url + "/appointments", owner.token, appointment),
    ap,
  );
  await call(
    url + "/appointments",
    owner.token,
    { ...appointment, reason: "Changed replay" },
    409,
  );
  const another = await call(url + "/appointments", owner.token, {
    ...appointment,
    member: field.id,
    operation: randomUUID(),
  });
  assert.ok(another.id);
  const now = Date.now(),
    req = {
      operation: randomUUID(),
      reference: "WP-17",
      permitType: "Site Access",
      location,
      package: pkg,
      holder: field.id,
      work: "Site access review",
      hazards: "Recorded in project evidence",
      controls: "Reviewed with supervisor",
      validFrom: new Date(now - 60000).toISOString(),
      validUntil: new Date(now + 86400000).toISOString(),
      document: doc.id,
      documentRevision: 1,
    };
  const decide = (
    id: string,
    token: string,
    action: string,
    expectedRevision: number,
    expected = 201,
  ) =>
    call(
      url + "/" + id + "/decisions",
      token,
      {
        operation: randomUUID(),
        action,
        expectedRevision,
        finding: "Recorded human decision",
        ...(action === "issued"
          ? { document: doc.id, documentRevision: 1 }
          : {}),
      },
      expected,
    );
  const status = async (id: string) =>
    (await call(url, owner.token)).permits.find(
      (w: { id: string }) => w.id === id,
    ).status;
  const request = async (ref: string, extras: Record<string, unknown> = {}) =>
    (
      await call(url, field.token, {
        ...req,
        reference: ref,
        operation: randomUUID(),
        ...extras,
      })
    ).id;
  const outsideType = await request("WP-OTHER", { permitType: "Facilities" });
  assert.equal(
    (await call(url, issuer.token)).permits.some(
      (w: { id: string }) => w.id === outsideType,
    ),
    false,
  );
  await decide(outsideType, issuer.token, "issued", 0, 404);
  await decide(outsideType, field.token, "withdrawn", 0);
  const distinctHolder = await request("WP-HOLDER", { holder: issuer.id });
  await decide(distinctHolder, issuer.token, "issued", 0, 403);
  await decide(distinctHolder, field.token, "issued", 0, 403);
  await decide(distinctHolder, field.token, "withdrawn", 0);
  const original = await call(url, field.token, req);
  assert.deepEqual(original, await call(url, field.token, req));
  await call(
    url,
    field.token,
    { ...req, reference: "wp-17", operation: randomUUID() },
    409,
  );
  await call(
    url,
    field.token,
    {
      ...req,
      reference: "wrong scope",
      location: randomUUID(),
      operation: randomUUID(),
    },
    400,
  );
  await call(
    url,
    field.token,
    { ...req, validUntil: new Date(now - 86400000).toISOString() },
    400,
  );
  await decide(original.id, owner.token, "issued", 0, 403);
  await decide(original.id, field.token, "issued", 0, 403);
  const submitted = {
    operation: randomUUID(),
    action: "issued",
    expectedRevision: 0,
    finding: "Site review completed",
    document: doc.id,
    documentRevision: 1,
  };
  const issued = await Promise.all(
    [0, 1].map(() =>
      call(url + "/" + original.id + "/decisions", issuer.token, submitted),
    ),
  );
  assert.deepEqual(issued[0], issued[1]);
  assert.equal(await status(original.id), "awaiting_holder");
  await decide(original.id, issuer.token, "acknowledged", 1, 403);
  await decide(original.id, field.token, "acknowledged", 1);
  assert.equal(await status(original.id), "active");
  const future = await request("WP-18", {
    validFrom: new Date(now + 3600000).toISOString(),
  });
  await decide(future, issuer.token, "issued", 0);
  await decide(future, field.token, "acknowledged", 1);
  assert.equal(await status(future), "scheduled");
  const expiring = await request("WP-19", {
    validUntil: new Date(Date.now() + 2200).toISOString(),
  });
  await decide(expiring, issuer.token, "issued", 0);
  await db.query(
    "SELECT pg_sleep(GREATEST(0,EXTRACT(epoch FROM valid_until-clock_timestamp()))+.03) FROM work_permits WHERE id=$1",
    [expiring],
  );
  assert.equal(await status(expiring), "expired");
  await decide(expiring, field.token, "acknowledged", 1, 403);
  const raced = await request("WP-20");
  const actions = ["issued", "declined"];
  const settled = await Promise.allSettled(
    actions.map((action) => decide(raced, issuer.token, action, 0)),
  );
  assert.equal(settled.filter((r) => r.status === "fulfilled").length, 1);
  assert.match(
    String(
      (settled.find((r) => r.status === "rejected") as PromiseRejectedResult)
        .reason,
    ),
    /409/,
  );
  const revoke = async (active: boolean, revision: number) =>
    call(url + "/appointments", owner.token, {
      ...appointment,
      active,
      expectedRevision: revision,
      operation: randomUUID(),
    });
  await revoke(false, 1);
  assert.equal(await status(original.id), "authority_lapsed");
  await revoke(true, 2);
  assert.equal(await status(original.id), "authority_lapsed");
  await decide(original.id, owner.token, "suspended", 2);
  await decide(original.id, owner.token, "closed", 3);
  assert.equal(await status(original.id), "closed");
  const stillIssued = await request("WP-21");
  await decide(stillIssued, issuer.token, "issued", 0);
  await call(base + "/members/" + issuer.id + "/revoke", owner.token, {});
  await call(url, issuer.token, undefined, 404);
  await invite(issuer);
  assert.equal(await status(stillIssued), "authority_lapsed");
  assert.equal(
    (await call(url, owner.token)).appointments.find(
      (a: { member_id: string }) => a.member_id === issuer.id,
    ).active,
    false,
  );
  await revoke(true, 3);
  assert.equal(await status(stillIssued), "authority_lapsed");
  const evidence = await request("WP-22");
  await decide(evidence, issuer.token, "issued", 0);
  await call(base + "/documents", owner.token, {
    ...drawing,
    image: imageFixture("png", 147),
    expectedRevision: 1,
  });
  assert.equal(await status(evidence), "evidence_superseded");
  await decide(evidence, field.token, "acknowledged", 1, 403);
  await call(
    url,
    field.token,
    { ...req, operation: randomUUID(), reference: "stale evidence" },
    409,
  );
  const after = (await call(url, owner.token)).decisions.filter(
    (e: { permit_id: string }) => e.permit_id === original.id,
  );
  assert.deepEqual(
    after.map((e: { action: string }) => e.action),
    ["issued", "acknowledged", "suspended", "closed"],
  );
  assert.equal(after[0].document_revision, 1);
  assert.equal(after[0].appointment_revision, 1);
  await assert.rejects(
    db.query("UPDATE permit_decisions SET finding='replaced' WHERE id=$1", [
      issued[0].id,
    ]),
  );
  const holderCase = await request("WP-23", { documentRevision: 2 });
  await call(base + "/members/" + field.id + "/revoke", owner.token, {});
  await call(url, field.token, undefined, 404);
  assert.equal(await status(holderCase), "holder_unavailable");
  await invite(field);
  assert.equal(await status(holderCase), "holder_unavailable");
  await call(base + "/members/" + field.id + "/revoke", owner.token, {});
  const exp = await call(base + "/export", owner.token);
  assert.equal(exp.work_permits.length, 9);
  assert.equal(exp.permit_appointments.length, 5);
}
