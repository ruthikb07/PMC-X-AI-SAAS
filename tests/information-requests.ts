import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { Pool } from "pg";
import type { InformationRegister } from "../packages/contracts/information-requests.ts";
import { imageFixture } from "./image.mjs";

type Account = { id: string; token: string; email: string };
type Call = (
  path: string,
  token?: string,
  body?: unknown,
  expected?: number,
) => Promise<any>;
export async function checkInformationRequests(
  call: Call,
  db: Pool,
  company: string,
  owner: Account,
  field: Account,
  other: Account,
) {
  const project = (
    await call("/v1/companies/" + company + "/projects", owner.token, {
      name: "Clarification register",
    })
  ).id;
  const base = "/v1/projects/" + project,
    url = base + "/rfis";
  for (const u of [field, other]) {
    await call(url, u.token, undefined, 404);
    const { code } = await call(base + "/invitations", owner.token, {
      email: u.email,
    });
    await call("/v1/join", u.token, { code });
  }
  const location = (
    await call(base + "/dimensions/locations", owner.token, {
      name: "North pier",
    })
  ).id;
  const workPackage = (
    await call(base + "/dimensions/packages", owner.token, {
      name: "Soffit works",
    })
  ).id;
  const drawing = {
    name: "Issued section",
    image: imageFixture("png", 152),
    expectedRevision: 0,
  };
  const doc = await call(base + "/documents", owner.token, drawing);
  const source = { document: doc.id, revision: 1 };
  const form = {
    operation: randomUUID(),
    reference: "RFI-07",
    subject: "Clarify the detail reference",
    question: "Which issued revision covers the north pier?",
    location,
    package: workPackage,
    respondent: owner.id,
    responseDue: "2027-03-04",
    source,
    costImpact: "unknown",
    scheduleImpact: "possible",
  };
  const created = await call(url, field.token, form);
  assert.deepEqual(await call(url, field.token, form), created);
  await call(url, field.token, { ...form, question: "Changed original" }, 409);
  await call(
    url,
    field.token,
    { ...form, operation: randomUUID(), reference: "rfi-07" },
    409,
  );
  await call(
    url,
    field.token,
    {
      ...form,
      operation: randomUUID(),
      reference: "RFI-scope",
      location: randomUUID(),
    },
    400,
  );
  const event = url + "/" + created.id + "/events";
  assert.equal((await call(url, other.token)).records.length, 0);
  const assign = {
    operation: randomUUID(),
    action: "reassigned",
    respondent: other.id,
    responseDue: "2027-03-05",
    expectedRevision: 0,
    reason: "Detail issued by appointed coordinator",
  };
  await call(event, other.token, assign, 404);
  await call(event, field.token, assign, 403);
  await call(event, owner.token, assign);
  const answer = {
    operation: randomUUID(),
    expectedRevision: 1,
    action: "answered",
    answer: "Use the north elevation detail",
    evidence: { ...source },
  };
  const newest = await call(base + "/documents", owner.token, {
    ...drawing,
    expectedRevision: 1,
    image: imageFixture("png", 153),
  });
  await call(event, owner.token, answer, 403);
  await call(event, other.token, answer, 409);
  answer.evidence.revision = newest.revision;
  const same = await Promise.all(
    [0, 1].map(() => call(event, other.token, answer)),
  );
  assert.deepEqual(same[0], same[1]);
  let register = await call(url, field.token);
  assert.equal(register.records[0].document_revision, 1);
  assert.equal(register.events[1].document_revision, 2);
  assert.equal(register.records[0].can_review, true);
  await call(
    event,
    other.token,
    {
      action: "closed",
      expectedRevision: 2,
      operation: randomUUID(),
      reason: "self",
    },
    403,
  );
  const returned = {
    operation: randomUUID(),
    action: "returned",
    expectedRevision: 2,
    reason: "Identify the section on the issued sheet",
  };
  await call(event, field.token, returned);
  await call(event, field.token, { ...returned, operation: randomUUID() }, 409);
  const refined = {
    ...answer,
    operation: randomUUID(),
    expectedRevision: 3,
    answer: "Use section four in revision two",
  };
  await call(event, other.token, refined);
  const close = {
    operation: randomUUID(),
    action: "closed",
    expectedRevision: 4,
    reason: "Section and revision confirmed",
  };
  await call(event, field.token, close);
  await call(event, field.token, close);
  await call(
    event,
    owner.token,
    { ...assign, expectedRevision: 5, operation: randomUUID() },
    409,
  );
  register = await call(url, owner.token);
  assert.equal(register.records[0].status, "closed");
  assert.deepEqual(
    register.events.map((e: { action: string }) => e.action),
    ["reassigned", "answered", "returned", "answered", "closed"],
  );
  assert.equal(register.records[0].cost_impact, "unknown");
  assert.equal(register.records[0].schedule_impact, "possible");
  await assert.rejects(
    db.query("DELETE FROM information_requests WHERE id=$1", [created.id]),
  );
  await assert.rejects(
    db.query(
      "UPDATE information_request_events SET note='overwrite' WHERE request_id=$1",
      [created.id],
    ),
  );
  const exported = await call(base + "/export", owner.token);
  assert.equal(exported.information_requests.length, 1);
  assert.equal(exported.information_request_events.length, 5);

  // Current filing governs disclosure, even for a previously visible closed RFI.
  const folder = await call(base + "/documents/folders", owner.token, {
    operation: randomUUID(),
    code: "RFI",
    name: "Clarification drawings",
    classification: "drawing",
  });
  const file = (managersOnly: boolean) =>
    call(base + "/documents/filing", owner.token, {
      operation: randomUUID(),
      documentId: doc.id,
      folderId: folder.id,
      classification: "drawing",
      discipline: "Civil",
      managersOnly,
      note: "Review drawing access",
    });
  const transmittals = base + "/transmittals",
    permits = base + "/work-permits",
    submittals = base + "/submittals";
  const distribution = {
    operation: randomUUID(),
    reference: "TR-08",
    purpose: "coordination",
    subject: "North pier section",
    instruction: "Check the section before responding.",
    acknowledgeBy: form.responseDue,
    source: { kind: "documents", files: [answer.evidence] },
    recipients: [field.id],
  };
  const sent = await call(transmittals, owner.token, distribution);
  const distributed = await call(transmittals, field.token);
  assert.equal(distributed.records[0].id, sent.id);
  assert.equal(distributed.files[0].document_id, doc.id);
  const now = Date.now();
  const summary = {
    operation: randomUUID(),
    reference: "SUB-08",
    title: "Review north pier section",
    category: "shop_drawing",
    package: workPackage,
    reviewer: owner.id,
    due: form.responseDue,
    particulars: "Review issued detail.",
    files: [answer.evidence],
  };
  await call(submittals, field.token, summary);
  const request = {
    operation: randomUUID(),
    reference: "WP-08",
    permitType: "Site Access",
    location,
    package: workPackage,
    holder: field.id,
    work: "Check the north pier",
    hazards: "Restricted access",
    controls: "Supervisor escort",
    validFrom: new Date(now - 60000).toISOString(),
    validUntil: new Date(now + 86400000).toISOString(),
    document: doc.id,
    documentRevision: 2,
  };
  await call(permits, field.token, request);
  await file(true);
  await call(base + "/documents/" + doc.id + "/2", field.token, undefined, 404);
  const checkPins = async (account: Account, visible: boolean) => {
    const view: InformationRegister = await call(url, account.token);
    const record = view.records.find((r) => r.id === created.id);
    assert.equal(record?.status, "closed");
    const events = view.events.filter((e) => e.request_id === created.id);
    assert.equal(events.length, 5);
    const pins = [record, ...events.filter((e) => e.action === "answered")];
    assert.deepEqual(
      {
        options: view.documents,
        pins: pins.map((r) => [
          r?.document_id,
          r?.document_name,
          r?.document_revision,
        ]),
      },
      {
        options: visible
          ? [{ id: doc.id, name: drawing.name, revision: 2 }]
          : [],
        pins: [1, 2, 2].map((rev) =>
          visible ? [doc.id, drawing.name, rev] : [null, null, null],
        ),
      },
    );
  };
  await checkPins(owner, true);
  await checkPins(field, false);
  await checkPins(other, false);

  // Report all disclosure paths together. Preserve unexpected HTTP statuses
  // without including the bytes of a mistakenly accessible file in logs.
  const deniedStatus = async (path: string, body?: unknown) => {
    try {
      await call(path, field.token, body, 404);
      return 404;
    } catch (error) {
      if (error instanceof assert.AssertionError && error.expected === 404)
        return error.actual;
      throw error;
    }
  };
  const restricted = await call(transmittals, field.token);
  const permitHistory = (await call(permits, field.token)).permits[0];
  assert.deepEqual(
    {
      permitPin: [
        permitHistory.document_id,
        permitHistory.document_name,
        permitHistory.document_revision,
      ],
      submittedFiles: (await call(submittals, field.token)).files.length,
      acknowledge: await deniedStatus(
        transmittals + "/" + sent.id + "/acknowledgments",
        { operation: randomUUID(), note: "Received the section." },
      ),
      permitOptions: (await call(permits, field.token)).documents.length,
      submittalOptions: (await call(submittals, field.token)).documents.length,
      records: restricted.records.length,
      recipients: restricted.recipients.length,
      files: restricted.files.length,
      stream: await deniedStatus(
        transmittals + "/" + sent.id + "/files/" + doc.id,
      ),
      submittal: await deniedStatus(submittals, {
        ...summary,
        reference: "summary09",
        operation: randomUUID(),
      }),
      permit: await deniedStatus(permits, {
        ...request,
        reference: "request09",
        operation: randomUUID(),
      }),
    },
    {
      permitPin: [null, null, null],
      submittedFiles: 0,
      acknowledge: 404,
      permitOptions: 0,
      submittalOptions: 0,
      records: 0,
      recipients: 0,
      files: 0,
      stream: 404,
      submittal: 404,
      permit: 404,
    },
  );
  assert.equal(
    (await call(transmittals, owner.token)).files[0].document_id,
    doc.id,
  );

  // Knowing the UUID and current revision does not grant attachment rights.
  const followUp = {
    ...form,
    operation: randomUUID(),
    reference: "RFI-08",
    source: answer.evidence,
  };
  const assigned = await call(url, owner.token, {
    ...form,
    operation: randomUUID(),
    reference: "RFI-09",
    respondent: field.id,
    source: undefined,
  });
  const respond = url + "/" + assigned.id + "/events";
  const reply = { ...answer, operation: randomUUID(), expectedRevision: 0 };
  await call(url, field.token, followUp, 404);
  await call(respond, field.token, reply, 404);
  const afterDenial = await call(url, owner.token);
  assert.equal(afterDenial.records.length, 2);
  assert.equal(afterDenial.events.length, 5);

  // Do not issue an immutable packet that its intended recipient cannot open.
  const privatePacket = {
    ...distribution,
    operation: randomUUID(),
    reference: "TR-09",
  };
  await call(transmittals, owner.token, privatePacket, 409);
  assert.equal((await call(transmittals, owner.token)).records.length, 1);

  const promotion = await call(base + "/invitations", owner.token, {
    email: other.email,
    role: "manager",
  });
  await call("/v1/join", other.token, { code: promotion.code });
  await call(
    transmittals,
    owner.token,
    { ...privatePacket, recipients: [other.id, field.id] },
    409,
  );
  assert.equal((await call(transmittals, owner.token)).records.length, 1);
  const management = await call(transmittals, owner.token, {
    ...privatePacket,
    recipients: [other.id],
  });
  assert.ok(
    (await call(transmittals, other.token)).files.some(
      (f: { transmittal_id: string; document_id: string }) =>
        f.transmittal_id === management.id && f.document_id === doc.id,
    ),
  );
  await file(false);
  assert.equal(
    (await call(permits, field.token)).permits[0].document_id,
    doc.id,
  );
  assert.equal(
    (await call(submittals, field.token)).files[0].document_id,
    doc.id,
  );
  assert.deepEqual(await call(transmittals, field.token), distributed);
  await checkPins(field, true);
  await call(url, field.token, followUp);
  await call(respond, field.token, reply);
  await call(base + "/members/" + field.id + "/revoke", owner.token, {});
  await call(url, field.token, undefined, 404);
}
