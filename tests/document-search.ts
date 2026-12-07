import assert from "node:assert/strict";
import { imageFixture } from "./image.mjs";
type Account = { id: string; token: string; email: string };
type Call = (
  url: string,
  token?: string,
  body?: unknown,
  status?: number,
) => Promise<any>;
export async function checkDocumentSearch(
  call: Call,
  origin: string,
  company: string,
  owner: Account,
  field: Account,
  other: Account,
) {
  const create = async (name: string) =>
    (
      await call("/v1/companies/" + company + "/projects", owner.token, {
        name,
      })
    ).id;
  const p = await create("Search acceptance"),
    base = "/v1/projects/" + p,
    url = base + "/documents";
  const invite = await call(base + "/invitations", owner.token, {
    email: field.email,
  });
  await call("/v1/join", field.token, { code: invite.code });
  const issue = async (
    name: string,
    seed: number,
    expectedRevision = 0,
    audience = "project",
    route = url,
  ) =>
    call(route, owner.token, {
      name,
      image: imageFixture("png", seed),
      expectedRevision,
      audience,
    });
  const doc = await issue("Access %_ gate", 215);
  await issue("Access %_ gate", 216, 1);
  await issue("Access ramp", 217);
  await issue("Access bid comparison", 218, 0, "procurement");
  const foreign =
    "/v1/projects/" + (await create("External file register")) + "/documents";
  await issue("Access outside", 219, 0, "project", foreign);
  const search = (opts: Record<string, string>, u = field, status = 200) =>
    call(
      url + "/search?" + new URLSearchParams(opts),
      u.token,
      undefined,
      status,
    );
  const first = await search({ text: "ACCESS", limit: "1" });
  assert.deepEqual(
    first.results.map((r: any) => [r.name, r.revision]),
    [["Access %_ gate", 2]],
  );
  assert.ok(first.next);
  const history = await search({ text: "%_", status: "historical" });
  assert.deepEqual(
    history.results.map((r: any) => [r.id, r.revision, r.current_revision]),
    [[doc.id, 1, 2]],
  );
  const match = await search({
    text: history.results[0].digest,
    status: "all",
  });
  assert.equal(match.results.length, 1);
  assert.equal(match.results[0].revision, 1);
  await issue("Access newly issued", 220);
  await issue("Access ramp", 221, 1);
  const second = await search({
    text: "ACCESS",
    limit: "1",
    cursor: first.next,
  });
  assert.equal(second.next, null);
  assert.equal(second.asOf, first.asOf);
  assert.deepEqual(
    second.results.map((r: any) => [r.name, r.revision, r.current_revision]),
    [["Access ramp", 1, 2]],
  );
  await search({ cursor: first.next, text: "Other" }, field, 400);
  await search({ cursor: "broken" }, field, 400);
  await search({ limit: "51" }, field, 400);
  assert.equal(
    (await search({ text: "Access", audience: "all" })).results.length,
    3,
  );
  assert.deepEqual(
    (
      await search({ text: "Access", audience: "procurement" }, owner)
    ).results.map((r: any) => r.name),
    ["Access bid comparison"],
  );
  await search({ audience: "procurement" }, field, 403);
  await search({ text: "Access" }, other, 404);
  const result = await fetch(origin + url + "/" + doc.id + "/1", {
    headers: { Authorization: "Bearer " + field.token },
  });
  assert.equal(result.status, 200);
  assert.match(result.headers.get("cache-control") ?? "", /no-store/);
  assert.deepEqual(
    Buffer.from(await result.arrayBuffer()),
    Buffer.from(imageFixture("png", 215), "base64"),
  );
  await call(base + "/members/" + field.id + "/revoke", owner.token, {});
  await search({ text: "ACCESS", cursor: first.next }, field, 404);
}
