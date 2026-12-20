import { test } from "node:test";
import assert from "node:assert/strict";
import { dashboardReader } from "../apps/api/src/dashboard-read.ts";

test("private dashboard reads share only the same authorized scope before the snapshot begins", async () => {
  let calls = 0;
  const read = dashboardReader(
    async (user, project, filters: { currency: string }) => ({
      user,
      project,
      filters,
      call: ++calls,
    }),
  );
  const usd = { currency: "USD" };
  const [a, b, c, d, e] = await Promise.all([
    read("one", "project", usd),
    read("one", "project", { currency: "USD" }),
    read("two", "project", usd),
    read("one", "other", usd),
    read("one", "project", { currency: "INR" }),
  ]);
  assert.equal(a.call, b.call);
  assert.equal(c.user, "two");
  assert.equal(d.project, "other");
  assert.equal(e.filters.currency, "INR");
  assert.equal(calls, 4);
  assert.notEqual((await read("one", "project", usd)).call, a.call);
});
test("requests after a snapshot starts cannot reuse a stale permission decision", async () => {
  let began!: () => void, release!: () => void;
  const started = new Promise<void>((r) => {
    began = r;
  });
  const hold = new Promise<void>((r) => {
    release = r;
  });
  let access = true;
  const read = dashboardReader(async () => {
    if (!access) throw Error("Revoked");
    began();
    await hold;
    return "earlier snapshot";
  });
  const report = () => read("m", "p", null);
  const first = report();
  await started;
  access = false;
  await assert.rejects(report(), /Revoked/);
  release();
  assert.equal(await first, "earlier snapshot");
  access = true;
  assert.equal(await report(), "earlier snapshot");
});
