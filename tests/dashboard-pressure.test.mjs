import { test } from "node:test";
import assert from "node:assert/strict";
import { dashboardReader } from "../apps/api/src/dashboard-read.ts";
test("a single manager cannot saturate the connection pool with overlapping snapshots", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const advance = async (ms) => {
    t.mock.timers.tick(ms);
    await new Promise((r) => setImmediate(r));
  };
  let release;
  const gate = new Promise((r) => (release = r));
  const calls = [];
  const read = dashboardReader(async (user) => {
    calls.push(user);
    if (calls.length === 1) await gate;
    return calls.length;
  });
  const first = read("manager", "project", {});
  await advance(25);
  const more = [];
  for (let n = 0; n < 5; n++) {
    more.push(read("manager", "project", {}));
    await advance(20);
  }
  const fresh = read("different", "project", {});
  await advance(15);
  const other = await fresh;
  const atPeak = calls.slice();
  release();
  await first;
  const ids = await Promise.all(more);
  assert.deepEqual(atPeak, ["manager", "different"]);
  assert.equal(other, 2);
  assert.deepEqual(ids, [3, 3, 3, 3, 3]);
});
