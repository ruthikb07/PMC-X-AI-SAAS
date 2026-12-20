import test from "node:test";
import assert from "node:assert/strict";

import {
  assistantRole,
  restrictAction,
  summarize,
  explain,
} from "../packages/contracts/project-assistant.ts";
import { guides, related } from "../apps/web/app/lib/daily-guide.ts";
import { routes, canOpen } from "../apps/web/app/lib/workspace-routes.ts";
import { projectRoles } from "../packages/contracts/roles.ts";

test("Every page has a task name and offers only accessible next steps", () => {
  assert.equal(Object.keys(guides).length, 72);
  for (const r of routes) {
    assert.ok(guides[r.label].length > 6);
    for (const role of projectRoles) {
      if (!canOpen(role, r)) continue;
      for (const item of related(r.label, role)) {
        assert.ok(routes.some((x) => x.label === item && canOpen(role, x)));
        assert.notEqual(item, r.label);
      }
    }
  }
});
test("Assistant respects financial boundaries and empty or disputed evidence", () => {
  assert.equal(assistantRole("budget", "engineer"), null);
  assert.equal(assistantRole("budget", "manager"), "commercial");
  assert.equal(assistantRole("drawing", "client_viewer"), null);
  assert.equal(assistantRole("drawing", "engineer"), "document");
  assert.equal(restrictAction("Approve this bill"), true);
  assert.equal(restrictAction("What is approved?"), false);
  assert.match(
    explain({ abstained: true, citations: [], answer: "unsafe" }).text,
    /couldn.t|could not/i,
  );
  assert.doesNotMatch(
    explain({ abstained: true, citations: [], answer: "unsafe" }).text,
    /unsafe/,
  );
  assert.ok(
    summarize("overdue", { tasks: [], reports: [] }, "manager").text.includes(
      "No overdue",
    ),
  );
});

test("Weekly updates pin seven project days and keep approval, pending and returned entries distinct", async () => {
  const { weeklyUpdate } =
    await import("../packages/contracts/project-assistant.ts");
  const report = (id, work_date, status, quantity) => ({
    id,
    task: "Roof",
    unit: "m³",
    quantity,
    status,
    work_date,
    notes: "private phone number",
  });
  const data = {
    projectDate: "2027-01-03",
    reports: [
      report("a", "2026-12-28", "approved", "0.125"),
      report("b", "2027-01-03", "submitted", "3.250"),
      report("c", "2027-01-02", "returned", "4.100"),
      report("d", "2026-12-27", "approved", "7.100"),
      report("e", "2027-01-04", "approved", "9.200"),
      report("f", "2027-01-01", "superseded", "11.100"),
    ],
  };
  const result = weeklyUpdate(data, "manager");
  assert.match(result.draft, /2026-12-28.*2027-01-03/);
  assert.match(result.draft, /Approved.*0.125 m³.*\[1\]/);
  assert.match(result.draft, /Awaiting review.*3.250 m³.*\[2\]/);
  assert.match(result.draft, /Returned.*4.100 m³.*\[3\]/);
  assert.doesNotMatch(result.draft, /7.100|9.200|11.100|private/);
  assert.deepEqual(
    result.sources.map((x) => x.entityId),
    ["a", "b", "c"],
  );
  for (const role of ["client_viewer", "engineer"]) {
    assert.equal(weeklyUpdate(data, role).draft, undefined);
  }
  assert.equal(
    weeklyUpdate({ ...data, projectDate: undefined }, "manager").draft,
    undefined,
  );
  assert.equal(
    weeklyUpdate({ ...data, reports: [] }, "manager").draft,
    undefined,
  );
});

test("a task follow-up offers a different question and no actions for unverified evidence", async () => {
  const { taskPrompt } =
    await import("../packages/contracts/project-assistant.ts");
  const task = { turnId: "id", sources: [{ kind: "task" }] };
  assert.equal(taskPrompt("What is the status?", task), "When is it due?");
  assert.equal(taskPrompt("When is it due?", task), "What is its progress?");
  assert.equal(taskPrompt("What is its progress?", task), "When is it due?");
  assert.equal(taskPrompt("When is it due?", { sources: [] }), null);
  assert.equal(
    taskPrompt("Show me a drawing", {
      ...task,
      sources: [{ kind: "document" }],
    }),
    null,
  );
});

test("ambiguous tasks show names without inventing a follow-up subject", async () => {
  const { taskPrompt, clarifyTask, explain } =
    await import("../packages/contracts/project-assistant.ts");
  const task = (title) => ({ kind: "task", title });
  const a = explain({
    needsSelection: true,
    id: "old",
    citations: [task("Roof concrete"), task("Podium concrete")],
    answer: "Which task?",
  });
  assert.equal(taskPrompt("When is concrete due?", a), null);
  assert.equal(a.turnId, undefined);
  assert.equal(
    clarifyTask("When is concrete due?", a.sources[0], a),
    "When is Roof concrete due?",
  );
  a.sources.push(task("ROOF CONCRETE"));
  assert.equal(clarifyTask("When is concrete due?", a.sources[0], a), null);
});

test("the model-selected task shows only the source it actually cites", () => {
  const sources = ["Roof concrete", "Podium concrete"].map((title) => ({
    title,
    kind: "task",
  }));
  const record = {
    id: "a",
    provider: { kind: "local-language-model" },
    answer: "Roof concrete is due on 2028-06-30. [1]",
    citations: sources,
  };
  assert.deepEqual(explain(record).sources, [sources[0]]);
  assert.deepEqual(
    explain({ ...record, provider: undefined }).sources,
    sources,
  );
});
