import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { imageFixture } from "./image.mjs";

type Account = { id: string; token: string; email: string };
type Call = (
  path: string,
  token?: string,
  body?: unknown,
  status?: number,
) => Promise<any>;
export async function checkPortfolio(
  call: Call,
  owner: Account,
  manager: Account,
  field: Account,
) {
  const makeCompany = async (name: string) =>
    (await call("/v1/companies", owner.token, { name })).id;
  const makeProject = async (company: string, name: string) =>
    (
      await call("/v1/companies/" + company + "/projects", owner.token, {
        name,
      })
    ).id;
  const company = await makeCompany("Portfolio company");
  const anchor = await makeProject(company, "Head office");
  const site = await makeProject(company, "South site");
  const restricted = await makeProject(company, "Private site");
  const outside = await makeProject(
    await makeCompany("Other business"),
    "External site",
  );
  const path = (id: string) => "/v1/projects/" + id;
  async function grant(project: string, account: Account, role: string) {
    const inv = await call(path(project) + "/invitations", owner.token, {
      email: account.email,
      role,
    });
    await call("/v1/join", account.token, { code: inv.code });
  }
  for (const id of [anchor, site, outside]) await grant(id, manager, "manager");
  await grant(restricted, manager, "engineer");
  await grant(site, field, "engineer");
  await call(path(restricted) + "/portfolio", manager.token, undefined, 403);
  await call(path(anchor) + "/portfolio", field.token, undefined, 404);
  const risk = path(site) + "/material-risk";
  await call(risk, field.token, undefined, 403);
  await call(risk, "", undefined, 401);
  await call(path(restricted) + "/material-risk", field.token, undefined, 404);
  const empty = await call(risk, manager.token);
  assert.deepEqual([empty.evaluated_policies, empty.findings], [0, []]);
  assert.ok(Number.isFinite(Date.parse(empty.measured_at)));
  const portfolio = () => call(path(anchor) + "/portfolio", manager.token);
  const rows = await portfolio();
  assert.deepEqual(
    rows.map((r: { id: string }) => r.id),
    [anchor, site],
  );
  assert.ok(
    rows.every(
      (r: { measured_at: string }) => r.measured_at === rows[0].measured_at,
    ),
  );
  const loc = await call(path(site) + "/dimensions/locations", owner.token, {
    name: "Building A",
  });
  const pkg = await call(path(site) + "/dimensions/packages", owner.token, {
    name: "Masonry",
  });
  const task = await call(path(site) + "/tasks", owner.token, {
    name: "Install lintel",
    planned: "1",
    unit: "each",
    location_id: loc.id,
    package_id: pkg.id,
    assignee: field.id,
    due: "2020-01-01",
  });
  const report = await call(path(site) + "/reports", field.token, {
    operation: randomUUID(),
    task_id: task.id,
    work_date: "2020-01-01",
    quantity: "1",
    notes: "Installation complete",
    photo: imageFixture(),
  });
  const counts = async () => {
    const row = (await portfolio()).find((r: { id: string }) => r.id === site);
    return [row.overdue, row.pending, row.shortages];
  };
  assert.deepEqual(await counts(), [1, 1, 0]);
  await call(path(site) + "/reports/" + report.id + "/review", manager.token, {
    decision: "approved",
    version: 1,
    reason: "Checked installation",
  });
  assert.deepEqual(await counts(), [0, 0, 0]);
  const history = path(site) + "/field-history";
  const recorded = await call(history, manager.token);
  assert.equal(recorded.reports[0].id, report.id);
  assert.equal(recorded.reports[0].reason, "Checked installation");
  const emptyHistory = await call(
    path(outside) + "/field-history",
    owner.token,
  );
  assert.deepEqual([emptyHistory.tasks, emptyHistory.reports], [[], []]);
  await call(
    path(site) + "/members/" + manager.id + "/revoke",
    owner.token,
    {},
  );
  assert.deepEqual(
    (await portfolio()).map((r: { id: string }) => r.id),
    [anchor],
  );
  await call(risk, manager.token, undefined, 404);
  await call(
    history + "?at=" + encodeURIComponent(recorded.at),
    manager.token,
    undefined,
    404,
  );
  for (const id of [anchor, restricted, outside])
    await call(
      path(id) + "/members/" + manager.id + "/revoke",
      owner.token,
      {},
    );
  await call(path(site) + "/members/" + field.id + "/revoke", owner.token, {});
  await call(path(anchor) + "/portfolio", manager.token, undefined, 404);
  const material = await call(path(outside) + "/materials", owner.token, {
    operation: randomUUID(),
    expectedRevision: 0,
    code: "PIPE",
    name: "Drain pipe",
    category: "Drainage",
    specification: "100 mm",
    unit: "m",
    active: true,
  });
  await call(path(outside) + "/receiving/warehouses", owner.token, {
    operation: randomUUID(),
    expectedRevision: 0,
    code: "YARD",
    name: "Pipe yard",
    location: "East",
    active: true,
  });
  const setting = {
    operation: randomUUID(),
    expectedRevision: 0,
    warehouse: "YARD",
    warehouseRevision: 1,
    material: material.id,
    minimum: "0.000",
    target: "2.000",
    enabled: true,
    reason: "Maintain repair stock",
  };
  await call(path(outside) + "/reorder", owner.token, setting);
  const outsideRisk = path(outside) + "/material-risk";
  const alert = await call(outsideRisk, owner.token);
  assert.equal(alert.evaluated_policies, 1);
  assert.deepEqual(
    [
      alert.findings[0].signal,
      alert.findings[0].warehouses[0].on_hand,
      alert.findings[0].deliveries,
    ],
    ["no_open_order", "0.000", []],
  );
  assert.deepEqual((await call(risk, owner.token)).findings, []);
  await call(outsideRisk, manager.token, undefined, 404);
  await call(path(outside) + "/reorder", owner.token, {
    ...setting,
    operation: randomUUID(),
    expectedRevision: 1,
    enabled: false,
  });
  const disabled = await call(outsideRisk, owner.token);
  assert.deepEqual([disabled.evaluated_policies, disabled.findings], [0, []]);
}
