import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { PNG } from "pngjs";
type User = { token: string; email: string; id: string };
type Call = (
  url: string,
  token?: string,
  body?: unknown,
  status?: number,
) => Promise<any>;
export async function checkPdf(
  call: Call,
  origin: string,
  company: string,
  manager: User,
  field: User,
  other: User,
) {
  const project = (
    await call("/v1/companies/" + company + "/projects", manager.token, {
      name: "PDF sheets",
    })
  ).id;
  const base = "/v1/projects/" + project,
    root = base + "/documents";
  const invite = await call(base + "/invitations", manager.token, {
    email: field.email,
  });
  await call("/v1/join", field.token, { code: invite.code });
  const pdf = await readFile("tests/fixtures/coordination-sheets.pdf"),
    second = await readFile("tests/fixtures/coordination-sheets-r2.pdf");
  const body = {
    name: "Access coordination",
    pdf: pdf.toString("base64"),
    expectedRevision: 0,
  };
  await call(root, field.token, body, 403);
  await call(
    root,
    manager.token,
    { ...body, pdf: Buffer.from("%PDF-invalid").toString("base64") },
    400,
  );
  assert.equal((await call(root, manager.token)).length, 0);
  const issue = await call(root, manager.token, body);
  assert.deepEqual(issue, await call(root, manager.token, body));
  const revised = await call(root, manager.token, {
    ...body,
    expectedRevision: 1,
    pdf: second.toString("base64"),
  });
  assert.equal(revised.revision, 2);
  assert.deepEqual(await call(root, manager.token, body), issue);
  const restricted = await call(root, manager.token, {
    ...body,
    audience: "procurement",
  });
  assert.equal((await call(root, field.token)).length, 0);
  assert.equal((await call(root + "?includePdf=true", field.token)).length, 2);
  const rows = await call(root + "/search?status=all", field.token);
  assert.deepEqual(
    rows.results.map((r: any) => [r.revision, r.page_count, r.media_type]),
    [
      [2, 2, "application/pdf"],
      [1, 2, "application/pdf"],
    ],
  );
  const read = (url: string, token: string) =>
    fetch(origin + url, { headers: { Authorization: "Bearer " + token } });
  for (const [rev, page, color] of [
    [1, 1, [32, 104, 128]],
    [1, 2, [166, 83, 41]],
    [2, 1, [166, 83, 41]],
  ] as const) {
    const response = await read(
      root + "/" + issue.id + "/" + rev + "/pages/" + page,
      field.token,
    );
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("content-type"), "image/png");
    const img = PNG.sync.read(Buffer.from(await response.arrayBuffer()));
    assert.equal(img.width, 840);
    assert.equal(img.height, 560);
    const i = 4 * (10 * img.width + 10);
    assert.deepEqual([...img.data.subarray(i, i + 3)], color);
  }
  const original = await read(root + "/" + issue.id + "/1", field.token);
  assert.match(original.headers.get("content-disposition") ?? "", /attachment/);
  assert.deepEqual(Buffer.from(await original.arrayBuffer()), pdf);
  for (const [doc, page, who, code] of [
    [issue.id, 3, field, 404],
    [issue.id, 1, other, 404],
    [restricted.id, 1, field, 404],
    [issue.id, 0, field, 400],
  ] as const)
    await call(
      root + "/" + doc + "/1/pages/" + page,
      who.token,
      undefined,
      code,
    );
  assert.equal(
    (await call(base + "/export", manager.token)).document_revisions.filter(
      (d: any) => d.page_count === 2,
    ).length,
    3,
  );
  await call(base + "/members/" + field.id + "/revoke", manager.token, {});
  await call(root + "/" + issue.id + "/1/pages/1", field.token, undefined, 404);
  // Both readers can inspect the same expected revision. Only the winning
  // bytes may become revision one. A lost reply must replay that same issue.
  const concurrent = { ...body, name: "Competing sheets" };
  const choices = [pdf, second];
  const replies = await Promise.all(
    choices.map((file) =>
      fetch(origin + root, {
        method: "POST",
        headers: {
          Authorization: "Bearer " + manager.token,
          "Content-Type": "application/json",
          Origin: origin,
        },
        body: JSON.stringify({ ...concurrent, pdf: file.toString("base64") }),
      }),
    ),
  );
  assert.deepEqual(replies.map((r) => r.status).sort(), [201, 409]);
  const winner = replies.findIndex((r) => r.status === 201);
  const saved = await replies[winner].json();
  await replies[1 - winner].body?.cancel();
  assert.equal(saved.revision, 1);
  const retry = { ...concurrent, pdf: choices[winner].toString("base64") };
  assert.deepEqual(await call(root, manager.token, retry), saved);
  const bytes = await read(root + "/" + saved.id + "/1", manager.token);
  assert.equal(bytes.status, 200);
  assert.deepEqual(Buffer.from(await bytes.arrayBuffer()), choices[winner]);
  assert.equal(
    (await call(base + "/export", manager.token)).document_revisions.length,
    4,
  );
}
